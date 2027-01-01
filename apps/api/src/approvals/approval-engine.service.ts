import { Injectable } from '@nestjs/common';
import type { ApprovalStatus, ApprovalSubject, Prisma } from '@prisma/client';
import { AuditAction } from '../audit/audit-actions';
import { AuditService } from '../audit/audit.service';
import { ApiError } from '../common/api-error';
import { ClockService } from '../common/clock.service';
import type { Principal } from '../common/permissions';
import { AuditActor, RequestContext } from '../common/request-context.service';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { ChainPlan, PlannedStep, RuleFacts, RuleLite, planChain } from './approval-chain';
import { ApprovalNotifier } from './approval-notifier';
import { ApprovalSubjectInfo, ApprovalSubjectRegistry, DecisionContext, LIVE_STATUSES } from './approval-subject';
import { approvalForCaller, APPROVAL_INCLUDE, ApprovalRow, toApprovalView } from './approval-view';
import { ChainPortFactory } from './chain-port';

export const DECIDE_ANY = 'approvals.decide.any';
export const OVERRIDE = 'approvals.override';

type Db = Prisma.TransactionClient;

export interface DecideResult {
  approval: ReturnType<typeof toApprovalView>;
  subject: { type: ApprovalSubject; id: string; status: string };
  superseded: string[];
  nextApprovalId: string | null;
}

export interface OverrideResult {
  subjectType: ApprovalSubject;
  subjectId: string;
  status: 'APPROVED';
  overrideApprovalId: string;
  skippedSteps: { id: string; stepOrder: number; approverId: string; approverName: string; status: ApprovalStatus }[];
  overriddenAt: string;
}

export interface EscalationResult {
  escalated: boolean;
  reason?: 'NO_TARGET' | 'NOT_CURRENT';
  replacementId?: string;
  targetId?: string;
}

const iso = (d: Date) => d.toISOString();
const live = LIVE_STATUSES as readonly string[];

/**
 * The generic approval engine (SRS 3.7 algorithm). One service for every ApprovalSubject: it builds and saves the
 * chain at submit, decides steps with an optimistic UPDATE, applies delegation at decision time, escalates, lets a
 * Super Admin decide or override, and writes the audit rows and notifications in the same transaction. Side effects
 * on the subject itself go through its ApprovalSubjectHandler (see approval-subject.ts).
 */
