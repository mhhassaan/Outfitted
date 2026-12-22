import { Injectable } from '@nestjs/common';
import { mapLimit } from '../common/map-limit';
import type { ApprovalStatus, ApprovalSubject } from '@prisma/client';
import { Prisma } from '@prisma/client';
import { ApiError } from '../common/api-error';
import { ClockService } from '../common/clock.service';
import { Page, toPage } from '../common/pagination';
import type { Principal } from '../common/permissions';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { DECIDE_ANY } from './approval-engine.service';
import { ApprovalSubjectRegistry } from './approval-subject';
import { approvalForCaller, hideApprovalCost, APPROVAL_INCLUDE, ApprovalRow, toApprovalView } from './approval-view';
import { bool, oneOf, parseListQuery } from './list-query';
import { workingDaysBetween } from './working-days';

/** Rows decorated at the same time. Each needs 2 reads, so a serial loop is slow on a far database. */
const ROW_CONCURRENCY = 6;

export const APPROVE_PERM = 'requests.approve';
const SUBJECTS: readonly ApprovalSubject[] = ['REQUEST', 'PURCHASE', 'DISPOSAL', 'STOCK_ADJUSTMENT', 'WRITE_OFF', 'LICENSE_RENEWAL', 'PO_SHORT_CLOSE'];

export type AgeGroup = 'TODAY' | 'ONE_TO_TWO_DAYS' | 'THREE_TO_FOUR_DAYS' | 'OVER_FOUR_DAYS';

export function ageGroupOf(waitingDays: number): AgeGroup {
  return waitingDays < 1 ? 'TODAY' : waitingDays <= 2 ? 'ONE_TO_TWO_DAYS' : waitingDays <= 4 ? 'THREE_TO_FOUR_DAYS' : 'OVER_FOUR_DAYS';
}

