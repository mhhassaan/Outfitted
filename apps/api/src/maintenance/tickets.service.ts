import { Injectable } from '@nestjs/common';
import { AssetStatus, DataWipeMethod, Prisma } from '@prisma/client';
import { depreciationOf } from '../assets/asset-view';
import { repairOrReplace } from '../assets/depreciation';
import { AssetLifecycle } from '../assets/asset-lifecycle.service';
import { AuditAction } from '../audit/audit-actions';
import { scopeFor } from '../auth/scope';
import { ApiError } from '../common/api-error';
import { ClockService } from '../common/clock.service';
import type { Principal } from '../common/permissions';
import type { ReportLossBody } from '../disposals/disposals.dto';
import { DisposalsService } from '../disposals/disposals.service';
import { LoansService } from '../loans/loans.service';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { MaintenanceNotifier, TicketNoticeSubject } from './maintenance-notifier.service';
import { MaintPerm, OPEN_TICKET_STATUSES, canSeeTicketCost } from './maintenance-permissions';
import type { CancelTicketBody, CloseTicketBody, CreateTicketBody, DeclineRetireBody, ReopenTicketBody, UpdateTicketBody } from './maintenance.dto';
import { TicketAssetService, TicketRef } from './ticket-asset.service';
import { TicketsQueryService } from './tickets-query.service';
import { TicketStatusName, assertTicketTransition, canReopenOn, dayOf, defaultTitle, nextDueAfter, shouldAutoClose, ticketNumber } from './ticket-math';

/**
 * Fault tickets: report, triage, repair, resolve, close, cancel, reopen and the repair-or-replace advice
 * (SRS 3.9, 4.5.5, FR-MNT-001 to 016, 020 to 022). Every write runs in one short transaction with the asset row
 * locked, moves the asset only through the shared transition map and writes its audit row last.
 */
