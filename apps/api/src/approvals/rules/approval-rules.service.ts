import { Injectable, OnModuleInit } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { ApprovalSubject } from '@prisma/client';
import { AuditAction } from '../../audit/audit-actions';
import { AuditService } from '../../audit/audit.service';
import { ApiError } from '../../common/api-error';
import { ClockService } from '../../common/clock.service';
import { Page, parsePagination, toPage } from '../../common/pagination';
import type { Principal } from '../../common/permissions';
import { PrismaService } from '../../prisma/prisma.service';
import { AdminChangeApplier, AdminChangeApplierRegistry, AdminChangeToApply } from '../../rbac/admin-change-appliers';
import { PendingAdminChangeService } from '../../users/pending-admin-change.service';
import { ChainPlan, RuleFacts, RuleLite, planChain } from '../approval-chain';
import { ChainPortFactory } from '../chain-port';
import type { ArchiveApprovalRuleBody, CreateApprovalRuleBody, ListApprovalRulesQuery, SimulateApprovalRuleBody, UpdateApprovalRuleBody } from './approval-rules.dto';
import { RuleInput, RuleStepInput, describeConditions, ruleProblems } from './approval-rule-shape';

const RULE_INCLUDE = {
  requestType: { select: { id: true, name: true } },
  category: { select: { id: true, name: true } },
  department: { select: { id: true, name: true } },
  approvalRuleStepsByRule: { orderBy: { stepOrder: 'asc' as const }, include: { role: { select: { id: true, name: true, code: true } }, user: { select: { id: true, name: true } } } },
} satisfies Prisma.ApprovalRuleInclude;
type RuleRow = Prisma.ApprovalRuleGetPayload<{ include: typeof RULE_INCLUDE }>;

export type RuleOperation = 'create' | 'update' | 'archive';

/** What a pending APPROVAL_RULE change stores in `payload`. */
export interface RulePayload {
  operation: RuleOperation;
  ruleId: string | null;
  rule: RuleInput;
  /** The rule before the change (update and archive), for the confirmer to compare. */
  before: RuleInput | null;
}

/** The PendingAdminChange of SRS 5.2.2, plus the rule it creates or changes. */
export interface ProposeResult {
  id: string;
  changeType: 'APPROVAL_RULE';
  /** PENDING until a second administrator confirms; CONFIRMED when the two-person rule was skipped and the rule is saved. */
  status: 'PENDING' | 'CONFIRMED';
  expiresAt: string;
  twoPersonSkipped: boolean;
  ruleId: string | null;
}

const POSITION_LABEL = { FINANCE_HEAD: 'Finance head', CTO: 'CTO', CEO: 'CEO' } as const;
const money = (d: Prisma.Decimal | null) => (d === null ? null : d.toFixed(2));

/**
 * Approval rules builder (SRS 3.7 FR-REQ-009, FR-CFG rules, SCR-66): list, read, propose create / update / archive and
 * simulate. A rule change is a two-person admin change (FR-AUD-026): the proposal is stored as a PENDING APPROVAL_RULE
 * change and a second administrator confirms it on SCR-82; this service then applies it inside the confirm transaction
 * and writes the `approvalrule.*` audit rows. Rules apply to requests submitted afterwards: a saved chain is never
 * recalculated (FR-REQ-011).
 */