/** Reads of the approval engine: the inbox, one step with its subject, and the approver read clause (FR-REQ-046). */
@Injectable()
export class ApprovalQueries {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: ClockService,
    private readonly settings: SettingsService,
    private readonly registry: ApprovalSubjectRegistry,
  ) {}

  private get db() {
    return this.prisma.client;
  }

  /**
   * FR-REQ-046: ids of the subjects of one type that the user may read as an approver: every subject with a step
   * assigned to them (current or past, also skipped or cancelled), or decided by them, or assigned to someone who
   * has an active delegation to them. `scopeFor` callers add this to their OWN or TEAM clause, so an approver never
   * gets 404 for the item they must decide.
   */
  async visibleSubjectIds(subject: ApprovalSubject, userId: string, now = this.clock.now()): Promise<string[]> {
    const rows = await this.db.$queryRaw<{ id: string }[]>`
      SELECT DISTINCT a.subject_id::text AS id FROM approvals a
      WHERE a.subject_type = ${subject}::approval_subject
        AND (a.approver_id = ${userId}::uuid OR a.decided_by_id = ${userId}::uuid
             OR a.approver_id IN (SELECT d.delegator_id FROM delegations d WHERE d.delegate_id = ${userId}::uuid AND d.revoked_at IS NULL AND d.starts_at <= ${now} AND d.ends_at > ${now}))`;
    return rows.map((r) => r.id);
  }

  /** True when the user may read the one subject as an approver or delegate (the same rule, for one id). */
  async isApproverOf(subject: ApprovalSubject, subjectId: string, userId: string, now = this.clock.now()): Promise<boolean> {
    const rows = await this.db.$queryRaw<{ n: number }[]>`
      SELECT 1 AS n FROM approvals a
      WHERE a.subject_type = ${subject}::approval_subject AND a.subject_id = ${subjectId}::uuid
        AND (a.approver_id = ${userId}::uuid OR a.decided_by_id = ${userId}::uuid
             OR a.approver_id IN (SELECT d.delegator_id FROM delegations d WHERE d.delegate_id = ${userId}::uuid AND d.revoked_at IS NULL AND d.starts_at <= ${now} AND d.ends_at > ${now}))
      LIMIT 1`;
    return rows.length > 0;
  }

  /** The Approvals menu and inbox are for requests.approve holders and for anyone with an open step or active delegation (FR-REQ-047). */
  async hasInboxAccess(principal: Principal, now = this.clock.now()): Promise<boolean> {
    if (principal.permissions.has(APPROVE_PERM) || principal.permissions.has(DECIDE_ANY)) return true;
    const rows = await this.db.$queryRaw<{ n: number }[]>`
      SELECT 1 AS n WHERE EXISTS (SELECT 1 FROM approvals a WHERE a.approver_id = ${principal.userId}::uuid AND a.status IN ('PENDING', 'ESCALATED'))
         OR EXISTS (SELECT 1 FROM delegations d WHERE d.delegate_id = ${principal.userId}::uuid AND d.revoked_at IS NULL AND d.starts_at <= ${now} AND d.ends_at > ${now})`;
    return rows.length > 0;
  }

  /** GET /approvals: the caller's inbox (their own steps, delegated steps, role group steps), or every pending step with `all=true`. */
  async inbox(raw: Record<string, unknown>, principal: Principal): Promise<Page<ReturnType<typeof toApprovalView> & Record<string, unknown>>> {
    const q = parseListQuery(raw, ['status', 'subject', 'mine', 'delegatedToMe', 'all', 'decided']);
    const now = this.clock.now();
    const status = oneOf('status', q.filter.status, ['PENDING', 'ESCALATED'] as const);
    const subject = oneOf('subject', q.filter.subject, SUBJECTS);
    const all = bool('all', q.filter.all) ?? false;
    const mine = bool('mine', q.filter.mine);
    const delegated = bool('delegatedToMe', q.filter.delegatedToMe);
    if (all && !principal.permissions.has(DECIDE_ANY)) {
      throw ApiError.forbidden('Missing permission', { required: [DECIDE_ANY] });
    }
    if (!(await this.hasInboxAccess(principal, now))) throw ApiError.forbidden('Missing permission', { required: [APPROVE_PERM] });

    const me = principal.userId;
    if (bool('decided', q.filter.decided)) {
      // History: the steps this user decided, newest first (their own decisions, as approver, delegate or Super Admin).
      const where = { decidedById: me, status: { in: ['APPROVED', 'REJECTED', 'SKIPPED_BY_OVERRIDE'] as ApprovalStatus[] }, ...(subject ? { subjectType: { in: subject } } : {}) };
      const [rows, total] = await Promise.all([
        this.db.approval.findMany({ where, include: APPROVAL_INCLUDE, orderBy: [{ decidedAt: 'desc' }, { id: 'asc' }], skip: q.page.skip, take: q.page.take }),
        this.db.approval.count({ where }),
      ]);
      const cal = await this.calendar();
      const done = await mapLimit(rows, ROW_CONCURRENCY, (r) => this.decorate(r, principal, now, cal));
      return toPage(done, total, q.page);
    }
    const own = Prisma.sql`a.approver_id = ${me}::uuid`;
    const viaDelegation = Prisma.sql`a.approver_id IN (SELECT d.delegator_id FROM delegations d WHERE d.delegate_id = ${me}::uuid AND d.revoked_at IS NULL AND d.starts_at <= ${now} AND d.ends_at > ${now})`;
    const viaRole = Prisma.sql`(a.approver_type = 'ROLE' AND a.rule_id IN (SELECT s.rule_id FROM approval_rule_steps s JOIN user_roles ur ON ur.role_id = s.role_id WHERE s.approver_type = 'ROLE' AND ur.user_id = ${me}::uuid))`;
    let ownership: Prisma.Sql;
    if (all) ownership = Prisma.sql`TRUE`;
    else if (mine === true && !delegated) ownership = own;
    else if (delegated === true && !mine) ownership = viaDelegation;
    else ownership = Prisma.sql`(${own} OR ${viaDelegation} OR ${viaRole})`;
    const filters: Prisma.Sql[] = [];
    if (status) filters.push(Prisma.sql`a.status = ANY(${status}::approval_status[])`);
    if (subject) filters.push(Prisma.sql`a.subject_type = ANY(${subject}::approval_subject[])`);
    const where = Prisma.join([ownership, ...filters], ' AND ');
    const base = Prisma.sql`
      FROM approvals a
      WHERE a.status IN ('PENDING', 'ESCALATED') AND a.activated_at IS NOT NULL
        AND a.step_order = (SELECT MIN(x.step_order) FROM approvals x WHERE x.subject_type = a.subject_type AND x.subject_id = a.subject_id AND x.status IN ('PENDING', 'ESCALATED'))
        AND ${where}`;
    const [{ n }] = await this.db.$queryRaw<{ n: bigint }[]>`SELECT COUNT(*)::bigint AS n ${base}`;
    const ids = await this.db.$queryRaw<{ id: string }[]>`SELECT a.id::text AS id ${base} ORDER BY a.activated_at ASC, a.id ASC LIMIT ${q.page.take} OFFSET ${q.page.skip}`;
    const rows = await this.db.approval.findMany({ where: { id: { in: ids.map((r) => r.id) } }, include: APPROVAL_INCLUDE });
    const byId = new Map(rows.map((r) => [r.id, r]));
    const cal = await this.calendar();
    const ordered = ids.map(({ id }) => byId.get(id)).filter((r): r is ApprovalRow => !!r);
    const items = await mapLimit(ordered, ROW_CONCURRENCY, (r) => this.decorate(r, principal, now, cal));
    return toPage(items, Number(n), q.page);
  }

  private async calendar() {
    const [weekend, holidays] = await Promise.all([this.settings.get<string[]>('calendar.weekend'), this.settings.get<string[]>('calendar.holidays')]);
    return { weekend, holidays };
  }

  private async decorate(r: ApprovalRow, principal: Principal, now: Date, cal: { weekend: string[]; holidays: string[] }) {
    const handler = this.registry.find(r.subjectType);
    const info = handler ? await handler.load(r.subjectId) : null;
    const requester = info ? await this.db.user.findUnique({ where: { id: info.requesterId }, select: { id: true, name: true } }) : null;
    const waitingDays = r.activatedAt ? workingDaysBetween(r.activatedAt, now, cal) : 0;
    return {
      ...approvalForCaller(r, principal),
      subject: info
        ? {
            type: r.subjectType,
            id: info.id,
            number: info.number,
            status: info.status,
            summary: info.summary,
            link: info.link,
            amount: hideApprovalCost(r.subjectType, principal) ? null : info.amount.toFixed(2),
            requester,
          }
        : { type: r.subjectType, id: r.subjectId },
      waitingDays,
      ageGroup: ageGroupOf(waitingDays),
      /** The caller raised this subject: they see it but cannot decide it (SELF_APPROVAL). */
      isOwnRequest: info?.requesterId === principal.userId,
    };
  }

  async chain(subject: string, id: string, principal: Principal) {
    if (subject !== 'PURCHASE' && subject !== 'PO_SHORT_CLOSE' && subject !== 'DISPOSAL' && subject !== 'WRITE_OFF') throw ApiError.notFound('Approval');
    const handler = this.registry.get(subject);
    const info = await handler.load(id);
    if (!info) throw ApiError.notFound('Approval');
    const principalId = principal.userId;
    const read = subject === 'PURCHASE' || subject === 'PO_SHORT_CLOSE' ? 'purchases.read' : 'disposals.read';
    const executive = principal.permissions.has(DECIDE_ANY);
    if (!executive && principal.scopes?.get(read) !== 'ALL' && info.requesterId !== principalId && !(await this.isApproverOf(subject, id, principalId))) throw ApiError.notFound('Approval');
    const rows = await this.db.approval.findMany({ where: { subjectType: subject, subjectId: id }, include: APPROVAL_INCLUDE, orderBy: [{ stepOrder: 'asc' }, { attempt: 'asc' }] });
    const live = rows.filter((r) => r.activatedAt && (r.status === 'PENDING' || r.status === 'ESCALATED'));
    const current = live[0];
    let decisionId: string | null = null;
    if (current && principalId !== info.requesterId && info.pending) {
      const now = this.clock.now();
      const delegated = await this.db.delegation.findMany({ where: { delegateId: principalId, revokedAt: null, startsAt: { lte: now }, endsAt: { gt: now } }, select: { delegatorId: true } });
      for (const row of live.filter((r) => r.stepOrder === current.stepOrder)) {
        const perm = handler.approveCodeFor ? handler.approveCodeFor(row.approverType) : handler.approveCode;
        if (
          executive ||
          (principal.permissions.has(APPROVE_PERM) &&
            (!perm || principal.permissions.has(perm)) &&
            (row.approverId === principalId || delegated.some((d) => d.delegatorId === row.approverId) || (await this.holdsGroupRole(row.ruleId, row.approverType, principalId))))
        ) {
          decisionId = row.id;
          break;
        }
      }
    }
    return { steps: rows.map((row) => approvalForCaller(row, principal)), decisionId };
  }

  private loadRow(id: string) {
    return this.db.approval.findUnique({ where: { id }, include: APPROVAL_INCLUDE });
  }

  /** GET /approvals/{id}: the step with its subject summary and every step of the chain. 404 when the caller has no part in it. */
  async detail(id: string, principal: Principal) {
    const now = this.clock.now();
    const r = await this.loadRow(id);
    if (!r) throw ApiError.notFound('Approval');
    const handler = this.registry.find(r.subjectType);
    const info = handler ? await handler.load(r.subjectId) : null;
    const allowed =
      principal.permissions.has(DECIDE_ANY) ||
      info?.requesterId === principal.userId ||
      (await this.isApproverOf(r.subjectType, r.subjectId, principal.userId, now)) ||
      (await this.holdsGroupRole(r.ruleId, r.approverType, principal.userId));
    if (!allowed) throw ApiError.notFound('Approval');
    const steps = await this.db.approval.findMany({ where: { subjectType: r.subjectType, subjectId: r.subjectId }, include: APPROVAL_INCLUDE, orderBy: [{ stepOrder: 'asc' }, { attempt: 'asc' }] });
    return { ...(await this.decorate(r, principal, now, await this.calendar())), steps: steps.map((row) => approvalForCaller(row, principal)) };
  }

  private async holdsGroupRole(ruleId: string | null, type: string, userId: string): Promise<boolean> {
    if (type !== 'ROLE' || !ruleId) return false;
    const rows = await this.db.$queryRaw<{ n: number }[]>`
      SELECT 1 AS n FROM approval_rule_steps s JOIN user_roles ur ON ur.role_id = s.role_id
      WHERE s.rule_id = ${ruleId}::uuid AND s.approver_type = 'ROLE' AND ur.user_id = ${userId}::uuid LIMIT 1`;
    return rows.length > 0;
  }
}
