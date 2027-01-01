import { AuditAction } from '../audit/audit-actions';
import { Injectable } from '@nestjs/common';
import { Disposal, Prisma } from '@prisma/client';
import { ApprovalEngine } from '../approvals/approval-engine.service';
import { ApprovalNotifier } from '../approvals/approval-notifier';
import type { DecisionContext } from '../approvals/approval-subject';
import { AssetLifecycle } from '../assets/asset-lifecycle.service';
import { AssetPerm } from '../assets/asset-permissions';
import { type AssetRow, depreciationOf } from '../assets/asset-view';
import { ApiError } from '../common/api-error';
import { ClockService } from '../common/clock.service';
import type { Principal } from '../common/permissions';
import { SettingsService } from '../settings/settings.service';
import { PrismaService } from '../prisma/prisma.service';
import type { CompleteDisposalBody, DisposalDecisionBody, DisposalWipeBody, ProposeDisposalBody, ReportLossBody } from './disposals.dto';
import { DisposalPerm, DisposalsQuery, disposalSubject } from './disposals-query.service';

type LossSource = { loanId: string; borrowerId: string } | { ticketId: string };
const ACTIVE_LOANS = ['RESERVED', 'ACTIVE', 'EXTENDED', 'OVERDUE'] as const;
const CLEARED = { disposalPending: false, pendingDisposalId: null } as const;
const OPEN_STEPS = ['PENDING', 'ESCALATED'] as const;

