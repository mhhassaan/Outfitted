import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { AuditAction } from '../audit/audit-actions';
import { AuditService } from '../audit/audit.service';
import { ApiError } from '../common/api-error';
import { ClockService } from '../common/clock.service';
import { Page, toPage } from '../common/pagination';
import type { Principal } from '../common/permissions';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { ApprovalNotifier } from './approval-notifier';
import { ApprovalSubjectRegistry } from './approval-subject';
import { bool, parseListQuery } from './list-query';
import { endOfNextWorkingDay, localYmd } from './working-days';

export const DELEGATIONS_MANAGE = 'delegations.manage';

const INCLUDE = {
  delegator: { select: { id: true, name: true } },
  delegate: { select: { id: true, name: true } },
} satisfies Prisma.DelegationInclude;
type Row = Prisma.DelegationGetPayload<{ include: typeof INCLUDE }>;

export function toDelegationView(d: Row, now: Date) {
  const active = !d.revokedAt && d.startsAt <= now && d.endsAt > now;
  return {
    id: d.id,
    delegator: d.delegator,
    delegate: d.delegate,
    startsAt: d.startsAt.toISOString(),
    endsAt: d.endsAt.toISOString(),
    reason: d.reason,
    revokedAt: d.revokedAt?.toISOString() ?? null,
    active,
    createdAt: d.createdAt.toISOString(),
  };
}
export type DelegationView = ReturnType<typeof toDelegationView>;