@Injectable()
export class TicketsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly life: AssetLifecycle,
    private readonly assets: TicketAssetService,
    private readonly notifier: MaintenanceNotifier,
    private readonly settings: SettingsService,
    private readonly clock: ClockService,
    private readonly query: TicketsQueryService,
    private readonly loans: LoansService,
    private readonly disposals: DisposalsService,
  ) {}

  private get db() {
    return this.prisma.client;
  }

  private async lockTicket(id: string) {
    const rows = await this.db.$queryRaw<{ id: string }[]>`SELECT id::text AS id FROM maintenance_tickets WHERE id = ${id}::uuid FOR UPDATE`;
    if (rows.length === 0) throw ApiError.notFound('Ticket');
    const t = await this.db.maintenanceTicket.findUnique({
      where: { id },
      include: { asset: { select: { id: true, tag: true, currentHolderId: true, itemModel: { select: { categoryId: true } } } } },
    });
    if (!t) throw ApiError.notFound('Ticket');
    return t;
  }

  private refOf(t: { id: string; number: number; type: 'CORRECTIVE' | 'PREVENTIVE'; assetId: string; assetStatusBefore: AssetStatus }): TicketRef {
    return { id: t.id, number: t.number, type: t.type, assetId: t.assetId, assetStatusBefore: t.assetStatusBefore };
  }

  private subject(
    t: Prisma.MaintenanceTicketGetPayload<{ include: { asset: { select: { id: true; tag: true; currentHolderId: true; itemModel: { select: { categoryId: true } } } } } }>,
    status?: string,
  ): TicketNoticeSubject {
    return { id: t.id, number: t.number, status: status ?? t.status, priority: t.priority, reportedById: t.reportedById, assigneeId: t.assigneeId, asset: t.asset };
  }

  /** A caller who may read the ticket: inside the tickets.read scope, else 404 (FR-MNT-015). */
  private async assertReadable(id: string, p: Principal): Promise<void> {
    await this.query.assertInScope(id, p);
  }

  private assertNoDisposal(asset: { disposalPending: boolean; pendingDisposalId: string | null }) {
    if (asset.disposalPending) throw new ApiError('DISPOSAL_PENDING', 'The asset is waiting for a disposal decision', { disposalId: asset.pendingDisposalId });
  }

  async reportLost(id: string, dto: ReportLossBody, p: Principal) {
    return this.prisma.runInTx(async () => {
      const ticket = await this.lockTicket(id);
      const asset = await this.life.lock(ticket.assetId);
      await this.life.assertCategoryAllowed(p, asset);
      if (ticket.status === 'CLOSED' || ticket.status === 'CANCELLED') throw ApiError.conflict('Report the loss on an open ticket', { status: ticket.status });
      return this.disposals.reportLost(p, asset.id, dto, { ticketId: id });
    });
  }

  // ---- create ---------------------------------------------------------------------------------------------------------

  async create(dto: CreateTicketBody, p: Principal) {
    const type = dto.type ?? 'CORRECTIVE';
    const manage = p.permissions.has(MaintPerm.MANAGE);
    if (type === 'PREVENTIVE' && !manage) throw ApiError.forbidden('Only IT can open a preventive ticket', { required: [MaintPerm.MANAGE] });
    const scope = scopeFor(p, MaintPerm.CREATE) ?? 'OWN';
    const now = this.clock.now();
    const description = dto.description.trim();
    if (description.length < 10) throw ApiError.validation([{ field: 'description', message: 'describe the fault in 10 to 2,000 characters' }]);
    const id = await this.prisma.runInTx(async () => {
      const asset = await this.life.lock(dto.assetId);
      const open = await this.assets.openAssignment(asset.id);
      // OWN: an asset the caller holds, or one found with nobody holding it (QR scan, FR-MNT-001). Someone else's asset is not visible.
      if (scope === 'OWN' && asset.currentHolderId !== p.userId && (asset.currentHolderId || open)) throw ApiError.notFound('Asset');
      if (manage) await this.life.assertCategoryAllowed(p, asset);
      this.assertNoDisposal(asset);
      const dup = await this.db.maintenanceTicket.findFirst({
        where: { assetId: asset.id, type: 'CORRECTIVE', OR: [{ status: { in: [...OPEN_TICKET_STATUSES] } }, { status: 'RESOLVED', recommendRetire: true }] },
        select: { id: true, number: true, status: true },
      });
      if (type === 'CORRECTIVE' && dup) {
        throw ApiError.conflict(`${asset.tag} already has an open repair ticket (${ticketNumber(dup.number)})`, {
          ticketId: dup.id,
          number: dup.number,
          status: dup.status,
          link: `/tickets/${dup.id}`,
        });
      }
      let before: AssetStatus = asset.status;
      if (type === 'CORRECTIVE') {
        if (asset.status === 'ON_LOAN') before = 'IN_STOCK';
        else if (asset.status === 'IN_REPAIR') before = open ? 'ASSIGNED' : 'IN_STOCK';
        else if (asset.status !== 'IN_STOCK' && asset.status !== 'ASSIGNED') {
          throw new ApiError('INVALID_TRANSITION', `An asset that is ${asset.status} cannot be reported as faulty`, {
            from: asset.status,
            to: 'IN_REPAIR',
            allowed: ['IN_STOCK', 'ASSIGNED', 'ON_LOAN'],
          });
        }
      } else if (['DISPOSED', 'RETIRED', 'LOST', 'ORDERED'].includes(asset.status)) {
        throw new ApiError('INVALID_TRANSITION', `No maintenance for an asset that is ${asset.status}`, { from: asset.status });
      }
      const ticket = await this.db.maintenanceTicket.create({
        data: {
          assetId: asset.id,
          type,
          status: 'OPEN',
          priority: dto.priority ?? 'MEDIUM',
          title: (dto.title?.trim() || defaultTitle(description)).slice(0, 150),
          issue: description,
          reportedById: p.userId,
          assetStatusBefore: before,
          currency: asset.currency,
          openedAt: now,
        },
        select: { id: true, number: true, type: true, assetId: true, assetStatusBefore: true, priority: true, reportedById: true, assigneeId: true },
      });
      if (type === 'CORRECTIVE') {
        const reason = `Fault reported: ${ticketNumber(ticket.number)}`;
        if (asset.status === 'ON_LOAN') {
          const repairLoanId = await this.loans.sendToRepair(asset, ticket.id, p, reason);
          await this.db.maintenanceTicket.update({ where: { id: ticket.id }, data: { repairLoanId } });
        } else {
          await this.assets.putInRepair(asset, this.refOf(ticket), p.userId, reason);
        }
      }
      await this.life.audit.record({
        action: AuditAction.TICKET_CREATE,
        entityType: 'ticket',
        entityId: ticket.id,
        after: {
          number: ticket.number,
          assetId: asset.id,
          tag: asset.tag,
          type,
          priority: ticket.priority,
          assetStatus: type === 'CORRECTIVE' ? 'IN_REPAIR' : asset.status,
          assetStatusBefore: before,
        },
      });
      await this.notifier.opened({ ...ticket, status: 'OPEN', asset: { tag: asset.tag, currentHolderId: asset.currentHolderId, itemModel: { categoryId: asset.itemModel.categoryId } } }, p.userId);
      return ticket.id;
    });
    return this.query.detail(id, p);
  }

  // ---- update (triage, vendor, costs, status) -------------------------------------------------------------------------

  async update(id: string, dto: UpdateTicketBody, p: Principal) {
    const fields = Object.keys(dto).filter((k) => (dto as Record<string, unknown>)[k] !== undefined);
    if (fields.length === 0) throw ApiError.validation([{ field: 'status', message: 'nothing to change' }]);
    const touchesCost = dto.partsCost !== undefined || dto.labourCost !== undefined;
    if (touchesCost && !canSeeTicketCost(p.permissions)) throw ApiError.forbidden('Cost fields need assets.cost.read', { required: [MaintPerm.COST_READ] });
    if (dto.status === 'OPEN') throw ApiError.validation([{ field: 'status', message: 'use POST /tickets/{id}/reopen with a reason' }]);
    if (dto.status === 'CLOSED') return this.close(id, { resolution: dto.resolution, returnTo: dto.returnTo, dataWipeMethod: dto.dataWipeMethod }, p);
    const now = this.clock.now();
    const out = await this.prisma.runInTx(async () => {
      const t = await this.lockTicket(id);
      const asset = await this.life.lock(t.assetId);
      await this.life.assertCategoryAllowed(p, asset);
      if (dto.status || dto.assetInRepair) this.assertNoDisposal(asset);
      const from = t.status as TicketStatusName;
      if (from === 'CLOSED' || from === 'CANCELLED') {
        throw new ApiError('INVALID_TRANSITION', `A ${from} ticket cannot be changed`, { from, allowed: from === 'CLOSED' ? ['OPEN'] : [] });
      }
      const data: Prisma.MaintenanceTicketUncheckedUpdateInput = {};
      const before: Record<string, unknown> = {};
      const after: Record<string, unknown> = {};
      const set = <K extends keyof Prisma.MaintenanceTicketUncheckedUpdateInput>(key: K, value: Prisma.MaintenanceTicketUncheckedUpdateInput[K], was: unknown) => {
        data[key] = value;
        before[key as string] = was;
        after[key as string] = value instanceof Prisma.Decimal ? value.toFixed(2) : value;
      };
      const assigneeChanged = dto.assigneeId !== undefined && dto.assigneeId !== t.assigneeId;
      if (assigneeChanged) {
        if (dto.assigneeId) await this.query.assertAssignee(dto.assigneeId);
        set('assigneeId', dto.assigneeId, t.assigneeId);
      }
      if (dto.vendorId !== undefined && dto.vendorId !== t.vendorId) {
        if (dto.vendorId && !(await this.db.vendor.findUnique({ where: { id: dto.vendorId }, select: { id: true } }))) throw ApiError.validation([{ field: 'vendorId', message: 'vendor not found' }]);
        set('vendorId', dto.vendorId, t.vendorId);
      }
      if (dto.warrantyClaim !== undefined && dto.warrantyClaim !== t.warrantyClaim) set('warrantyClaim', dto.warrantyClaim, t.warrantyClaim);
      if (dto.warrantyClaimRef !== undefined && dto.warrantyClaimRef !== t.warrantyClaimRef) set('warrantyClaimRef', dto.warrantyClaimRef, t.warrantyClaimRef);
      if (dto.diagnosis !== undefined && dto.diagnosis !== t.diagnosis) set('diagnosis', dto.diagnosis, t.diagnosis);
      if (dto.priority !== undefined && dto.priority !== t.priority) set('priority', dto.priority, t.priority);
      if (dto.partsCost !== undefined) set('partsCost', new Prisma.Decimal(dto.partsCost), t.partsCost.toFixed(2));
      if (dto.labourCost !== undefined) set('labourCost', new Prisma.Decimal(dto.labourCost), t.labourCost.toFixed(2));
      if (dto.downtimeHours !== undefined) set('downtimeHours', dto.downtimeHours === null ? null : new Prisma.Decimal(dto.downtimeHours), t.downtimeHours?.toFixed(2) ?? null);
      if (dto.resolution !== undefined && dto.status !== 'RESOLVED' && dto.resolution !== t.resolution) set('resolution', dto.resolution, t.resolution);

      // The claim reference belongs to a claim; a ref without the flag is a mistake.
      const claim = dto.warrantyClaim ?? t.warrantyClaim;
      if (!claim && (dto.warrantyClaimRef ?? null) !== null) throw ApiError.validation([{ field: 'warrantyClaimRef', message: 'set warrantyClaim to true to record a claim reference' }]);

      let statusChanged = false;
      let verdict: { recommend: boolean; reasons: string[] } | null = null;
      let target: AssetStatus | null = null;
      if (dto.status && dto.status !== from) {
        assertTicketTransition(from, dto.status, t.id);
        statusChanged = true;
        const next = dto.status;
        if (next === 'IN_PROGRESS') {
          const who = dto.assigneeId === undefined ? t.assigneeId : dto.assigneeId;
          if (!who) {
            set('assigneeId', p.userId, null);
          }
        }
        if (next === 'WAITING_VENDOR') {
          const vendor = dto.vendorId === undefined ? t.vendorId : dto.vendorId;
          if (!vendor) throw ApiError.validation([{ field: 'vendorId', message: 'choose the vendor the item is sent to' }]);
          const claimRef = dto.warrantyClaimRef === undefined ? t.warrantyClaimRef : dto.warrantyClaimRef;
          if (claim && !claimRef) throw ApiError.validation([{ field: 'warrantyClaimRef', message: 'a warranty claim needs its reference before the item goes to the vendor' }]);
        }
        if (next === 'RESOLVED') {
          const resolution = (dto.resolution ?? t.resolution ?? '').trim();
          if (!resolution) throw ApiError.validation([{ field: 'resolution', message: 'describe what was done (required to mark a ticket repaired)' }]);
          const parts = dto.partsCost !== undefined ? new Prisma.Decimal(dto.partsCost) : t.partsCost;
          const labour = dto.labourCost !== undefined ? new Prisma.Decimal(dto.labourCost) : t.labourCost;
          const res = await this.resolveEffects(t, asset, { parts, labour, returnTo: dto.returnTo, wipe: dto.dataWipeMethod, principal: p, now });
          verdict = res.verdict;
          target = res.assetStatus;
          set('resolution', resolution, t.resolution);
          set('resolvedAt', now, null);
          set('recommendRetire', res.verdict.recommend, t.recommendRetire);
        }
        if (next === 'CANCELLED') {
          const reason = dto.cancelReason?.trim();
          if (!reason) throw ApiError.validation([{ field: 'cancelReason', message: 'A reason is required to cancel. Use 10 to 500 characters.' }]);
          target = await this.cancelEffects(t, asset, p.userId);
          set('cancelReason', reason, null);
        }
        set('status', next, from);
      }
      if (dto.assetInRepair !== undefined) {
        if (t.type !== 'PREVENTIVE') throw ApiError.validation([{ field: 'assetInRepair', message: 'only a preventive ticket chooses this' }]);
        if (dto.assetInRepair && asset.status !== 'IN_REPAIR') {
          const reason = `Preventive work ${ticketNumber(t.number)}`;
          if (asset.status === 'ON_LOAN') {
            const repairLoanId = await this.loans.sendToRepair(asset, id, p, reason);
            set('repairLoanId', repairLoanId, t.repairLoanId);
            set('assetStatusBefore', 'IN_STOCK', t.assetStatusBefore);
          } else {
            await this.assets.putInRepair(asset, this.refOf(t), p.userId, reason);
          }
          target = 'IN_REPAIR';
        }
      }
      if (Object.keys(data).length === 0 && !target) return { id, changed: false as const };
      const updated = await this.db.maintenanceTicket.update({
        where: { id },
        data,
        include: { asset: { select: { id: true, tag: true, currentHolderId: true, itemModel: { select: { categoryId: true } } } } },
      });

      if (statusChanged) {
        await this.life.audit.record({
          action: AuditAction.TICKET_STATUS_CHANGE,
          entityType: 'ticket',
          entityId: id,
          reason: dto.cancelReason ?? dto.resolution,
          before: { status: from, ...before },
          after: { status: dto.status, number: t.number, assetStatus: target ?? undefined, ...after },
        });
        if (dto.status === 'RESOLVED') {
          await this.life.audit.record({
            action: AuditAction.TICKET_RESOLVE,
            entityType: 'ticket',
            entityId: id,
            after: {
              number: t.number,
              recommendRetire: verdict?.recommend ?? false,
              reasons: verdict?.reasons ?? [],
              assetStatus: target,
              ...(touchesCost ? { partsCost: updated.partsCost.toFixed(2), labourCost: updated.labourCost.toFixed(2) } : {}),
            },
          });
          if (t.scheduleId && t.type === 'PREVENTIVE') await this.completeSchedule(t.scheduleId, dayOf(now));
          if (verdict?.recommend) await this.notifier.retireRecommended(this.subject(updated), p.userId);
        }
        if (dto.status === 'CANCELLED') await this.collectLoanerOf(t, p.userId, 'Ticket cancelled');
        await this.notifier.statusChanged(this.subject(updated), p.userId);
      } else {
        const edited = Object.keys(after).filter((k) => k !== 'assigneeId');
        if (edited.length > 0 || target) {
          const pick = (o: Record<string, unknown>) => Object.fromEntries(edited.map((k) => [k, o[k]]));
          await this.life.audit.record({
            action: AuditAction.TICKET_STATUS_CHANGE,
            entityType: 'ticket',
            entityId: id,
            before: { number: t.number, ...pick(before) },
            after: { ...pick(after), ...(target ? { assetStatus: target } : {}) },
          });
        }
      }
      if (assigneeChanged) {
        await this.life.audit.record({
          action: AuditAction.TICKET_ASSIGN,
          entityType: 'ticket',
          entityId: id,
          before: { assigneeId: t.assigneeId },
          after: { assigneeId: dto.assigneeId ?? null, number: t.number },
        });
        if (dto.assigneeId) await this.notifier.assigned(this.subject(updated), dto.assigneeId, p.userId);
      }
      return { id, changed: true as const };
    });
    return this.query.detail(out.id, p);
  }

  /**
   * RESOLVED side effects (4.5.5): the repair-or-replace test runs on the cumulative repair cost of the asset (compared
   * only when the caller may see cost, FR-MNT-011) and the age of the asset. No recommendation: the asset goes back to
   * the holder or stock. A recommendation: the asset stays IN_REPAIR, its assignment is closed as returned and it waits
   * for the disposal proposal or for IT to decline (FR-MNT-010, BR-118).
   */
  private async resolveEffects(
    t: { id: string; number: number; type: 'CORRECTIVE' | 'PREVENTIVE'; assetId: string; assetStatusBefore: AssetStatus },
    asset: Awaited<ReturnType<AssetLifecycle['load']>>,
    o: { parts: Prisma.Decimal; labour: Prisma.Decimal; returnTo?: 'HOLDER' | 'STOCK'; wipe?: DataWipeMethod; principal: Principal | null; now: Date },
  ): Promise<{ verdict: { recommend: boolean; reasons: string[] }; assetStatus: AssetStatus }> {
    const ref = this.refOf(t);
    const actor = this.life.actorId(o.principal);
    let verdict: { recommend: boolean; reasons: string[] } = { recommend: false, reasons: [] };
    if (t.type === 'CORRECTIVE') {
      const others = await this.db.maintenanceTicket.aggregate({ where: { assetId: t.assetId, id: { not: t.id }, status: { not: 'CANCELLED' } }, _sum: { partsCost: true, labourCost: true } });
      const cumulative = new Prisma.Decimal(others._sum.partsCost ?? 0)
        .plus(others._sum.labourCost ?? 0)
        .plus(o.parts)
        .plus(o.labour);
      const ratio = await this.settings.get<number>('repair.replaceRatio', { categoryId: asset.itemModel.categoryId });
      const dep = depreciationOf(asset, o.now);
      const canCost = o.principal ? canSeeTicketCost(o.principal.permissions) : true;
      verdict = repairOrReplace(canCost ? cumulative : 0, dep.bookValue, ratio, dep.pastUsefulLife);
    }
    if (verdict.recommend) {
      const wasHeld = await this.assets.openAssignment(asset.id);
      if (wasHeld) await this.assets.releaseHolder(asset, ref, actor, undefined, `Returned for disposal review: ${ticketNumber(t.number)}`);
      return { verdict, assetStatus: 'IN_REPAIR' };
    }
    if (asset.status !== 'IN_REPAIR' || !(await this.assets.tookToRepair(asset.id, ref))) return { verdict, assetStatus: asset.status };
    const to = o.returnTo ?? (await this.assets.defaultTarget(asset, ref));
    const status = await this.assets.restore(asset, ref, to, actor, { reason: `Repair complete: ${ticketNumber(t.number)}`, wipe: o.wipe });
    return { verdict, assetStatus: status };
  }

  /** Cancel never leaves the asset stuck in repair (BR-232): back to the holder, else to stock. */
  private async cancelEffects(
    t: { id: string; number: number; type: 'CORRECTIVE' | 'PREVENTIVE'; assetId: string; assetStatusBefore: AssetStatus },
    asset: Awaited<ReturnType<AssetLifecycle['load']>>,
    actorId: string | null,
  ): Promise<AssetStatus> {
    const ref = this.refOf(t);
    if (asset.status !== 'IN_REPAIR' || !(await this.assets.tookToRepair(asset.id, ref))) return asset.status;
    const to = (await this.assets.openAssignment(asset.id)) ? 'HOLDER' : 'STOCK';
    return this.assets.restore(asset, ref, to, actorId, { reason: `Ticket ${ticketNumber(t.number)} cancelled` });
  }

  private async collectLoanerOf(
    t: { id: string; number: number; type: 'CORRECTIVE' | 'PREVENTIVE'; assetId: string; assetStatusBefore: AssetStatus; loanerAssetId: string | null },
    actorId: string | null,
    reason: string,
    wipe?: DataWipeMethod,
  ): Promise<string | null> {
    return this.assets.collectLoaner({ ...this.refOf(t), loanerAssetId: t.loanerAssetId }, actorId, wipe, reason);
  }

  /** Preventive work done: next due date is the completion day plus the interval (FR-MNT-018). */
  private async completeSchedule(scheduleId: string, completedOn: string): Promise<void> {
    const s = await this.db.maintenanceSchedule.findUnique({ where: { id: scheduleId }, select: { id: true, intervalDays: true, nextDueDate: true, lastRunDate: true } });
    if (!s) return;
    const next = nextDueAfter(completedOn, s.intervalDays);
    const last = s.lastRunDate ? s.lastRunDate.toISOString().slice(0, 10) : null;
    if (last && last > completedOn) return; // a later completion already set the dates
    await this.db.maintenanceSchedule.update({ where: { id: s.id }, data: { lastRunDate: new Date(`${completedOn}T00:00:00Z`), nextDueDate: new Date(`${next}T00:00:00Z`) } });
    await this.life.audit.record({
      action: AuditAction.MASTER_UPDATE,
      entityType: 'maintenance_schedule',
      entityId: s.id,
      before: { nextDueDate: s.nextDueDate.toISOString().slice(0, 10), lastRunDate: last },
      after: { nextDueDate: next, lastRunDate: completedOn, reason: 'preventive ticket completed' },
    });
  }

  // ---- close, cancel, reopen, decline ---------------------------------------------------------------------------------

  async close(id: string, dto: CloseTicketBody, p: Principal) {
    const manage = p.permissions.has(MaintPerm.MANAGE);
    const now = this.clock.now();
    const res = await this.prisma.runInTx(async () => {
      const t = await this.lockTicket(id);
      const asset = await this.life.lock(t.assetId);
      const from = t.status as TicketStatusName;
      if (!manage) {
        // The reporter confirms a repaired ticket (4.5.5).
        if (t.reportedById !== p.userId) throw ApiError.notFound('Ticket');
        if (from !== 'RESOLVED') throw ApiError.forbidden('The reporter can only confirm a repaired ticket', { required: [MaintPerm.MANAGE] });
      } else await this.life.assertCategoryAllowed(p, asset);
      if (from !== 'RESOLVED') this.assertNoDisposal(asset);
      if (from !== 'RESOLVED' && from !== 'OPEN' && from !== 'IN_PROGRESS' && from !== 'WAITING_VENDOR') assertTicketTransition(from, 'CLOSED', id);
      const data: Prisma.MaintenanceTicketUncheckedUpdateInput = { status: 'CLOSED', closedAt: now };
      let verdict: { recommend: boolean; reasons: string[] } | null = null;
      let assetStatus: AssetStatus = asset.status;
      if (from !== 'RESOLVED') {
        const resolution = (dto.resolution ?? t.resolution ?? '').trim();
        if (!resolution) throw ApiError.validation([{ field: 'resolution', message: 'describe what was done (required to close a ticket that is not yet repaired)' }]);
        const r = await this.resolveEffects(t, asset, { parts: t.partsCost, labour: t.labourCost, returnTo: dto.returnTo, wipe: dto.dataWipeMethod, principal: p, now });
        verdict = r.verdict;
        assetStatus = r.assetStatus;
        data.resolution = resolution;
        data.resolvedAt = now;
        data.recommendRetire = r.verdict.recommend;
        if (!t.assigneeId) data.assigneeId = p.userId;
      }
      const loanerAssetId = await this.collectLoanerOf(t, p.userId, `Ticket ${ticketNumber(t.number)} closed`, dto.dataWipeMethod);
      const updated = await this.db.maintenanceTicket.update({
        where: { id },
        data,
        include: { asset: { select: { id: true, tag: true, currentHolderId: true, itemModel: { select: { categoryId: true } } } } },
      });
      await this.life.audit.record({
        action: AuditAction.TICKET_STATUS_CHANGE,
        entityType: 'ticket',
        entityId: id,
        before: { status: from },
        after: { status: 'CLOSED', number: t.number, assetStatus, loanerCollected: loanerAssetId, recommendRetire: updated.recommendRetire },
      });
      if (from !== 'RESOLVED') {
        await this.life.audit.record({
          action: AuditAction.TICKET_RESOLVE,
          entityType: 'ticket',
          entityId: id,
          after: { number: t.number, recommendRetire: verdict?.recommend ?? false, reasons: verdict?.reasons ?? [], assetStatus },
        });
        if (t.scheduleId && t.type === 'PREVENTIVE') await this.completeSchedule(t.scheduleId, dayOf(now));
        if (verdict?.recommend) await this.notifier.retireRecommended(this.subject(updated), p.userId);
      }
      await this.notifier.statusChanged(this.subject(updated), p.userId);
      return { loanerCollected: loanerAssetId !== null };
    });
    return { ...(await this.query.detail(id, p)), warnings: res.loanerCollected ? ['LOANER_COLLECTED'] : [] };
  }

  async cancel(id: string, dto: CancelTicketBody, p: Principal) {
    if (p.permissions.has(MaintPerm.MANAGE)) return this.update(id, { status: 'CANCELLED', cancelReason: dto.reason }, p);
    // The reporter cancels only before work starts (FR-MNT-016).
    await this.prisma.runInTx(async () => {
      const t = await this.lockTicket(id);
      if (t.reportedById !== p.userId) throw ApiError.notFound('Ticket');
      if (t.status !== 'OPEN') throw new ApiError('INVALID_TRANSITION', 'Work has started; ask IT to cancel the ticket', { from: t.status, to: 'CANCELLED', allowed: [] });
      const asset = await this.life.lock(t.assetId);
      this.assertNoDisposal(asset);
      const target = await this.cancelEffects(t, asset, p.userId);
      const updated = await this.db.maintenanceTicket.update({
        where: { id },
        data: { status: 'CANCELLED', cancelReason: dto.reason.trim() },
        include: { asset: { select: { id: true, tag: true, currentHolderId: true, itemModel: { select: { categoryId: true } } } } },
      });
      await this.life.audit.record({
        action: AuditAction.TICKET_STATUS_CHANGE,
        entityType: 'ticket',
        entityId: id,
        reason: dto.reason,
        before: { status: 'OPEN' },
        after: { status: 'CANCELLED', number: t.number, assetStatus: target },
      });
      await this.collectLoanerOf(t, p.userId, 'Ticket cancelled');
      await this.notifier.statusChanged(this.subject(updated), p.userId);
    });
    return this.query.detail(id, p);
  }

  async reopen(id: string, dto: ReopenTicketBody, p: Principal) {
    const manage = p.permissions.has(MaintPerm.MANAGE);
    const now = this.clock.now();
    const today = dayOf(now);
    const reopenDays = await this.settings.get<number>('ticket.reopenDays');
    await this.prisma.runInTx(async () => {
      const t = await this.lockTicket(id);
      if (!manage && t.reportedById !== p.userId) throw ApiError.notFound('Ticket');
      const from = t.status as TicketStatusName;
      assertTicketTransition(from, 'OPEN', id);
      if (!canReopenOn({ status: from, resolvedAt: t.resolvedAt, closedAt: t.closedAt }, reopenDays, today)) {
        throw ApiError.businessRule('BR-220', `A ticket can be reopened within ${reopenDays} days of being ${from === 'CLOSED' ? 'closed' : 'repaired'}`, { reopenDays, status: from });
      }
      const asset = await this.life.lock(t.assetId);
      if (manage) await this.life.assertCategoryAllowed(p, asset);
      if (!['IN_STOCK', 'ASSIGNED', 'IN_REPAIR'].includes(asset.status) || asset.disposalPending) {
        throw new ApiError('INVALID_TRANSITION', `The asset is ${asset.disposalPending ? 'waiting for a disposal decision' : asset.status}; the ticket cannot be reopened`, {
          from: asset.status,
          to: 'IN_REPAIR',
          allowed: ['IN_STOCK', 'ASSIGNED', 'IN_REPAIR'],
        });
      }
      const data: Prisma.MaintenanceTicketUncheckedUpdateInput = { status: 'OPEN', closedAt: null, resolvedAt: null, recommendRetire: false };
      let assetStatus: AssetStatus = asset.status;
      if (t.type === 'CORRECTIVE' && asset.status !== 'IN_REPAIR') {
        data.assetStatusBefore = asset.status;
        await this.assets.putInRepair(asset, this.refOf(t), p.userId, `Ticket ${ticketNumber(t.number)} reopened`);
        assetStatus = 'IN_REPAIR';
      }
      const updated = await this.db.maintenanceTicket.update({
        where: { id },
        data,
        include: { asset: { select: { id: true, tag: true, currentHolderId: true, itemModel: { select: { categoryId: true } } } } },
      });
      await this.life.audit.record({
        action: AuditAction.TICKET_REOPEN,
        entityType: 'ticket',
        entityId: id,
        reason: dto.reason,
        before: { status: from, resolvedAt: t.resolvedAt?.toISOString() ?? null, closedAt: t.closedAt?.toISOString() ?? null },
        after: { status: 'OPEN', number: t.number, assetStatus },
      });
      await this.notifier.statusChanged(this.subject(updated), p.userId, `:${now.getTime()}`);
    });
    return this.query.detail(id, p);
  }

  /** IT keeps the asset in service although retirement was recommended (4.5.1): flag cleared, asset restored, reason kept. */
  async declineRetire(id: string, dto: DeclineRetireBody, p: Principal) {
    const now = this.clock.now();
    await this.prisma.runInTx(async () => {
      const t = await this.lockTicket(id);
      const asset = await this.life.lock(t.assetId);
      await this.life.assertCategoryAllowed(p, asset);
      if (!t.recommendRetire || !['RESOLVED', 'CLOSED'].includes(t.status))
        throw ApiError.conflict('The ticket has no open retirement recommendation', { recommendRetire: t.recommendRetire, status: t.status });
      if (asset.disposalPending) throw ApiError.conflict('A disposal is already proposed for this asset', { disposalId: asset.pendingDisposalId });
      // The holder's assignment was closed when the recommendation was made, so the asset goes back to stock.
      const target =
        asset.status === 'IN_REPAIR'
          ? await this.assets.restore(asset, this.refOf(t), (await this.assets.openAssignment(asset.id)) ? 'HOLDER' : 'STOCK', p.userId, { reason: `Retirement declined: ${dto.reason}` })
          : asset.status;
      const updated = await this.db.maintenanceTicket.update({
        where: { id },
        data: { recommendRetire: false, retireDeclinedAt: now, retireDeclinedById: p.userId, retireDeclinedReason: dto.reason.trim() },
        include: { asset: { select: { id: true, tag: true, currentHolderId: true, itemModel: { select: { categoryId: true } } } } },
      });
      await this.life.audit.record({
        action: AuditAction.TICKET_STATUS_CHANGE,
        entityType: 'ticket',
        entityId: id,
        reason: dto.reason,
        before: { recommendRetire: true },
        after: { recommendRetire: false, retireDeclined: true, number: t.number, assetStatus: target },
      });
      await this.notifier.statusChanged(this.subject(updated, 'RETIRE_DECLINED'), p.userId);
    });
    return this.query.detail(id, p);
  }

  // ---- loaner ---------------------------------------------------------------------------------------------------------

  async issueLoaner(id: string, assetId: string, p: Principal) {
    await this.prisma.runInTx(async () => {
      const t = await this.lockTicket(id);
      const faulty = await this.life.lock(t.assetId);
      await this.life.assertCategoryAllowed(p, faulty);
      if (!(OPEN_TICKET_STATUSES as readonly string[]).includes(t.status)) throw ApiError.conflict(`A loaner cannot be issued on a ${t.status} ticket`, { status: t.status });
      this.assertNoDisposal(faulty);
      const assignment = await this.assets.openAssignment(faulty.id);
      const repairLoan = t.repairLoanId ? await this.db.loan.findUnique({ where: { id: t.repairLoanId }, select: { borrowerId: true } }) : null;
      const holderId = assignment?.userId ?? repairLoan?.borrowerId;
      if (!holderId) throw ApiError.conflict('The asset under repair has no holder to give a loaner to', { assetId: faulty.id });
      if (await this.assets.openLoaner(id)) throw ApiError.conflict('A loaner is already out for this ticket', { ticketId: id });
      const loaner = await this.life.lock(assetId);
      await this.life.assertCategoryAllowed(p, loaner);
      await this.assets.issueLoaner({ ...this.refOf(t), holderId }, loaner, p.userId, `Loaner for ${ticketNumber(t.number)}`);
      await this.db.maintenanceTicket.update({ where: { id }, data: { loanerAssetId: assetId } });
      await this.life.audit.record({
        action: AuditAction.TICKET_ASSIGN,
        entityType: 'ticket',
        entityId: id,
        before: { loanerAssetId: t.loanerAssetId },
        after: { loanerAssetId: assetId, loanerTag: loaner.tag, number: t.number, holderId },
      });
    });
    return this.query.detail(id, p);
  }

  async returnLoaner(id: string, wipe: DataWipeMethod | undefined, p: Principal) {
    await this.prisma.runInTx(async () => {
      const t = await this.lockTicket(id);
      const faulty = await this.life.lock(t.assetId);
      await this.life.assertCategoryAllowed(p, faulty);
      const back = await this.collectLoanerOf(t, p.userId, `Loaner returned for ${ticketNumber(t.number)}`, wipe);
      if (!back) throw ApiError.conflict('No loaner is out for this ticket', { ticketId: id });
    });
    return this.query.detail(id, p);
  }

  // ---- comments -------------------------------------------------------------------------------------------------------

  async comment(id: string, body: string, p: Principal) {
    await this.assertReadable(id, p);
    const text = body.trim();
    if (!text) throw ApiError.validation([{ field: 'body', message: 'write a comment' }]);
    const c = await this.prisma.runInTx(async () => {
      const t = await this.db.maintenanceTicket.findUnique({
        where: { id },
        include: { asset: { select: { id: true, tag: true, currentHolderId: true, itemModel: { select: { categoryId: true } } } } },
      });
      if (!t) throw ApiError.notFound('Ticket');
      const row = await this.db.comment.create({ data: { ticketId: id, authorId: p.userId, body: text }, select: { id: true, body: true, createdAt: true } });
      await this.life.audit.record({ action: AuditAction.TICKET_COMMENT, entityType: 'ticket', entityId: id, after: { commentId: row.id, number: t.number, length: text.length } });
      await this.notifier.commented(this.subject(t), row.id, p.userId);
      return row;
    });
    return { id: c.id, body: c.body, createdAt: c.createdAt.toISOString(), author: { id: p.userId, name: p.name } };
  }

  // ---- automatic close (job) ------------------------------------------------------------------------------------------

  /** Closes one RESOLVED ticket whose window has passed. A closed ticket is skipped, so a second run does nothing (FR-MNT-021). */
  async autoClose(id: string, asOf: string, autoCloseDays: number): Promise<boolean> {
    const now = this.clock.now();
    return this.prisma.runInTx(async () => {
      const t = await this.lockTicket(id);
      if (!shouldAutoClose({ status: t.status as TicketStatusName, resolvedAt: t.resolvedAt, recommendRetire: t.recommendRetire, asOf, autoCloseDays })) return false;
      const loaner = await this.collectLoanerOf(t, null, `Ticket ${ticketNumber(t.number)} closed`);
      const updated = await this.db.maintenanceTicket.update({
        where: { id },
        data: { status: 'CLOSED', closedAt: now },
        include: { asset: { select: { id: true, tag: true, currentHolderId: true, itemModel: { select: { categoryId: true } } } } },
      });
      await this.life.audit.record({
        action: AuditAction.TICKET_AUTOCLOSE,
        entityType: 'ticket',
        entityId: id,
        before: { status: 'RESOLVED', resolvedAt: t.resolvedAt?.toISOString() ?? null },
        after: { status: 'CLOSED', number: t.number, autoCloseDays, loanerCollected: loaner },
      });
      await this.notifier.statusChanged(this.subject(updated), null);
      return true;
    });
  }
}