@Injectable()
export class ApprovalRulesService implements OnModuleInit, AdminChangeApplier {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly clock: ClockService,
    private readonly changes: PendingAdminChangeService,
    private readonly appliers: AdminChangeApplierRegistry,
    private readonly ports: ChainPortFactory,
  ) {}

  onModuleInit(): void {
    this.appliers.register('APPROVAL_RULE', this);
  }

  private get db() {
    return this.prisma.client;
  }

  // ---------------------------------------------------------------------------------------------------- read

  async list(q: ListApprovalRulesQuery): Promise<Page<ReturnType<ApprovalRulesService['view']>>> {
    const paging = parsePagination(q);
    const where: Prisma.ApprovalRuleWhereInput = {
      ...(q.subject ? { subject: q.subject } : {}),
      ...(q.active ? { active: q.active === 'true' } : {}),
      ...(q.archived === 'true' ? {} : { archivedAt: null }),
      ...(q.q?.trim() ? { name: { contains: q.q.trim(), mode: 'insensitive' as const } } : {}),
    };
    const [total, rows] = await Promise.all([
      this.db.approvalRule.count({ where }),
      this.db.approvalRule.findMany({
        where,
        include: RULE_INCLUDE,
        orderBy: [{ subject: 'asc' }, { isAdditive: 'asc' }, { priority: 'desc' }, { name: 'asc' }, { id: 'asc' }],
        skip: paging.skip,
        take: paging.take,
      }),
    ]);
    const pending = await this.pendingByRule(rows.map((r) => r.id));
    return toPage(
      rows.map((r) => this.view(r, pending.get(r.id) ?? null)),
      total,
      paging,
    );
  }

  async get(id: string) {
    const row = await this.db.approvalRule.findUnique({ where: { id }, include: RULE_INCLUDE });
    if (!row) throw ApiError.notFound('Approval rule');
    return this.view(row, (await this.pendingByRule([id])).get(id) ?? null);
  }

  private view(r: RuleRow, pendingChangeId: string | null = null) {
    return {
      id: r.id,
      name: r.name,
      subject: r.subject,
      requestType: r.requestType,
      category: r.category,
      department: r.department,
      minAmount: money(r.minAmount),
      maxAmount: money(r.maxAmount),
      conditions: describeConditions({ minAmount: money(r.minAmount), maxAmount: money(r.maxAmount) }),
      isAdditive: r.isAdditive,
      priority: r.priority,
      active: r.active,
      archivedAt: r.archivedAt?.toISOString() ?? null,
      steps: r.approvalRuleStepsByRule.map((s) => ({
        stepOrder: s.stepOrder,
        approverType: s.approverType,
        roleId: s.roleId,
        userId: s.userId,
        positionKey: s.positionKey,
        label: stepLabel(s),
      })),
      pendingChangeId,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    };
  }

  /** The PENDING change (not expired) waiting for each rule, so the list can say "change waiting for confirmation". */
  private async pendingByRule(ids: string[]): Promise<Map<string, string>> {
    if (!ids.length) return new Map();
    const rows = await this.db.$queryRaw<{ id: string; rule_id: string }[]>`
      SELECT id::text AS id, payload->>'ruleId' AS rule_id FROM pending_admin_changes
      WHERE change_type = 'APPROVAL_RULE' AND status = 'PENDING' AND expires_at > ${this.clock.now()} AND payload->>'ruleId' = ANY(${ids}::text[])
      ORDER BY created_at ASC`;
    return new Map(rows.map((r) => [r.rule_id, r.id]));
  }

  // ---------------------------------------------------------------------------------------------------- propose

  async proposeCreate(body: CreateApprovalRuleBody, principal: Principal): Promise<ProposeResult> {
    const rule = toInput(body);
    await this.assertValid(rule, null);
    await this.assertNoPendingNamed(rule.name);
    return this.propose({ operation: 'create', ruleId: null, rule, before: null }, body.reason ?? `Approval rule created: ${rule.name}`, principal);
  }

  async proposeUpdate(id: string, body: UpdateApprovalRuleBody, principal: Principal): Promise<ProposeResult> {
    const row = await this.loadLive(id);
    const before = fromRow(row);
    const rule: RuleInput = {
      name: body.name !== undefined ? body.name.trim() : before.name,
      subject: body.subject ?? before.subject,
      requestTypeId: body.requestTypeId !== undefined ? body.requestTypeId : before.requestTypeId,
      categoryId: body.categoryId !== undefined ? body.categoryId : before.categoryId,
      departmentId: body.departmentId !== undefined ? body.departmentId : before.departmentId,
      minAmount: body.minAmount !== undefined ? body.minAmount : before.minAmount,
      maxAmount: body.maxAmount !== undefined ? body.maxAmount : before.maxAmount,
      isAdditive: body.isAdditive ?? before.isAdditive,
      priority: body.priority ?? before.priority,
      active: body.active ?? before.active,
      steps: body.steps ? orderedSteps(body.steps) : before.steps,
    };
    if (JSON.stringify(rule) === JSON.stringify(before)) throw ApiError.validation([{ field: 'body', message: 'nothing changes: the rule already has these values' }]);
    await this.assertValid(rule, id);
    await this.assertNoPendingFor(id);
    return this.propose({ operation: 'update', ruleId: id, rule, before }, body.reason ?? `Approval rule updated: ${rule.name}`, principal);
  }

  async proposeArchive(id: string, body: ArchiveApprovalRuleBody, principal: Principal): Promise<ProposeResult> {
    const row = await this.loadLive(id);
    const before = fromRow(row);
    await this.assertNoPendingFor(id);
    return this.propose({ operation: 'archive', ruleId: id, rule: { ...before, active: false }, before }, body.reason ?? `Approval rule archived: ${before.name}`, principal);
  }

  private async propose(payload: RulePayload, reason: string, principal: Principal): Promise<ProposeResult> {
    const p = await this.changes.propose({
      type: 'APPROVAL_RULE',
      // For APPROVAL_RULE the "target" is the proposer (the column is not null).
      targetUserId: principal.userId,
      payload: payload as unknown as Record<string, unknown>,
      reason,
      requestedById: principal.userId,
    });
    return {
      id: p.id,
      changeType: 'APPROVAL_RULE',
      status: p.status,
      expiresAt: p.expiresAt,
      twoPersonSkipped: p.twoPersonSkipped,
      ruleId: p.status === 'PENDING' ? payload.ruleId : await this.ruleIdAfter(payload),
    };
  }

  private async ruleIdAfter(payload: RulePayload): Promise<string | null> {
    if (payload.ruleId) return payload.ruleId;
    const row = await this.db.approvalRule.findFirst({ where: { name: { equals: payload.rule.name, mode: 'insensitive' }, archivedAt: null }, select: { id: true } });
    return row?.id ?? null;
  }

  private async loadLive(id: string): Promise<RuleRow> {
    const row = await this.db.approvalRule.findUnique({ where: { id }, include: RULE_INCLUDE });
    if (!row) throw ApiError.notFound('Approval rule');
    if (row.archivedAt) throw ApiError.conflict('The rule is archived');
    return row;
  }

  private async assertNoPendingFor(ruleId: string): Promise<void> {
    if ((await this.pendingByRule([ruleId])).has(ruleId)) throw ApiError.conflict('A change to this rule is already waiting for confirmation', { reason: 'ALREADY_PENDING' });
  }

  private async assertNoPendingNamed(name: string): Promise<void> {
    const rows = await this.db.$queryRaw<{ n: number }[]>`
      SELECT 1 AS n FROM pending_admin_changes WHERE change_type = 'APPROVAL_RULE' AND status = 'PENDING' AND expires_at > ${this.clock.now()}
        AND payload->>'operation' = 'create' AND lower(payload->'rule'->>'name') = ${name.trim().toLowerCase()} LIMIT 1`;
    if (rows.length) throw ApiError.conflict('A rule with this name is already waiting for confirmation', { reason: 'ALREADY_PENDING' });
  }

  // ---------------------------------------------------------------------------------------------------- validate

  /** Shape and references: every id exists and is usable, and the name is free among live rules. */
  async assertValid(rule: RuleInput, selfId: string | null): Promise<void> {
    // A stored proposal can be malformed (an older or hand-made payload): refuse it with a 422, never a 500.
    if (!Array.isArray(rule?.steps)) throw ApiError.validation([{ field: 'steps', message: 'a rule has 1 to 8 steps' }]);
    const problems = ruleProblems(rule);
    const db = this.db;
    const roleIds = [...new Set(rule.steps.map((s) => s.roleId).filter((x): x is string => !!x))];
    const userIds = [...new Set(rule.steps.map((s) => s.userId).filter((x): x is string => !!x))];
    const [type, cat, dept, roles, users, dup] = await Promise.all([
      rule.requestTypeId ? db.requestType.findUnique({ where: { id: rule.requestTypeId }, select: { archivedAt: true } }) : null,
      rule.categoryId ? db.category.findUnique({ where: { id: rule.categoryId }, select: { archivedAt: true } }) : null,
      rule.departmentId ? db.department.findUnique({ where: { id: rule.departmentId }, select: { archivedAt: true } }) : null,
      roleIds.length ? db.role.findMany({ where: { id: { in: roleIds } }, select: { id: true, archivedAt: true } }) : [],
      userIds.length ? db.user.findMany({ where: { id: { in: userIds } }, select: { id: true, status: true } }) : [],
      db.approvalRule.findFirst({ where: { name: { equals: rule.name.trim(), mode: 'insensitive' }, archivedAt: null, ...(selfId ? { id: { not: selfId } } : {}) }, select: { id: true } }),
    ]);
    if (rule.requestTypeId && (!type || type.archivedAt)) problems.push({ field: 'requestTypeId', message: 'request type not found' });
    if (rule.categoryId && (!cat || cat.archivedAt)) problems.push({ field: 'categoryId', message: 'category not found' });
    if (rule.departmentId && (!dept || dept.archivedAt)) problems.push({ field: 'departmentId', message: 'department not found' });
    rule.steps.forEach((s, i) => {
      if (s.roleId && !roles.find((r) => r.id === s.roleId && !r.archivedAt)) problems.push({ field: `steps[${i}].roleId`, message: 'role not found' });
      if (s.userId) {
        const u = users.find((x) => x.id === s.userId);
        if (!u) problems.push({ field: `steps[${i}].userId`, message: 'user not found' });
        else if (u.status === 'INACTIVE') problems.push({ field: `steps[${i}].userId`, message: 'the user is inactive' });
      }
    });
    if (dup) problems.push({ field: 'name', message: 'another rule already has this name' });
    if (problems.length) throw ApiError.validation(problems);
  }

  // ---------------------------------------------------------------------------------------------------- apply (inside the confirm transaction)

  async apply(change: AdminChangeToApply): Promise<void> {
    const p = change.payload as unknown as RulePayload;
    if (!p || !['create', 'update', 'archive'].includes(p.operation)) throw ApiError.internal('The pending approval rule change has no operation');
    const db = this.db;
    const now = this.clock.now();
    const meta = { pendingChangeId: change.id, proposerId: change.requestedById, confirmerId: change.confirmedById, twoPersonSkipped: change.confirmedById === null };
    const stepData = (rule: RuleInput) =>
      rule.steps.map((s, i) => ({ stepOrder: i + 1, approverType: s.approverType, roleId: s.roleId ?? null, userId: s.userId ?? null, positionKey: s.positionKey ?? null }));
    const ruleData = (r: RuleInput) => ({
      name: r.name.trim(),
      subject: r.subject,
      requestTypeId: r.requestTypeId,
      categoryId: r.categoryId,
      departmentId: r.departmentId,
      minAmount: r.minAmount,
      maxAmount: r.maxAmount,
      isAdditive: r.isAdditive,
      priority: r.priority,
      active: r.active,
    });

    if (p.operation === 'create') {
      await this.assertValid(p.rule, null);
      const row = await db.approvalRule.create({ data: { ...ruleData(p.rule), createdAt: now, updatedAt: now, approvalRuleStepsByRule: { create: stepData(p.rule) } }, select: { id: true } });
      await this.audit.record({ action: AuditAction.APPROVALRULE_CREATE, entityType: 'approval_rule', entityId: row.id, reason: change.reason, after: { ...p.rule, ...meta } });
      return;
    }

    const current = await db.approvalRule.findUnique({ where: { id: p.ruleId ?? '' }, include: RULE_INCLUDE });
    if (!current) throw ApiError.notFound('Approval rule');
    if (current.archivedAt) throw ApiError.conflict('The rule was archived meanwhile');
    const before = fromRow(current);

    if (p.operation === 'archive') {
      await db.approvalRule.update({ where: { id: current.id }, data: { active: false, archivedAt: now, updatedAt: now } });
      await this.audit.record({ action: AuditAction.APPROVALRULE_ARCHIVE, entityType: 'approval_rule', entityId: current.id, reason: change.reason, before, after: { archived: true, ...meta } });
      return;
    }

    await this.assertValid(p.rule, current.id);
    const stepsChanged = JSON.stringify(before.steps) !== JSON.stringify(p.rule.steps);
    await db.approvalRule.update({ where: { id: current.id }, data: { ...ruleData(p.rule), updatedAt: now } });
    if (stepsChanged) {
      await db.approvalRuleStep.deleteMany({ where: { ruleId: current.id } });
      await db.approvalRuleStep.createMany({ data: stepData(p.rule).map((s) => ({ ...s, ruleId: current.id, createdAt: now, updatedAt: now })) });
    }
    await this.audit.record({ action: AuditAction.APPROVALRULE_UPDATE, entityType: 'approval_rule', entityId: current.id, reason: change.reason, before, after: { ...p.rule, ...meta } });
    if (stepsChanged) {
      await this.audit.record({
        action: AuditAction.APPROVALRULE_STEP_UPDATE,
        entityType: 'approval_rule',
        entityId: current.id,
        reason: change.reason,
        before: { steps: before.steps },
        after: { steps: p.rule.steps, ...meta },
      });
    }
  }

  // ---------------------------------------------------------------------------------------------------- simulate

  /**
   * "What chain would this give?" (SCR-66): matches the live rules (and an optional unsaved draft) against a sample
   * subject and resolves every step to a person with the same planner the engine uses, but writes nothing.
   */
  async simulate(body: SimulateApprovalRuleBody, principal: Principal) {
    const requesterId = body.requesterId ?? principal.userId;
    const subject: ApprovalSubject = body.subject;
    const port = this.ports.forSubject(subject);
    const requester = await port.user(requesterId);
    if (!requester) throw ApiError.validation([{ field: 'requesterId', message: 'requester not found' }]);

    const rows = await this.db.approvalRule.findMany({ where: { subject, active: true, archivedAt: null }, include: RULE_INCLUDE });
    let rules: RuleLite[] = rows.filter((r) => r.id !== body.draftRuleId).map(liteOf);
    if (body.draft) {
      const d = body.draft;
      const draft: RuleInput = {
        name: d.name.trim(),
        subject,
        requestTypeId: d.requestTypeId ?? null,
        categoryId: d.categoryId ?? null,
        departmentId: d.departmentId ?? null,
        minAmount: d.minAmount ?? null,
        maxAmount: d.maxAmount ?? null,
        isAdditive: d.isAdditive ?? false,
        priority: d.priority ?? 100,
        active: true,
        steps: orderedSteps(d.steps),
      };
      await this.assertValid(draft, body.draftRuleId ?? null);
      rules = [
        ...rules,
        {
          id: DRAFT_ID,
          name: `${draft.name} (draft)`,
          requestTypeId: draft.requestTypeId,
          categoryId: draft.categoryId,
          departmentId: draft.departmentId,
          minAmount: num(draft.minAmount),
          maxAmount: num(draft.maxAmount),
          isAdditive: draft.isAdditive,
          priority: draft.priority,
          steps: draft.steps.map((s, i) => ({ stepOrder: i + 1, ...s })),
        },
      ];
    }
    const facts: RuleFacts = {
      requestTypeId: body.requestTypeId ?? null,
      categoryChain: await this.categoryChain(body.categoryId ?? null),
      departmentId: body.departmentId ?? requester.departmentId,
      amount: Number(body.amount),
    };
    let plan: ChainPlan | null = null;
    let error: { code: string; message: string } | null = null;
    try {
      plan = await planChain({ rules, facts, requester, port });
    } catch (e) {
      if (e instanceof ApiError) error = { code: e.code, message: e.message };
      else throw e;
    }
    const names = new Map(rules.map((r) => [r.id, r.name]));
    const userIds = [...new Set((plan?.steps ?? []).flatMap((s) => [s.approverId, ...s.groupApproverIds]))];
    const users = userIds.length ? await this.db.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true } }) : [];
    const nameOf = (id: string) => users.find((u) => u.id === id)?.name ?? id;
    return {
      subject,
      amount: Number(body.amount).toFixed(2),
      requester: { id: requester.id },
      matchedRules: plan
        ? plan.matchedRuleIds.map((id) => ({
            id: id === DRAFT_ID ? null : id,
            name: names.get(id) ?? id,
            base: id === plan.baseRuleId,
            additive: rules.find((r) => r.id === id)?.isAdditive ?? false,
            draft: id === DRAFT_ID,
          }))
        : [],
      steps: (plan?.steps ?? []).map((s) => ({
        stepOrder: s.stepOrder,
        approverType: s.approverType,
        approver: { id: s.approverId, name: nameOf(s.approverId) },
        anyOf: s.groupApproverIds.map((id) => ({ id, name: nameOf(id) })),
        status: s.status,
        skipReason: s.skipReason,
        fallback: s.fallback,
        ruleId: s.ruleId === DRAFT_ID ? null : s.ruleId,
        ruleName: s.ruleId ? (names.get(s.ruleId) ?? null) : null,
      })),
      error,
    };
  }

  private async categoryChain(categoryId: string | null): Promise<string[]> {
    const out: string[] = [];
    let id = categoryId;
    for (let i = 0; id && i < 12; i++) {
      out.push(id);
      id = (await this.db.category.findUnique({ where: { id }, select: { parentId: true } }))?.parentId ?? null;
    }
    return out;
  }
}