/** Delegation windows (SRS FR-REQ-016, FR-REQ-017, BR-010): who may decide for whom, and when. */
@Injectable()
export class DelegationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly clock: ClockService,
    private readonly settings: SettingsService,
    private readonly notifier: ApprovalNotifier,
    private readonly registry: ApprovalSubjectRegistry,
  ) {}

  private get db() {
    return this.prisma.client;
  }

  /** GET /delegations: `delegations.manage` sees every window, everyone else the ones they gave or received. */
  async list(raw: Record<string, unknown>, principal: Principal): Promise<Page<DelegationView>> {
    const q = parseListQuery(raw, ['mine', 'active']);
    const now = this.clock.now();
    const manage = principal.permissions.has(DELEGATIONS_MANAGE);
    const mine = bool('mine', q.filter.mine) ?? !manage;
    const active = bool('active', q.filter.active);
    const and: Prisma.DelegationWhereInput[] = [];
    if (mine || !manage) and.push({ OR: [{ delegatorId: principal.userId }, { delegateId: principal.userId }] });
    if (active === true) and.push({ revokedAt: null, startsAt: { lte: now }, endsAt: { gt: now } });
    if (active === false) and.push({ OR: [{ revokedAt: { not: null } }, { endsAt: { lte: now } }, { startsAt: { gt: now } }] });
    const where: Prisma.DelegationWhereInput = and.length ? { AND: and } : {};
    const [rows, total] = await Promise.all([
      this.db.delegation.findMany({ where, include: INCLUDE, orderBy: [{ startsAt: 'desc' }, { id: 'asc' }], skip: q.page.skip, take: q.page.take }),
      this.db.delegation.count({ where }),
    ]);
    return toPage(
      rows.map((r) => toDelegationView(r, now)),
      total,
      q.page,
    );
  }

  /**
   * POST /delegations (FR-REQ-016): delegate not the delegator, end after start, start not before today, at most
   * `delegation.maxDays`, and one window at a time per delegator (409 CONFLICT when windows overlap).
   */
  async create(body: { delegatorId?: string; delegateId: string; startsAt: string; endsAt: string; reason?: string }, principal: Principal): Promise<DelegationView> {
    const now = this.clock.now();
    const delegatorId = body.delegatorId ?? principal.userId;
    if (delegatorId !== principal.userId && !principal.permissions.has(DELEGATIONS_MANAGE)) {
      throw ApiError.forbidden('Only a holder of delegations.manage can delegate for another approver', { required: [DELEGATIONS_MANAGE] });
    }
    const starts = new Date(body.startsAt);
    const ends = new Date(body.endsAt);
    return this.write(delegatorId, body.delegateId, starts, ends, body.reason ?? null, now, true);
  }

  /** The delegation behind `POST /approvals/{id}/delegate`: from now until `endsAt`, no past-start check. */
  async createFromApproval(delegatorId: string, delegateId: string, endsAt: Date | null): Promise<DelegationView> {
    const now = this.clock.now();
    const cal = await this.calendar();
    const ends = endsAt ?? endOfNextWorkingDay(now, cal);
    return this.write(delegatorId, delegateId, now, ends, 'Delegated from an approval step', now, false);
  }

  /**
   * POST /approvals/{id}/delegate: the approver of a live step hands it to a delegate from now until `endsAt`
   * (default the end of the next working day). The window then applies to every step assigned to that approver.
   */
  async delegateStep(approvalId: string, body: { delegateId: string; endsAt?: string }, principal: Principal): Promise<DelegationView> {
    const row = await this.db.approval.findUnique({ where: { id: approvalId }, select: { approverId: true, status: true, subjectType: true, subjectId: true } });
    if (!row || row.approverId !== principal.userId) throw ApiError.notFound('Approval');
    if (row.status !== 'PENDING' && row.status !== 'ESCALATED') throw ApiError.conflict('The step is no longer open', { status: row.status });
    const info = await this.registry.find(row.subjectType)?.load(row.subjectId);
    if (info && info.requesterId === body.delegateId) {
      throw ApiError.validation([{ field: 'delegateId', message: 'the requester cannot be the delegate of their own request' }]);
    }
    const ends = body.endsAt ? new Date(body.endsAt) : null;
    if (ends && Number.isNaN(ends.getTime())) throw ApiError.validation([{ field: 'endsAt', message: 'not a valid date' }]);
    return this.createFromApproval(principal.userId, body.delegateId, ends);
  }

  private async calendar() {
    const [weekend, holidays] = await Promise.all([this.settings.get<string[]>('calendar.weekend'), this.settings.get<string[]>('calendar.holidays')]);
    return { weekend, holidays };
  }

  private async write(delegatorId: string, delegateId: string, starts: Date, ends: Date, reason: string | null, now: Date, checkStart: boolean): Promise<DelegationView> {
    const errors: { field: string; message: string }[] = [];
    if (Number.isNaN(starts.getTime())) errors.push({ field: 'startsAt', message: 'not a valid date' });
    if (Number.isNaN(ends.getTime())) errors.push({ field: 'endsAt', message: 'not a valid date' });
    if (errors.length) throw ApiError.validation(errors);
    if (delegateId === delegatorId) errors.push({ field: 'delegateId', message: 'the delegate cannot be the delegator' });
    if (ends <= starts) errors.push({ field: 'endsAt', message: 'end must be after start' });
    if (checkStart && localYmd(starts) < localYmd(now)) errors.push({ field: 'startsAt', message: 'start cannot be before today' });
    const maxDays = await this.settings.get<number>('delegation.maxDays');
    if ((ends.getTime() - starts.getTime()) / 86_400_000 > maxDays) errors.push({ field: 'endsAt', message: `a delegation lasts at most ${maxDays} days` });
    if (errors.length) throw ApiError.validation(errors);

    return this.prisma.runInTx(async () => {
      const [delegator, delegate] = await Promise.all([
        this.db.user.findUnique({ where: { id: delegatorId }, select: { id: true, name: true, status: true } }),
        this.db.user.findUnique({ where: { id: delegateId }, select: { id: true, name: true, status: true } }),
      ]);
      if (!delegator) throw ApiError.validation([{ field: 'delegatorId', message: 'user not found' }]);
      if (!delegate || delegate.status === 'INACTIVE') throw ApiError.validation([{ field: 'delegateId', message: 'the delegate must be an active user' }]);
      // One window at a time per delegator: a new window may not overlap one that is not revoked or over.
      const clash = await this.db.delegation.findFirst({ where: { delegatorId, revokedAt: null, endsAt: { gt: starts }, startsAt: { lt: ends } }, select: { id: true, startsAt: true, endsAt: true } });
      if (clash) {
        throw ApiError.conflict('The delegator already has a delegation in that period', { delegationId: clash.id, startsAt: clash.startsAt.toISOString(), endsAt: clash.endsAt.toISOString() });
      }
      const created = await this.db.delegation.create({ data: { delegatorId, delegateId, startsAt: starts, endsAt: ends, reason: reason?.slice(0, 200) ?? null }, include: INCLUDE });
      if (starts <= now) await this.notifyStarted(created);
      await this.audit.record({
        action: AuditAction.DELEGATION_CREATE,
        entityType: 'delegation',
        entityId: created.id,
        reason: reason && reason.trim().length >= 10 ? reason : `Approvals delegated to ${delegate.name}`,
        after: { delegatorId, delegateId, startsAt: starts.toISOString(), endsAt: ends.toISOString(), reason },
      });
      return toDelegationView(created, now);
    });
  }

  /** SRS 5.4: send start notices for active windows. Approval authorization checks dates directly. */
  async notifyActiveWindows() {
    const now = this.clock.now();
    const windows = await this.db.delegation.findMany({ where: { revokedAt: null, startsAt: { lte: now }, endsAt: { gt: now } }, include: INCLUDE });
    let created = 0;
    let skipped = 0;
    for (const row of windows) {
      const count = await this.notifyStarted(row);
      created += count;
      if (!count) skipped += 1;
    }
    return { processed: windows.length, created, skipped };
  }

  private notifyStarted(row: Row): Promise<number> {
    const endsOn = localYmd(row.endsAt);
    return this.notifier.notify(
      [row.delegateId, row.delegatorId].map((userId) => ({
        userId,
        type: 'DELEGATION_STARTED',
        title: 'Approvals delegated',
        message: `${row.delegator.name} delegated approvals to ${row.delegate.name} until ${endsOn}`,
        key: row.id,
        link: '/approvals',
        entityType: 'delegation',
        entityId: row.id,
      })),
    );
  }

  /** DELETE /delegations/{id}: sets `revokedAt` (early end, BR-010). The delegator or a `delegations.manage` holder. Repeating it is safe. */
  async end(id: string, principal: Principal, reason?: string): Promise<void> {
    const now = this.clock.now();
    await this.prisma.runInTx(async () => {
      const d = await this.db.delegation.findUnique({ where: { id }, include: INCLUDE });
      const manage = principal.permissions.has(DELEGATIONS_MANAGE);
      // A window that the caller is not part of does not exist for them.
      if (!d || (!manage && d.delegatorId !== principal.userId)) throw ApiError.notFound('Delegation');
      if (d.revokedAt) return;
      await this.db.delegation.update({ where: { id }, data: { revokedAt: now } });
      await this.audit.record({
        action: AuditAction.DELEGATION_END,
        entityType: 'delegation',
        entityId: id,
        reason: reason && reason.trim().length >= 10 ? reason : `Delegation to ${d.delegate.name} ended early`,
        before: { endsAt: d.endsAt.toISOString(), revokedAt: null },
        after: { revokedAt: now.toISOString(), delegatorId: d.delegatorId, delegateId: d.delegateId },
      });
    });
  }
}