@Injectable()
export class ApprovalEngine {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly clock: ClockService,
    private readonly ctx: RequestContext,
    private readonly settings: SettingsService,
    private readonly registry: ApprovalSubjectRegistry,
    private readonly ports: ChainPortFactory,
    private readonly notifier: ApprovalNotifier,
  ) {}

  private get db(): Db {
    return this.prisma.client;
  }

  // ---------------------------------------------------------------------------------------------------- submit

  /**
   * Algorithm steps 1 to 10, inside the caller's transaction: match the rules, resolve the approvers, apply no
   * self approval and the fallback, persist one Approval row per step, make the subject pending and notify the
   * first approver. A revised purchase or a new short-close proposal appends steps after the previous closed chain.
   */
  async submit(subject: ApprovalSubject, subjectId: string): Promise<{ plan: ChainPlan; steps: ReturnType<typeof toApprovalView>[]; info: ApprovalSubjectInfo }> {
    return this.prisma.runInTx(async () => {
      const now = this.clock.now();
      const handler = this.registry.get(subject);
      const info = await handler.load(subjectId);
      if (!info) throw ApiError.notFound(subject);
      const previous = await this.db.approval.findMany({ where: { subjectType: subject, subjectId }, select: { stepOrder: true, status: true } });
      if (previous.length && (!(subject === 'PURCHASE' || subject === 'PO_SHORT_CLOSE') || previous.some((r) => r.status === 'PENDING' || r.status === 'ESCALATED'))) {
        throw ApiError.conflict('The approval chain of this record is already saved and is never recalculated', { subjectType: subject, subjectId });
      }
      const port = this.ports.forSubject(subject);
      const requester = await port.user(info.requesterId);
      if (!requester) throw ApiError.validation([{ field: 'requesterId', message: 'requester not found' }]);
      const rules = await this.loadRules(subject);
      const facts: RuleFacts = {
        requestTypeId: info.requestTypeId,
        categoryChain: info.categoryIds?.length ? [...new Set((await Promise.all(info.categoryIds.map((id) => this.categoryChain(id)))).flat())] : await this.categoryChain(info.categoryId),
        departmentId: info.departmentId ?? requester.departmentId,
        amount: info.amount,
      };
      const holder = info.managerSubjectId ? await port.user(info.managerSubjectId) : null;
      const plan = await planChain({ rules, facts, requester: holder ? { ...requester, managerId: holder.managerId } : requester, port });
      const offset = Math.max(0, ...previous.map((row) => row.stepOrder));
      for (const step of plan.steps) step.stepOrder += offset;

      const first = plan.steps.find((s) => s.status === 'PENDING');
      if (!first) throw ApiError.internal('The approval chain has no step to decide');
      const rows: ApprovalRow[] = [];
      for (const s of plan.steps) {
        rows.push(
          await this.db.approval.create({
            data: {
              subjectType: subject,
              subjectId,
              stepOrder: s.stepOrder,
              attempt: 1,
              ruleId: s.ruleId,
              approverType: s.approverType,
              approverId: s.approverId,
              status: s.status,
              skipReason: s.skipReason,
              comment: s.fallback ? 'Fallback approver: no approver resolved for this step (BR-013)' : null,
              amountSnapshot: info.amount.toFixed(2),
              activatedAt: s.stepOrder === first.stepOrder ? now : null,
            },
            include: APPROVAL_INCLUDE,
          }),
        );
      }
      await handler.onSubmitted(info, first.stepOrder);
      const firstRow = rows.find((r) => r.stepOrder === first.stepOrder)!;
      await this.notifyStepActive(info, firstRow, now);
      for (const r of rows.filter((x) => x.status === 'SKIPPED')) {
        await this.audit.record({
          action: AuditAction.APPROVAL_SKIP,
          entityType: 'approval',
          entityId: r.id,
          after: { subjectType: subject, subjectId, stepOrder: r.stepOrder, skipReason: r.skipReason, approverId: r.approverId },
        });
      }
      return { plan, steps: rows.map(toApprovalView), info };
    });
  }

  /** Steps of a chain as the audit row of the subject records them (who, in which order, why). */
  chainAuditShape(plan: ChainPlan) {
    return plan.steps.map((s: PlannedStep) => ({
      stepOrder: s.stepOrder,
      approverId: s.approverId,
      approverType: s.approverType,
      status: s.status,
      skipReason: s.skipReason,
      fallback: s.fallback,
      ruleId: s.ruleId,
      ...(s.groupApproverIds.length ? { anyOf: s.groupApproverIds } : {}),
    }));
  }

  private async loadRules(subject: ApprovalSubject): Promise<RuleLite[]> {
    const rows = await this.db.approvalRule.findMany({
      where: { subject, active: true, archivedAt: null },
      include: { approvalRuleStepsByRule: { orderBy: { stepOrder: 'asc' } } },
    });
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      requestTypeId: r.requestTypeId,
      categoryId: r.categoryId,
      departmentId: r.departmentId,
      minAmount: r.minAmount === null ? null : Number(r.minAmount),
      maxAmount: r.maxAmount === null ? null : Number(r.maxAmount),
      isAdditive: r.isAdditive,
      priority: r.priority,
      steps: r.approvalRuleStepsByRule.map((s) => ({ stepOrder: s.stepOrder, approverType: s.approverType, roleId: s.roleId, userId: s.userId, positionKey: s.positionKey })),
    }));
  }

  /** The category and its ancestors, nearest first. */
  private async categoryChain(categoryId: string | null): Promise<string[]> {
    const out: string[] = [];
    let id = categoryId;
    for (let i = 0; id && i < 12; i++) {
      out.push(id);
      id = (await this.db.category.findUnique({ where: { id }, select: { parentId: true } }))?.parentId ?? null;
    }
    return out;
  }

  // ---------------------------------------------------------------------------------------------------- notify

  /** Active delegates of a user at `now` (one level only, FR-REQ-018). */
  async activeDelegateIds(delegatorId: string, now: Date): Promise<string[]> {
    const rows = await this.db.delegation.findMany({ where: { delegatorId, revokedAt: null, startsAt: { lte: now }, endsAt: { gt: now } }, select: { delegateId: true } });
    return [...new Set(rows.map((r) => r.delegateId))];
  }

  /** APPROVAL_NEEDED for the approver of a step that just became current, and for the active delegates (SRS 5.3). */
  async notifyStepActive(info: ApprovalSubjectInfo, row: { id: string; approverId: string }, now: Date): Promise<void> {
    const requester = await this.db.user.findUnique({ where: { id: info.requesterId }, select: { name: true } });
    const recipients = [row.approverId, ...(await this.activeDelegateIds(row.approverId, now))].filter((u) => u !== info.requesterId);
    await this.notifier.notify(
      recipients.map((userId) => ({
        userId,
        type: 'APPROVAL_NEEDED' as const,
        title: 'Approval needed',
        message: `${requester?.name ?? 'Someone'} needs your approval: ${info.summary} (${info.number ?? info.id})`,
        key: `${row.id}`,
        link: `/approvals/${row.id}`,
        entityType: 'approval',
        entityId: row.id,
      })),
    );
  }

  // ---------------------------------------------------------------------------------------------------- decide

  private actorFor(principal: Principal, onBehalfOfId: string | null): AuditActor {
    const base = this.ctx.actor ?? { type: 'USER' as const, id: principal.userId, name: principal.name, sessionId: principal.sessionId };
    return { ...base, onBehalfOfId };
  }

  private async rejectMinChars(): Promise<number> {
    const [a, b] = await Promise.all([this.settings.get<number>('approval.rejectMinChars'), this.settings.get<number>('audit.reasonMinLength')]);
    return Math.max(a, b);
  }

  /** Whether the caller may decide a step, and in which capacity (algorithm step 11). */
  private async entitlement(
    rows: ApprovalRow[],
    principal: Principal,
    now: Date,
  ): Promise<{ mode: 'APPROVER' | 'GROUP' | 'DELEGATE' | 'EXECUTIVE'; delegationId: string | null; onBehalfOfId: string | null } | null> {
    const me = principal.userId;
    if (rows.some((r) => r.approverId === me)) return { mode: 'APPROVER', delegationId: null, onBehalfOfId: null };
    for (const r of rows) {
      if (r.approverType !== 'ROLE' || !r.ruleId) continue;
      const g = await this.db.$queryRaw<{ n: number }[]>`
        SELECT 1 AS n FROM approval_rule_steps s JOIN user_roles ur ON ur.role_id = s.role_id
        WHERE s.rule_id = ${r.ruleId}::uuid AND s.approver_type = 'ROLE' AND ur.user_id = ${me}::uuid LIMIT 1`;
      if (g.length) return { mode: 'GROUP', delegationId: null, onBehalfOfId: r.approverId };
    }
    for (const r of rows) {
      const d = await this.db.delegation.findFirst({
        where: { delegatorId: r.approverId, delegateId: me, revokedAt: null, startsAt: { lte: now }, endsAt: { gt: now } },
        select: { id: true },
        orderBy: { startsAt: 'desc' },
      });
      if (d) return { mode: 'DELEGATE', delegationId: d.id, onBehalfOfId: r.approverId };
    }
    if (principal.permissions.has(DECIDE_ANY)) return { mode: 'EXECUTIVE', delegationId: null, onBehalfOfId: null };
    return null;
  }

  /**
   * Approve or reject the current step (algorithm steps 11 and 12). The decision is one optimistic UPDATE
   * `WHERE status IN (PENDING, ESCALATED) AND stepOrder = current step`; zero rows is 409 CONFLICT and the first
   * decision stands (FR-REQ-012, FR-REQ-013).
   */
  async decide(approvalId: string, decision: 'APPROVE' | 'REJECT', input: { comment?: string | null }, principal: Principal): Promise<DecideResult> {
    const comment = input.comment?.trim() ? input.comment.trim() : null;
    if (decision === 'REJECT') {
      const min = await this.rejectMinChars();
      if (!comment || comment.length < min || comment.length > 1000) {
        throw ApiError.validation([{ field: 'comment', message: `A reason is required. Use ${min} to 1,000 characters.` }]);
      }
    } else if (comment && comment.length > 1000) {
      throw ApiError.validation([{ field: 'comment', message: 'A comment must be 1,000 characters or less.' }]);
    }
    const denied = (e: ApiError, extra: Record<string, unknown> = {}) => e.withDenied({ action: 'approval.decide', entityType: 'approval', entityId: approvalId, input: { decision, ...extra } });

    return this.prisma.runInTx(async () => {
      const now = this.clock.now();
      const row = await this.db.approval.findUnique({ where: { id: approvalId }, include: APPROVAL_INCLUDE });
      if (!row) throw ApiError.notFound('Approval');
      const handler = this.registry.get(row.subjectType);
      await handler.lock?.(row.subjectId);
      const info = await handler.load(row.subjectId);
      if (!info) throw ApiError.notFound(row.subjectType);

      if (info.requesterId === principal.userId) {
        throw denied(new ApiError('SELF_APPROVAL', 'You cannot decide your own request', { subjectType: row.subjectType, subjectId: row.subjectId }));
      }
      // Serialise the live rows of this step so that two decisions on the original and the escalation row cannot both win.
      await this.db
        .$queryRaw`SELECT id FROM approvals WHERE subject_type = ${row.subjectType}::approval_subject AND subject_id = ${row.subjectId}::uuid AND step_order = ${row.stepOrder} ORDER BY id FOR UPDATE`;
      const stepRows = await this.db.approval.findMany({ where: { subjectType: row.subjectType, subjectId: row.subjectId, stepOrder: row.stepOrder }, include: APPROVAL_INCLUDE });
      const ent = await this.entitlement(stepRows, principal, now);
      if (!ent) throw denied(ApiError.forbidden('You are not the approver of this step', { approvalId }));
      const required = handler.approveCodeFor ? handler.approveCodeFor(row.approverType) : handler.approveCode;
      // A delegate acts in place of the delegator, who holds the code (FR-REQ-047), so only a direct approver needs it.
      if (ent.mode !== 'EXECUTIVE' && ent.mode !== 'DELEGATE' && required && !principal.permissions.has(required)) {
        throw denied(ApiError.forbidden('Missing permission', { required: [required] }));
      }
      if (row.subjectType === 'WRITE_OFF' && decision === 'APPROVE') {
        const min = await this.settings.get<number>('audit.reasonMinLength');
        if (!comment || comment.length < min) throw ApiError.validation([{ field: 'comment', message: `A reason is required. Use at least ${min} characters.` }]);
      }
      const executive = ent.mode === 'EXECUTIVE';
      // FR-NTF-019: once the step is decided, its "Approval needed" notices are resolved for every approver and delegate.
      await this.db.notification.updateMany({
        where: { type: 'APPROVAL_NEEDED', entityType: 'approval', entityId: { in: stepRows.map((r) => r.id) }, readAt: null },
        data: { readAt: now },
      });

      const status: ApprovalStatus = decision === 'APPROVE' ? 'APPROVED' : 'REJECTED';
      const updated = await this.db.$queryRaw<{ id: string }[]>`
        UPDATE approvals a
           SET status = ${status}::approval_status, decided_by_id = ${principal.userId}::uuid, decided_at = ${now},
               delegation_id = ${ent.delegationId}::uuid, comment = COALESCE(${comment}, a.comment),
               is_executive_decision = ${executive}, updated_at = ${now}
         WHERE a.id = ${approvalId}::uuid AND a.status IN ('PENDING', 'ESCALATED')
           AND a.step_order = (SELECT MIN(x.step_order) FROM approvals x
                                WHERE x.subject_type = a.subject_type AND x.subject_id = a.subject_id AND x.status IN ('PENDING', 'ESCALATED'))
        RETURNING a.id::text AS id`;
      if (updated.length === 0 || !info.pending) {
        const cur = await this.db.approval.findUnique({ where: { id: approvalId }, select: { status: true, stepOrder: true } });
        if (cur && (cur.status === 'PENDING' || cur.status === 'ESCALATED') && info.pending) {
          const live = await this.db.approval.findFirst({
            where: { subjectType: row.subjectType, subjectId: row.subjectId, status: { in: ['PENDING', 'ESCALATED'] } },
            orderBy: { stepOrder: 'asc' },
            select: { stepOrder: true },
          });
          if (live && live.stepOrder < cur.stepOrder) {
            throw denied(
              ApiError.conflict(`This step is not active yet (waiting for step ${live.stepOrder})`, {
                status: cur.status,
                stepOrder: cur.stepOrder,
                waitingForStep: live.stepOrder,
                subjectStatus: info.status,
              }),
            );
          }
        }
        throw denied(ApiError.conflict('This step was already decided or is no longer the current step', { status: cur?.status, stepOrder: cur?.stepOrder, subjectStatus: info.status }));
      }

      const ctx: DecisionContext = {
        approval: { approvalId, stepOrder: row.stepOrder, approverId: row.approverId, approverType: row.approverType },
        decidedById: principal.userId,
        onBehalfOfId: ent.onBehalfOfId,
        comment,
        executive,
        override: false,
        now,
      };

      // The other live row of the same step loses: SUPERSEDED, not shown as a decision (FR-REQ-020).
      const superseded = await this.db.$queryRaw<{ id: string }[]>`
        UPDATE approvals SET status = 'SKIPPED', skip_reason = 'SUPERSEDED', updated_at = ${now}
         WHERE subject_type = ${row.subjectType}::approval_subject AND subject_id = ${row.subjectId}::uuid AND step_order = ${row.stepOrder}
           AND id <> ${approvalId}::uuid AND status IN ('PENDING', 'ESCALATED')
        RETURNING id::text AS id`;

      let nextApprovalId: string | null = null;
      if (decision === 'APPROVE') {
        const next = await this.db.approval.findFirst({
          where: { subjectType: row.subjectType, subjectId: row.subjectId, status: 'PENDING', stepOrder: { gt: row.stepOrder } },
          orderBy: [{ stepOrder: 'asc' }, { attempt: 'asc' }],
          select: { stepOrder: true },
        });
        if (next) {
          await this.db.approval.updateMany({
            where: { subjectType: row.subjectType, subjectId: row.subjectId, stepOrder: next.stepOrder, status: 'PENDING', activatedAt: null },
            data: { activatedAt: now },
          });
          const nextRows = await this.db.approval.findMany({ where: { subjectType: row.subjectType, subjectId: row.subjectId, stepOrder: next.stepOrder, status: 'PENDING' } });
          await handler.onStepActivated?.(info, next.stepOrder);
          for (const n of nextRows) await this.notifyStepActive(info, n, now);
          nextApprovalId = nextRows[0]?.id ?? null;
        } else {
          await handler.onApproved(info, ctx);
        }
      } else {
        await this.db.approval.updateMany({
          where: { subjectType: row.subjectType, subjectId: row.subjectId, status: { in: ['PENDING', 'ESCALATED'] }, stepOrder: { gt: row.stepOrder } },
          data: { status: 'CANCELLED', skipReason: 'CHAIN_REJECTED' },
        });
        await handler.onRejected(info, ctx);
      }

      const after = await handler.load(row.subjectId);
      const decided = await this.db.approval.findUniqueOrThrow({ where: { id: approvalId }, include: APPROVAL_INCLUDE });
      const base = {
        subjectType: row.subjectType,
        subjectId: row.subjectId,
        stepOrder: row.stepOrder,
        assignedApproverId: row.approverId,
        delegationId: ent.delegationId,
        subjectStatus: after?.status ?? null,
      };
      const actor = this.actorFor(principal, ent.onBehalfOfId);
      for (const s of superseded) {
        await this.audit.record({
          action: AuditAction.APPROVAL_SUPERSEDE,
          entityType: 'approval',
          entityId: s.id,
          before: { status: 'live' },
          after: { status: 'SKIPPED', skipReason: 'SUPERSEDED', supersededBy: approvalId },
          actor,
        });
      }
      await this.audit.record({
        action: decision === 'APPROVE' ? (executive ? AuditAction.APPROVAL_APPROVE_EXECUTIVE : AuditAction.APPROVAL_APPROVE) : AuditAction.APPROVAL_REJECT,
        entityType: 'approval',
        entityId: approvalId,
        reason: comment,
        before: { status: row.status },
        after: { ...base, status, executive, decidedById: principal.userId },
        actor,
      });
      return {
        approval: approvalForCaller(decided, principal),
        subject: { type: row.subjectType, id: row.subjectId, status: after?.status ?? info.status },
        superseded: superseded.map((s) => s.id),
        nextApprovalId,
      };
    });
  }

  // ---------------------------------------------------------------------------------------------------- override

  /**
   * Executive override (algorithm step 14, FR-REQ-037 to FR-REQ-044), one transaction: the caller holds
   * `approvals.override` (route guard), is not the requester, gave a valid reason, and `{id}` is a live step of a subject that
   * is waiting. Every live step is skipped (or approved in the caller's own name when it is theirs), the override row is
   * inserted, the subject is approved through its handler, and the skipped approvers and the requester are notified.
   */
  async override(approvalId: string, reason: string, principal: Principal): Promise<OverrideResult> {
    const minReason = await this.settings.get<number>('audit.reasonMinLength');
    const text = (reason ?? '').trim();
    if (text.length < minReason || text.length > 1000) {
      throw ApiError.validation([{ field: 'reason', message: `A reason is required. Use ${minReason} to 1,000 characters.` }]);
    }
    const denied = (e: ApiError, extra: Record<string, unknown> = {}) => e.withDenied({ action: 'approval.override', entityType: 'approval', entityId: approvalId, input: extra });

    return this.prisma.runInTx(async () => {
      const now = this.clock.now();
      const row = await this.db.approval.findUnique({ where: { id: approvalId }, include: APPROVAL_INCLUDE });
      if (!row) throw ApiError.notFound('Approval');
      const handler = this.registry.get(row.subjectType);
      await handler.lock?.(row.subjectId);
      const info = await handler.load(row.subjectId);
      if (!info) throw ApiError.notFound(row.subjectType);
      if (info.requesterId === principal.userId) {
        throw denied(new ApiError('SELF_APPROVAL', 'You cannot override the approval of your own request', { subjectType: row.subjectType, subjectId: row.subjectId }));
      }
      if (!info.pending) {
        throw denied(
          new ApiError('INVALID_TRANSITION', `The ${row.subjectType.toLowerCase()} is ${info.status}, not waiting for approval`, { status: info.status, from: info.status, to: 'APPROVED' }),
        );
      }
      // Lock every step of the subject: a decision racing with the override either finishes first or sees the override.
      await this.db.$queryRaw`SELECT id FROM approvals WHERE subject_type = ${row.subjectType}::approval_subject AND subject_id = ${row.subjectId}::uuid ORDER BY id FOR UPDATE`;
      const all = await this.db.approval.findMany({
        where: { subjectType: row.subjectType, subjectId: row.subjectId },
        include: APPROVAL_INCLUDE,
        orderBy: [{ stepOrder: 'asc' }, { attempt: 'asc' }],
      });
      const liveRows = all.filter((r) => live.includes(r.status));
      const current = liveRows.length ? Math.min(...liveRows.map((r) => r.stepOrder)) : null;
      const target = all.find((r) => r.id === approvalId);
      if (!target || !live.includes(target.status) || current === null || target.stepOrder !== current) {
        throw denied(ApiError.conflict('This step is not the current step of the chain or was already decided', { status: target?.status, stepOrder: target?.stepOrder }));
      }
      const toSkip = liveRows.filter((r) => r.stepOrder >= current);
      const nextOrder = Math.max(...all.map((r) => r.stepOrder)) + 1;

      // (d) the override row first: the skipped rows point at it.
      const ovr = await this.db.approval.create({
        data: {
          subjectType: row.subjectType,
          subjectId: row.subjectId,
          stepOrder: nextOrder,
          attempt: 1,
          approverType: 'USER',
          approverId: principal.userId,
          status: 'APPROVED',
          decidedById: principal.userId,
          decidedAt: now,
          activatedAt: now,
          comment: text,
          isOverride: true,
          isExecutiveDecision: true,
          overriddenById: principal.userId,
          overrideReason: text,
          amountSnapshot: info.amount.toFixed(2),
        },
        select: { id: true },
      });
      // (b), (c) the skipped steps, or the caller's own step approved in their name.
      const skipped: ApprovalRow[] = [];
      const own: ApprovalRow[] = [];
      for (const r of toSkip) (r.approverId === principal.userId ? own : skipped).push(r);
      if (skipped.length === 0 && own.length === 0) throw denied(ApiError.conflict('There is no step left to skip'));
      if (skipped.length) {
        const res = await this.db.approval.updateMany({
          where: { id: { in: skipped.map((s) => s.id) }, status: { in: ['PENDING', 'ESCALATED'] } },
          data: { status: 'SKIPPED_BY_OVERRIDE', overriddenById: principal.userId, overrideApprovalId: ovr.id },
        });
        if (res.count !== skipped.length) throw denied(ApiError.conflict('A step changed while the override ran'));
      }
      if (own.length) {
        await this.db.approval.updateMany({ where: { id: { in: own.map((s) => s.id) } }, data: { status: 'APPROVED', decidedById: principal.userId, decidedAt: now, isExecutiveDecision: true } });
      }

      await handler.onApproved(info, {
        approval: { approvalId: ovr.id, stepOrder: nextOrder, approverId: principal.userId, approverType: 'USER' },
        decidedById: principal.userId,
        onBehalfOfId: null,
        comment: text,
        executive: true,
        override: true,
        now,
      });

      // (g) APPROVAL_OVERRIDDEN for every skipped approver, their active delegates, and the requester.
      const caller = await this.db.user.findUnique({ where: { id: principal.userId }, select: { name: true } });
      const recipients = new Set<string>([info.requesterId]);
      for (const s of skipped) {
        recipients.add(s.approverId);
        for (const d of await this.activeDelegateIds(s.approverId, now)) recipients.add(d);
      }
      recipients.delete(principal.userId);
      await this.notifier.notify(
        [...recipients].map((userId) => ({
          userId,
          type: 'APPROVAL_OVERRIDDEN' as const,
          title: 'Approved ahead by executive override',
          message: `${caller?.name ?? 'A Super Admin'} approved ${info.number ?? info.id} ahead by executive override and skipped your step. Reason: ${text}`,
          key: `${ovr.id}:${userId}`,
          link: info.link,
          entityType: 'approval',
          entityId: ovr.id,
        })),
      );

      const snapshot = (rs: ApprovalRow[]) => rs.map((r) => ({ id: r.id, stepOrder: r.stepOrder, status: r.status, approverId: r.approverId }));
      const after = await handler.load(row.subjectId);
      await this.audit.record({
        action: AuditAction.APPROVAL_OVERRIDE,
        entityType: 'approval',
        entityId: ovr.id,
        reason: text,
        before: { subjectStatus: info.status, steps: snapshot(toSkip) },
        after: {
          subjectType: row.subjectType,
          subjectId: row.subjectId,
          subjectStatus: after?.status ?? 'APPROVED',
          overrideApprovalId: ovr.id,
          steps: [
            ...skipped.map((s) => ({ id: s.id, stepOrder: s.stepOrder, status: 'SKIPPED_BY_OVERRIDE', approverId: s.approverId })),
            ...own.map((s) => ({ id: s.id, stepOrder: s.stepOrder, status: 'APPROVED', approverId: s.approverId })),
          ],
        },
      });
      return {
        subjectType: row.subjectType,
        subjectId: row.subjectId,
        status: 'APPROVED' as const,
        overrideApprovalId: ovr.id,
        skippedSteps: skipped.map((s) => ({ id: s.id, stepOrder: s.stepOrder, approverId: s.approverId, approverName: s.approver.name, status: 'SKIPPED_BY_OVERRIDE' as ApprovalStatus })),
        overriddenAt: iso(now),
      };
    });
  }

  // ---------------------------------------------------------------------------------------------------- escalate

  /**
   * Escalates one current PENDING step (algorithm step 13, FR-REQ-020): the step becomes ESCALATED and stays decidable,
   * and a linked row of the same step (attempt + 1) goes to the approver's manager, or to the fallback approver. Once only.
   */
  async escalate(approvalId: string, now: Date): Promise<EscalationResult> {
    return this.prisma.runInTx(async () => {
      const row = await this.db.approval.findUnique({ where: { id: approvalId }, include: APPROVAL_INCLUDE });
      if (!row || row.status !== 'PENDING' || row.escalatedAt) return { escalated: false, reason: 'NOT_CURRENT' as const };
      const handler = this.registry.get(row.subjectType);
      await handler.lock?.(row.subjectId);
      const info = await handler.load(row.subjectId);
      if (!info?.pending) return { escalated: false, reason: 'NOT_CURRENT' as const };
      await this.db
        .$queryRaw`SELECT id FROM approvals WHERE subject_type = ${row.subjectType}::approval_subject AND subject_id = ${row.subjectId}::uuid AND step_order = ${row.stepOrder} ORDER BY id FOR UPDATE`;
      const stepRows = await this.db.approval.findMany({
        where: { subjectType: row.subjectType, subjectId: row.subjectId, stepOrder: row.stepOrder },
        select: { id: true, attempt: true, status: true, approverId: true },
      });
      const lockedRow = stepRows.find((r) => r.id === row.id);
      if (!lockedRow || lockedRow.status !== 'PENDING') return { escalated: false, reason: 'NOT_CURRENT' as const };
      const minLive = await this.db.approval.findFirst({
        where: { subjectType: row.subjectType, subjectId: row.subjectId, status: { in: ['PENDING', 'ESCALATED'] } },
        orderBy: { stepOrder: 'asc' },
        select: { stepOrder: true },
      });
      if (!minLive || minLive.stepOrder !== row.stepOrder) return { escalated: false, reason: 'NOT_CURRENT' as const };

      const target = await this.escalationTarget(row, info);
      if (!target) return { escalated: false, reason: 'NO_TARGET' as const };

      await this.db.approval.update({ where: { id: row.id }, data: { status: 'ESCALATED', escalatedAt: now } });
      const replacement = await this.db.approval.create({
        data: {
          subjectType: row.subjectType,
          subjectId: row.subjectId,
          stepOrder: row.stepOrder,
          attempt: Math.max(...stepRows.map((r) => r.attempt)) + 1,
          ruleId: row.ruleId,
          approverType: target.viaManager ? 'LINE_MANAGER' : 'USER',
          approverId: target.id,
          status: 'PENDING',
          escalatedFromId: row.id,
          amountSnapshot: row.amountSnapshot,
          activatedAt: now,
          comment: `Escalated from ${row.approver.name}`,
        },
        select: { id: true },
      });
      const days = await this.settings.get<number>('approval.escalationDays');
      await this.notifier.notify(
        [target.id, info.requesterId].map((userId) => ({
          userId,
          type: 'ESCALATION' as const,
          title: 'Request escalated',
          message: `${info.number ?? info.id} was escalated to ${userId === target.id ? 'you' : target.name} after ${days} working days`,
          key: `${row.id}:${userId}`,
          link: `/approvals/${replacement.id}`,
          entityType: 'approval',
          entityId: replacement.id,
        })),
      );
      await this.notifier.notify({
        userId: target.id,
        type: 'APPROVAL_NEEDED',
        title: 'Approval needed',
        message: `${info.summary} (${info.number ?? info.id}) was escalated to you`,
        key: replacement.id,
        link: `/approvals/${replacement.id}`,
        entityType: 'approval',
        entityId: replacement.id,
      });
      await this.audit.record({
        action: AuditAction.APPROVAL_ESCALATE,
        entityType: 'approval',
        entityId: row.id,
        before: { status: 'PENDING' },
        after: {
          status: 'ESCALATED',
          subjectType: row.subjectType,
          subjectId: row.subjectId,
          stepOrder: row.stepOrder,
          replacementId: replacement.id,
          escalatedToId: target.id,
          viaManager: target.viaManager,
        },
      });
      return { escalated: true, replacementId: replacement.id, targetId: target.id };
    });
  }

  /** The approver's line manager, else the fallback approver; never the requester or the approver themselves. */
  private async escalationTarget(row: ApprovalRow, info: ApprovalSubjectInfo): Promise<{ id: string; name: string; viaManager: boolean } | null> {
    const ok = (id: string | null | undefined) => !!id && id !== info.requesterId && id !== row.approverId;
    const mgr = await this.db.user.findUnique({ where: { id: row.approverId }, select: { manager: { select: { id: true, name: true, status: true } } } });
    if (mgr?.manager && mgr.manager.status !== 'INACTIVE' && ok(mgr.manager.id)) return { id: mgr.manager.id, name: mgr.manager.name, viaManager: true };
    const fbId = await this.settings.get<string | null>('approver.fallback');
    if (ok(fbId) && (await this.ports.canDecide(fbId!, row.subjectType))) {
      const fb = await this.db.user.findUnique({ where: { id: fbId! }, select: { id: true, name: true } });
      if (fb) return { id: fb.id, name: fb.name, viaManager: false };
    }
    return null;
  }

  // ---------------------------------------------------------------------------------------------------- housekeeping

  /** The subject was cancelled: its open steps become CANCELLED (state machine 4.5.3). */
  async cancelOpen(subject: ApprovalSubject, subjectId: string): Promise<number> {
    const res = await this.db.approval.updateMany({
      where: { subjectType: subject, subjectId, status: { in: ['PENDING', 'ESCALATED'] } },
      data: { status: 'CANCELLED', skipReason: 'SUBJECT_CANCELLED' },
    });
    return res.count;
  }

  /** Moves one open step to another approver because the approver left (FR-ASG-046, `approval.reassign`). */
  async reassign(approvalId: string, toUserId: string): Promise<void> {
    await this.prisma.runInTx(async () => {
      const row = await this.db.approval.findUnique({ where: { id: approvalId }, select: { id: true, approverId: true, status: true, subjectType: true, subjectId: true, stepOrder: true } });
      if (!row || !live.includes(row.status)) throw ApiError.conflict('The step is no longer open');
      await this.db.approval.update({ where: { id: approvalId }, data: { approverId: toUserId } });
      await this.audit.record({
        action: AuditAction.APPROVAL_REASSIGN,
        entityType: 'approval',
        entityId: approvalId,
        before: { approverId: row.approverId },
        after: { approverId: toUserId, subjectType: row.subjectType, subjectId: row.subjectId, stepOrder: row.stepOrder },
      });
    });
  }
}