const DRAFT_ID = 'draft';

const num = (v: string | null): number | null => (v === null ? null : Number(v));

function stepInput(s: { approverType: RuleStepInput['approverType']; roleId?: string | null; userId?: string | null; positionKey?: RuleStepInput['positionKey'] }): RuleStepInput {
  return { approverType: s.approverType, roleId: s.roleId ?? null, userId: s.userId ?? null, positionKey: s.positionKey ?? null };
}

/** Steps in order. Explicit `stepOrder` values must run 1..n with no gap and no repeat (400 otherwise); without them the array order is used. */
function orderedSteps(steps: (Parameters<typeof stepInput>[0] & { stepOrder?: number })[]): RuleStepInput[] {
  const given = steps.filter((s) => s.stepOrder !== undefined).length;
  if (given === 0) return steps.map(stepInput);
  const orders = steps.map((s) => s.stepOrder);
  const ok = given === steps.length && [...orders].sort((a, b) => (a as number) - (b as number)).every((o, i) => o === i + 1);
  if (!ok) throw ApiError.validation([{ field: 'steps', message: 'stepOrder must run 1, 2, 3 without a gap or a repeat, on every step or on none' }]);
  return [...steps].sort((a, b) => (a.stepOrder as number) - (b.stepOrder as number)).map(stepInput);
}