@Injectable()
export class DisposalsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly life: AssetLifecycle,
    private readonly engine: ApprovalEngine,
    private readonly query: DisposalsQuery,
    private readonly notifier: ApprovalNotifier,
    private readonly clock: ClockService,
    private readonly settings: SettingsService,
  ) {}

  private get db() {
    return this.prisma.client;
  }

  private requireProposal(principal: Principal): void {
    if (!principal.permissions.has(DisposalPerm.PROPOSE)) throw ApiError.forbidden('Missing permission', { required: [DisposalPerm.PROPOSE] });
  }

  private assertNoPending(asset: AssetRow, action: 'disposal.propose' | 'writeoff.request'): void {
    if (!asset.disposalPending) return;
    throw new ApiError('DISPOSAL_PENDING', 'The asset already has a pending disposal', { disposalId: asset.pendingDisposalId }).withDenied({ action, entityType: 'asset', entityId: asset.id });
  }

  async propose(principal: Principal, body: ProposeDisposalBody) {
    this.requireProposal(principal);
    const id = await this.prisma.runInTx(async () => {
      const asset = await this.life.lock(body.assetId);
      await this.life.assertCategoryAllowed(principal, asset);
      this.assertNoPending(asset, 'disposal.propose');
      if (body.method === 'WRITE_OFF') throw new ApiError('INVALID_TRANSITION', 'Report the loss to open the write-off approval chain', { from: asset.status });
      const [assignment, loan, ticket] = await Promise.all([
        this.db.assignment.findFirst({ where: { assetId: asset.id, returnedAt: null }, select: { id: true } }),
        this.db.loan.findFirst({ where: { assetId: asset.id, OR: [{ status: { in: [...ACTIVE_LOANS] } }, { status: 'LOST', lostConfirmedAt: null }] }, select: { id: true } }),
        this.db.maintenanceTicket.findFirst({
          where: { assetId: asset.id, OR: [{ status: { in: ['OPEN', 'IN_PROGRESS', 'WAITING_VENDOR'] } }, { status: 'RESOLVED', recommendRetire: false }] },
          select: { id: true },
        }),
      ]);
      if (assignment || loan || ticket || asset.status === 'ASSIGNED' || asset.status === 'ON_LOAN') {
        throw ApiError.conflict('Return the asset and resolve any open repairs before proposing disposal', { assignmentId: assignment?.id, loanId: loan?.id, ticketId: ticket?.id });
      }
      if (asset.status !== 'IN_STOCK' && asset.status !== 'IN_REPAIR') {
        throw new ApiError('INVALID_TRANSITION', 'Only stock or repair assets can be proposed for disposal', { from: asset.status, allowed: ['IN_STOCK', 'IN_REPAIR'] });
      }
      const row = await this.db.disposal.create({
        data: { assetId: asset.id, method: body.method, reason: body.reason.trim(), proposedById: principal.userId, currency: asset.currency, createdAt: this.clock.now() },
      });
      await this.setPending(asset, row.id);
      const { plan } = await this.engine.submit('DISPOSAL', row.id);
      const recipient = plan.steps.find((step) => step.status === 'PENDING')?.approverId;
      if (recipient)
        await this.notifier.notify({
          userId: recipient,
          type: 'DISPOSAL_PENDING',
          key: row.id,
          title: 'Disposal proposed',
          message: `Disposal of ${asset.tag} is waiting for your approval.`,
          link: `/disposals/${row.id}`,
          entityType: 'disposal',
          entityId: row.id,
        });
      await this.life.audit.record({
        action: 'disposal.propose',
        entityType: 'disposal',
        entityId: row.id,
        reason: row.reason,
        before: { disposalPending: false, assetStatus: asset.status },
        after: { assetId: asset.id, assetStatus: asset.status, disposalPending: true, status: row.status, method: row.method },
      });
      return row.id;
    });
    return this.query.forMutation(id, principal);
  }

  async reportLost(principal: Principal, assetId: string, body: ReportLossBody, source?: LossSource) {
    const id = await this.prisma.runInTx(async () => {
      const asset = await this.life.lock(assetId);
      if (!source && !principal.permissions.has(AssetPerm.UPDATE) && asset.currentHolderId !== principal.userId) throw ApiError.notFound('Asset');
      if (!source && principal.permissions.has(AssetPerm.UPDATE)) await this.life.assertCategoryAllowed(principal, asset);
      return (await this.openLoss(asset, principal, body, source, true)).id;
    });
    return this.query.forMutation(id, principal);
  }

  /** Leaver clearance, line MISSING: opens the write-off for the asset the leaver still holds. Does nothing when one is already open. */
  async openLossForClearance(principal: Principal, assetId: string, reason: string): Promise<void> {
    await this.prisma.runInTx(async () => {
      const asset = await this.life.lock(assetId);
      if (asset.disposalPending) return;
      await this.openLoss(asset, principal, { reason }, undefined, true);
    });
  }

  /** Open a write-off in the transaction that records the source's loss, with the asset already locked. */
  async openLoss(asset: AssetRow, principal: Principal, body: ReportLossBody, source?: LossSource, deferStatus = false): Promise<Disposal> {
    this.assertNoPending(asset, 'writeoff.request');
    const reason = body.reason.trim();
    const policeReportRef = (body.policeReportRef ?? body.policeRef)?.trim() || null;
    if (body.theft && !policeReportRef) throw ApiError.validation([{ field: 'policeReportRef', message: 'a police report reference is required for theft' }]);
    if (policeReportRef && policeReportRef.length > 60) throw ApiError.validation([{ field: 'policeReportRef', message: 'use at most 60 characters' }]);
    const now = this.clock.now();
    const lastSeenAt = body.lastSeenAt ? new Date(body.lastSeenAt) : null;
    if (lastSeenAt && (!Number.isFinite(lastSeenAt.getTime()) || lastSeenAt > now)) throw ApiError.validation([{ field: 'lastSeenAt', message: 'must be a valid date in the past or today' }]);
    const loan = source && 'loanId' in source ? source : null;
    const ticketId = source && 'ticketId' in source ? source.ticketId : null;
    if (asset.status === 'ON_LOAN' && !loan) throw ApiError.businessRule('BR-040', 'Confirm loans through the loan loss review');
    const allowed = [...(loan ? ['ON_LOAN'] : ['IN_STOCK', 'ASSIGNED']), ...(ticketId ? ['IN_REPAIR'] : [])];
    if (!allowed.includes(asset.status)) throw new ApiError('INVALID_TRANSITION', 'This asset cannot be reported lost', { from: asset.status, to: 'LOST', allowed });
    if (body.lossAttachmentId) {
      const attachment = await this.db.attachment.findFirst({
        where: {
          id: body.lossAttachmentId,
          OR: [{ ownerType: 'ASSET', ownerId: asset.id }, ...(ticketId ? [{ ownerType: 'TICKET', ownerId: ticketId }] : [])],
          kind: { notIn: ['INVOICE', 'QUOTE'] },
        },
        select: { id: true },
      });
      if (!attachment) throw ApiError.validation([{ field: 'lossAttachmentId', message: 'use evidence attached to the asset or source ticket' }]);
    }
    const assignment = await this.db.assignment.findFirst({ where: { assetId: asset.id, returnedAt: null }, select: { id: true, assignedAt: true, userId: true } });
    const holderId = loan?.borrowerId ?? asset.currentHolderId ?? assignment?.userId ?? null;
    const dataAtRisk = asset.itemModel.category.requiresDataWipe;
    const row = await this.db.disposal.create({
      data: {
        assetId: asset.id,
        method: 'WRITE_OFF',
        reason,
        proposedById: principal.userId,
        policeReportRef,
        lastSeenAt,
        previousAssetStatus: asset.status,
        sourceLoanId: loan?.loanId,
        sourceTicketId: ticketId,
        sourceAssignmentId: assignment?.id,
        lossHolderId: holderId,
        lossAttachmentId: body.lossAttachmentId,
        dataAtRisk,
        currency: asset.currency,
        createdAt: now,
      },
    });
    if (deferStatus) await this.setPending(asset, row.id);
    else await this.applyLoss(asset, row, policeReportRef ? `${reason} (ref ${policeReportRef})` : reason, principal.userId);
    await this.engine.submit('WRITE_OFF', row.id);
    if (dataAtRisk) {
      const ctoId = await this.settings.get<string | null>('approver.cto');
      const cto = ctoId ? await this.db.user.findFirst({ where: { id: ctoId, status: { not: 'INACTIVE' } }, select: { id: true } }) : null;
      const recipients = cto ? [cto.id] : [];
      await this.notifier.notify(
        recipients.map((userId) => ({
          userId,
          type: 'DISPOSAL_PENDING',
          key: `DATA_AT_RISK:${row.id}`,
          title: 'Data at risk on lost asset',
          message: `${asset.tag} was reported lost and may contain company data.`,
          link: `/disposals/${row.id}`,
          entityType: 'disposal',
          entityId: row.id,
        })),
      );
    }
    await this.life.audit.record({
      action: 'writeoff.request',
      entityType: 'disposal',
      entityId: row.id,
      reason,
      before: { assetStatus: asset.status, disposalPending: false },
      after: {
        assetId: asset.id,
        assetStatus: deferStatus ? asset.status : 'LOST',
        disposalPending: true,
        status: row.status,
        policeReportRef,
        dataAtRisk,
        sourceLoanId: loan?.loanId,
        sourceTicketId: ticketId,
      },
    });
    return row;
  }

  /** LOSS_REVIEW_HR (SRS 5.3): when the second loss of one holder within 12 months is approved, HR is asked for a review. Only approved or completed losses count. */
  private async flagRepeatLoss(row: Disposal, holderId: string | null, asset: AssetRow): Promise<void> {
    if (!holderId) return;
    const since = new Date(this.clock.now().getTime() - 365 * 86_400_000);
    const n = await this.db.disposal.count({ where: { method: 'WRITE_OFF', lossHolderId: holderId, createdAt: { gte: since }, status: { in: ['APPROVED', 'COMPLETED'] } } });
    if (n < 2) return;
    const holder = await this.db.user.findUnique({ where: { id: holderId }, select: { name: true } });
    await this.notifier.notify(
      (await this.notifier.holdersOf(['HR'])).map((userId) => ({
        userId,
        type: 'LOSS_REVIEW_HR',
        key: `LOSS_REVIEW:${holderId}:${asset.id}`,
        title: 'Loss review needed',
        message: `${holder?.name ?? 'An employee'} has ${n} losses in 12 months. HR review needed.`,
        link: `/employees/${holderId}`,
        entityType: 'disposal',
        entityId: row.id,
      })),
    );
  }

  private async applyLoss(asset: AssetRow, row: Disposal, reason: string, actorId: string): Promise<AssetRow> {
    if (row.sourceAssignmentId) {
      const assignment = await this.db.assignment.findUniqueOrThrow({ where: { id: row.sourceAssignmentId }, select: { id: true, assignedAt: true } });
      await this.db.assignment.updateMany({
        where: { id: assignment.id, returnedAt: null },
        data: { returnedAt: new Date(Math.max(this.clock.now().getTime(), assignment.assignedAt.getTime())), closeReason: 'LOST', receivedById: actorId },
      });
    }
    const next = await this.life.setStatus(asset, 'LOST', {
      reason,
      actorId,
      refType: 'disposal',
      refId: row.id,
      flow: 'writeoff',
      data: { currentHolderId: null, lossReviewPending: false, disposalPending: true, pendingDisposalId: row.id },
    });
    await this.recordHolder(asset.id, row.lossHolderId, null, reason, actorId, row.id);
    return next;
  }

  async lock(id: string) {
    const row = await this.db.disposal.findUnique({ where: { id }, select: { assetId: true } });
    if (!row) throw ApiError.notFound('Disposal');
    const asset = await this.life.lock(row.assetId);
    await this.db.$queryRaw`SELECT id FROM disposals WHERE id = ${id}::uuid FOR UPDATE`;
    const disposal = await this.db.disposal.findUniqueOrThrow({ where: { id } });
    return { asset, disposal };
  }

  private async setPending(asset: AssetRow, id: string | null): Promise<void> {
    await this.db.asset.update({
      where: { id: asset.id },
      data: { disposalPending: id !== null, pendingDisposalId: id, version: { increment: 1 } },
    });
  }

  private async recordHolder(assetId: string, from: string | null, to: string | null, reason: string, actorId: string, disposalId: string) {
    if (from === to) return;
    await this.life.history(
      {
        assetId,
        eventType: 'HOLDER_CHANGE',
        fromHolderId: from,
        toHolderId: to,
        reason,
        refType: 'disposal',
        refId: disposalId,
      },
      actorId,
    );
  }

  async decide(principal: Principal, id: string, body: DisposalDecisionBody) {
    const decision = body.decision === 'APPROVE' || body.decision === 'APPROVED' ? 'APPROVE' : 'REJECT';
    await this.prisma.runInTx(async () => {
      const { disposal } = await this.lock(id);
      const subjectType = disposalSubject(disposal.method);
      if (disposal.proposedById === principal.userId) {
        throw new ApiError('SELF_APPROVAL', 'You cannot decide your own disposal').withDenied({
          action: subjectType === 'WRITE_OFF' ? 'writeoff.approve' : 'disposal.approve',
          entityType: 'disposal',
          entityId: id,
          input: { decision },
        });
      }
      if (disposal.status !== 'PROPOSED') throw ApiError.conflict('The disposal has already been decided', { status: disposal.status });
      const steps = await this.db.approval.findMany({
        where: { subjectType, subjectId: id, status: { in: [...OPEN_STEPS] } },
        orderBy: [{ stepOrder: 'asc' }, { attempt: 'desc' }],
      });
      const current = steps.filter((step) => step.stepOrder === steps[0]?.stepOrder);
      if (!current.length) throw ApiError.conflict('The disposal has no open approval step');
      const delegates = await this.db.delegation.findMany({
        where: { delegateId: principal.userId, revokedAt: null, startsAt: { lte: this.clock.now() }, endsAt: { gt: this.clock.now() }, delegatorId: { in: current.map((step) => step.approverId) } },
        select: { delegatorId: true },
      });
      const step = current.find((item) => item.approverId === principal.userId) ?? current.find((item) => delegates.some((d) => d.delegatorId === item.approverId)) ?? current[0];
      await this.engine.decide(step.id, decision, { comment: body.comment }, principal);
    });
    return this.query.forMutation(id, principal);
  }

  async approved(id: string, ctx: DecisionContext) {
    const { asset, disposal } = await this.lock(id);
    const isLoss = disposal.method === 'WRITE_OFF';
    if (!asset.disposalPending || asset.pendingDisposalId !== id || disposal.status !== 'PROPOSED' || (isLoss && asset.status !== 'LOST' && asset.status !== disposal.previousAssetStatus)) {
      throw ApiError.conflict('The disposal no longer matches the active asset lifecycle', { assetStatus: asset.status, status: disposal.status });
    }
    const next = isLoss
      ? asset.status === 'LOST'
        ? asset
        : await this.applyLoss(asset, disposal, ctx.comment ?? disposal.reason, ctx.decidedById)
      : await this.life.setStatus(asset, 'RETIRED', {
          reason: ctx.comment ?? disposal.reason,
          actorId: ctx.decidedById,
          refType: 'disposal',
          refId: id,
        });
    await this.db.disposal.update({
      where: { id },
      data: {
        status: 'APPROVED',
        approvedById: ctx.decidedById,
        approvedAt: ctx.now,
        ...(ctx.override ? { overriddenById: ctx.decidedById, overrideReason: ctx.comment, overriddenAt: ctx.now } : {}),
      },
    });
    await this.life.audit.record({
      action: isLoss ? 'writeoff.approve' : 'disposal.approve',
      entityType: 'disposal',
      entityId: id,
      reason: ctx.comment,
      before: { status: disposal.status, assetStatus: asset.status },
      after: { status: 'APPROVED', assetStatus: next.status, approvedById: ctx.decidedById, override: ctx.override },
    });
    await this.notifyDecision(disposal, 'APPROVED');
    if (isLoss) await this.flagRepeatLoss(disposal, disposal.lossHolderId, asset);
  }

  async rejected(id: string, ctx: DecisionContext) {
    const { asset, disposal } = await this.lock(id);
    if (!asset.disposalPending || asset.pendingDisposalId !== id || disposal.status !== 'PROPOSED') throw ApiError.conflict('The disposal is no longer pending');
    const reason = ctx.comment ?? '';
    await this.db.disposal.update({ where: { id }, data: { status: 'REJECTED', rejectionReason: reason } });
    const isLoss = disposal.method === 'WRITE_OFF';
    const previous = disposal.previousAssetStatus ?? 'IN_STOCK';
    let next = asset;
    if (isLoss && asset.status === 'LOST') {
      if (disposal.sourceAssignmentId) {
        await this.db.assignment.updateMany({
          where: { id: disposal.sourceAssignmentId, closeReason: 'LOST' },
          data: { returnedAt: null, closeReason: null, receivedById: null },
        });
      }
      if (disposal.sourceLoanId) {
        await this.db.loan.update({ where: { id: disposal.sourceLoanId }, data: { lostConfirmedAt: null, lostConfirmedById: null } });
      }
      next = await this.life.setStatus(asset, previous, {
        reason,
        actorId: ctx.decidedById,
        refType: 'disposal',
        refId: id,
        flow: 'writeoff',
        data: { ...CLEARED, currentHolderId: disposal.lossHolderId, lossReviewPending: !!disposal.sourceLoanId },
      });
      await this.recordHolder(asset.id, null, disposal.lossHolderId, reason, ctx.decidedById, id);
    } else {
      await this.setPending(asset, null);
    }
    await this.life.audit.record({
      action: isLoss ? 'writeoff.reject' : 'disposal.reject',
      entityType: 'disposal',
      entityId: id,
      reason,
      before: { status: disposal.status, assetStatus: asset.status },
      after: { status: 'REJECTED', assetStatus: next.status, disposalPending: false },
    });
    await this.notifyDecision(disposal, 'REJECTED', reason);
  }

  /** Returns custody to stock via the caller and cancels an unfinished write-off within the same asset lock. */
  async cancelFound(asset: AssetRow, note: string, actorId: string): Promise<boolean> {
    if (!asset.pendingDisposalId) return false;
    const { disposal } = await this.lock(asset.pendingDisposalId);
    if (disposal.method !== 'WRITE_OFF' || !['PROPOSED', 'APPROVED'].includes(disposal.status)) return false;
    const reason = 'Asset found';
    const cancelledSteps = await this.engine.cancelOpen('WRITE_OFF', disposal.id);
    await this.db.disposal.update({ where: { id: disposal.id }, data: { status: 'REJECTED', rejectionReason: 'asset found' } });
    if (disposal.sourceLoanId) {
      await this.db.loan.update({
        where: { id: disposal.sourceLoanId },
        data: { status: 'RETURNED', returnedAt: this.clock.now(), conditionIn: asset.condition, receivedById: actorId },
      });
    }
    await this.life.audit.record({
      action: 'writeoff.reject',
      entityType: 'disposal',
      entityId: disposal.id,
      reason: note.trim() || reason,
      before: { status: disposal.status },
      after: { status: 'REJECTED', rejectionReason: 'asset found', cancelledSteps },
    });
    await this.notifyDecision(disposal, 'REJECTED', reason);
    return true;
  }

  private async notifyDecision(disposal: Disposal, status: 'APPROVED' | 'REJECTED', reason?: string) {
    await this.notifier.notify({
      userId: disposal.proposedById,
      type: 'REQUEST_DECIDED',
      key: `DISPOSAL:${disposal.id}:${status}`,
      title: `${disposal.method === 'WRITE_OFF' ? 'Write-off' : 'Disposal'} ${status.toLowerCase()}`,
      message: reason ? reason.slice(0, 500) : 'The approval chain is complete.',
      link: `/disposals/${disposal.id}`,
      entityType: 'disposal',
      entityId: disposal.id,
    });
  }

  async recordWipe(principal: Principal, id: string, body: DisposalWipeBody) {
    this.requireProposal(principal);
    await this.prisma.runInTx(async () => {
      const { asset, disposal } = await this.lock(id);
      await this.life.assertCategoryAllowed(principal, asset);
      if (disposal.status !== 'APPROVED') throw new ApiError('NOT_FULLY_APPROVED', 'Approve the disposal before recording its wipe', { status: disposal.status });
      if (disposal.dataAtRisk || (asset.itemModel.category.requiresDataWipe && body.dataWipeMethod === 'NOT_APPLICABLE')) {
        throw ApiError.businessRule('BR-131', 'Record an applicable wipe method for a data-bearing asset that can be wiped');
      }
      const wipeDoneById = body.wipeDoneById ?? principal.userId;
      const wipeDoneAt = body.wipeDoneAt ? new Date(body.wipeDoneAt) : this.clock.now();
      if (!Number.isFinite(wipeDoneAt.getTime()) || wipeDoneAt > this.clock.now()) throw ApiError.validation([{ field: 'wipeDoneAt', message: 'must be a valid date in the past or today' }]);
      if (!(await this.db.user.findUnique({ where: { id: wipeDoneById }, select: { id: true } }))) throw ApiError.validation([{ field: 'wipeDoneById', message: 'user not found' }]);
      const wipe = { dataWipeMethod: body.dataWipeMethod, wipeDoneById, wipeDoneAt, wipeNote: body.note?.trim() || null };
      await this.db.disposal.update({ where: { id }, data: wipe });
      await this.life.audit.record({
        action: 'disposal.wipe',
        entityType: 'disposal',
        entityId: id,
        before: { dataWipeMethod: disposal.dataWipeMethod, wipeDoneById: disposal.wipeDoneById, wipeDoneAt: disposal.wipeDoneAt },
        after: wipe,
      });
    });
    return this.query.forMutation(id, principal);
  }

  async complete(principal: Principal, id: string, body: CompleteDisposalBody) {
    this.requireProposal(principal);
    await this.prisma.runInTx(async () => {
      const { asset, disposal } = await this.lock(id);
      await this.life.assertCategoryAllowed(principal, asset);
      if (disposal.status !== 'APPROVED') throw new ApiError('NOT_FULLY_APPROVED', 'Only an approved disposal can be completed', { status: disposal.status });
      if (!asset.disposalPending || asset.pendingDisposalId !== id || asset.status !== (disposal.method === 'WRITE_OFF' ? 'LOST' : 'RETIRED')) {
        throw ApiError.conflict('The disposal no longer matches the active asset lifecycle', { assetStatus: asset.status });
      }
      if (asset.itemModel.category.requiresDataWipe && !disposal.dataAtRisk && (disposal.dataWipeMethod === 'NOT_APPLICABLE' || !disposal.wipeDoneById || !disposal.wipeDoneAt)) {
        throw ApiError.businessRule('BR-130', 'A data wipe record is required before disposal', { needsWipe: true });
      }
      if (!body.certificateAttachmentId && (disposal.method === 'SCRAP' || disposal.method === 'DONATION')) {
        throw ApiError.businessRule('FR-DSP-009', 'Attach a certificate or receipt to complete the disposal', { needsCertificate: true });
      }
      if (
        body.certificateAttachmentId &&
        !(await this.db.attachment.findFirst({
          where: { id: body.certificateAttachmentId, ownerType: 'DISPOSAL', ownerId: id, kind: { notIn: ['INVOICE', 'QUOTE'] } },
          select: { id: true },
        }))
      )
        throw ApiError.validation([{ field: 'certificateAttachmentId', message: 'select a certificate or receipt attached to this disposal' }]);
      const completedAt = this.clock.now();
      const bookValueAtDisposal = depreciationOf(asset, completedAt).bookValue;
      if (body.currency && body.currency !== 'PKR') throw ApiError.validation([{ field: 'currency', message: 'only PKR is supported' }]);
      if (!/^\d{1,12}(\.\d{1,2})?$/.test(body.proceeds)) throw ApiError.validation([{ field: 'proceeds', message: 'enter a non-negative decimal with up to two decimal places' }]);
      const proceeds = new Prisma.Decimal(body.proceeds);
      await this.life.setStatus(asset, 'DISPOSED', {
        reason: body.reason,
        actorId: principal.userId,
        refType: 'disposal',
        refId: id,
        data: { ...CLEARED, lossReviewPending: false },
      });
      if (disposal.method === 'WRITE_OFF') {
        // HR-03: the loss is settled, so a MISSING clearance line for this asset no longer blocks the leaver.
        const lines = await this.db.clearanceLine.findMany({ where: { assetId: asset.id, status: 'MISSING' }, select: { id: true, employeeEventId: true } });
        for (const line of lines) {
          await this.db.clearanceLine.update({ where: { id: line.id }, data: { status: 'ESCALATED_HR', note: 'Write-off completed', closedById: principal.userId, closedAt: completedAt } });
          await this.life.audit.record({
            action: AuditAction.ASSET_UPDATE,
            entityType: 'asset',
            entityId: asset.id,
            reason: 'Write-off completed',
            before: { clearanceStatus: 'MISSING' },
            after: { clearanceLineId: line.id, clearanceStatus: 'ESCALATED_HR', disposalId: id, eventId: line.employeeEventId },
          });
        }
      }
      await this.db.disposal.update({
        where: { id },
        data: {
          status: 'COMPLETED',
          completedAt,
          bookValueAtDisposal,
          proceeds,
          currency: body.currency ?? 'PKR',
          counterparty: body.counterparty?.trim() || null,
          certificateAttachmentId: body.certificateAttachmentId,
        },
      });
      await this.life.audit.record({
        action: 'disposal.complete',
        entityType: 'disposal',
        entityId: id,
        reason: body.reason,
        before: { status: disposal.status, assetStatus: asset.status },
        after: { status: 'COMPLETED', assetStatus: 'DISPOSED', disposalPending: false, bookValueAtDisposal, proceeds, certificateAttachmentId: body.certificateAttachmentId },
      });
    });
    return this.query.forMutation(id, principal);
  }
}