function toInput(b: CreateApprovalRuleBody): RuleInput {
  return {
    name: b.name.trim(),
    subject: b.subject,
    requestTypeId: b.requestTypeId ?? null,
    categoryId: b.categoryId ?? null,
    departmentId: b.departmentId ?? null,
    minAmount: b.minAmount ?? null,
    maxAmount: b.maxAmount ?? null,
    isAdditive: b.isAdditive ?? false,
    priority: b.priority ?? 100,
    active: b.active ?? true,
    steps: orderedSteps(b.steps),
  };
}

function fromRow(r: RuleRow): RuleInput {
  return {
    name: r.name,
    subject: r.subject,
    requestTypeId: r.requestTypeId,
    categoryId: r.categoryId,
    departmentId: r.departmentId,
    minAmount: money(r.minAmount),
    maxAmount: money(r.maxAmount),
    isAdditive: r.isAdditive,
    priority: r.priority,
    active: r.active,
    steps: r.approvalRuleStepsByRule.map(stepInput),
  };
}

function liteOf(r: RuleRow): RuleLite {
  return {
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
  };
}

function stepLabel(s: RuleRow['approvalRuleStepsByRule'][number]): string {
  switch (s.approverType) {
    case 'LINE_MANAGER':
      return 'Line manager';
    case 'DEPT_HEAD':
      return 'Department head';
    case 'ROLE':
      return s.role ? `Role: ${s.role.name}` : 'Role';
    case 'USER':
      return s.user ? s.user.name : 'Person';
    case 'POSITION':
      return s.positionKey ? POSITION_LABEL[s.positionKey] : 'Position';
  }
}
