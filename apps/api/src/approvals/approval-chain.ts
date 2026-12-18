import { ApiError } from '../common/api-error';

/**
 * Pure part of the approval chain builder (SRS 3.7, algorithm steps 2 to 8). No database access: the engine loads
 * the rules and the facts, and supplies a ChainPort that answers "who is this approver" questions. Everything
 * here is deterministic, so the whole algorithm is covered by unit tests with a fake port.
 */

export type StepApproverType = 'LINE_MANAGER' | 'DEPT_HEAD' | 'ROLE' | 'USER' | 'POSITION';
export type PositionKey = 'FINANCE_HEAD' | 'CTO' | 'CEO';

export interface RuleStepLite {
  stepOrder: number;
  approverType: StepApproverType;
  roleId?: string | null;
  userId?: string | null;
  positionKey?: PositionKey | null;
}

export interface RuleLite {
  id: string;
  name: string;
  requestTypeId: string | null;
  categoryId: string | null;
  departmentId: string | null;
  /** Inclusive lower bound of the amount band. */
  minAmount: number | null;
  /** Exclusive upper bound of the amount band (half open, [from, to)). */
  maxAmount: number | null;
  isAdditive: boolean;
  priority: number;
  steps: RuleStepLite[];
}

/** What the rules are matched against (algorithm step 2). */
export interface RuleFacts {
  requestTypeId: string | null;
  /** The subject's category followed by its ancestors, so a rule on a parent category matches (step 2). */
  categoryChain: string[];
  departmentId: string | null;
  amount: number;
}

export interface ChainUser {
  id: string;
  active: boolean;
  managerId: string | null;
  departmentId: string | null;
  /** Holds the SUPER_ADMIN role: the CEO and any other executive. Their requests go to the Finance head (step 6). */
  isSuperAdmin: boolean;
}

/** Everything the planner needs to know about people and settings. */
export interface ChainPort {
  user(id: string): Promise<ChainUser | null>;
  departmentHead(departmentId: string): Promise<string | null>;
  departmentParent(departmentId: string): Promise<string | null>;
  /** ACTIVE holders of a role in a stable order. The first one is the primary approver of a ROLE step. */
  roleHolders(roleId: string): Promise<string[]>;
  /** `approver.financeHead`, `approver.cto` or `approver.ceo`. */
  position(key: PositionKey): Promise<string | null>;
  /** `approver.fallback` when it is set, active and able to decide the subject (FR-REQ-021), else null. */
  fallback(): Promise<string | null>;
}

export interface PlannedStep {
  stepOrder: number;
  approverId: string;
  approverType: StepApproverType;
  ruleId: string | null;
  /** SKIPPED rows record why a step did not apply; the other steps are PENDING. */
  status: 'PENDING' | 'SKIPPED';
  skipReason: 'SELF_APPROVAL' | null;
  /** The approver is the fallback approver, because nobody resolved (BR-013). */
  fallback: boolean;
  /** Other holders of the role who may also decide this step ("any of" group, step 5). */
  groupApproverIds: string[];
}

export interface ChainPlan {
  steps: PlannedStep[];
  baseRuleId: string | null;
  matchedRuleIds: string[];
}

export const MAX_UPWARD_LEVELS = 5;

// ---------------------------------------------------------------------------------------------------- rule selection

/** Conditions set on the rule: the more there are, the more specific the rule is (step 3 tie-break). */
export function ruleSpecificity(r: RuleLite): number {
  return [r.requestTypeId, r.categoryId, r.departmentId, r.minAmount, r.maxAmount].filter((v) => v !== null && v !== undefined).length;
}

/** Step 2: every condition present on the rule must match; an empty condition matches anything. */
export function ruleMatches(r: RuleLite, f: RuleFacts): boolean {
  if (r.requestTypeId !== null && r.requestTypeId !== f.requestTypeId) return false;
  if (r.categoryId !== null && !f.categoryChain.includes(r.categoryId)) return false;
  if (r.departmentId !== null && r.departmentId !== f.departmentId) return false;
  if (r.minAmount !== null && f.amount < r.minAmount) return false;
  if (r.maxAmount !== null && f.amount >= r.maxAmount) return false;
  return true;
}

/** Byte-order comparison of names, as in the C collation the SRS names. */
function byteCompare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Step 3: highest priority, then the more specific rule, then the name in alphabetical order. */
export function selectBaseRule(candidates: readonly RuleLite[]): RuleLite | null {
  const base = candidates.filter((r) => !r.isAdditive);
  if (base.length === 0) return null;
  return [...base].sort((a, b) => b.priority - a.priority || ruleSpecificity(b) - ruleSpecificity(a) || byteCompare(a.name, b.name) || byteCompare(a.id, b.id))[0];
}

/** Step 4: additive rules by priority descending, then id. */
export function orderAdditiveRules(candidates: readonly RuleLite[]): RuleLite[] {
  return candidates.filter((r) => r.isAdditive).sort((a, b) => b.priority - a.priority || byteCompare(a.id, b.id));
}

// ---------------------------------------------------------------------------------------------------- chain planner

interface Resolved {
  id: string | null;
  group: string[];
  /** The resolved approver is the requester. */
  self: boolean;
}

interface Draft {
  approverId: string;
  approverType: StepApproverType;
  ruleId: string | null;
  skipped: boolean;
  fallback: boolean;
  group: string[];
  additive: boolean;
}

/**
 * Steps 2 to 8 of the algorithm: select the rules, resolve every step to a user, apply no-self-approval and the
 * fallback, drop duplicates and collapse repeats. The result is the ordered list of Approval rows to persist.
 * Throws 409 NO_APPROVER (step 7) when the fallback is needed and is not usable.
 */
export async function planChain(args: { rules: readonly RuleLite[]; facts: RuleFacts; requester: ChainUser; port: ChainPort }): Promise<ChainPlan> {
  const { rules, facts, requester, port } = args;
  const candidates = rules.filter((r) => ruleMatches(r, facts));
  const base = selectBaseRule(candidates);
  const additive = orderAdditiveRules(candidates);
  const sources: { rule: RuleLite; step: RuleStepLite; additive: boolean }[] = [];
  if (base) for (const s of [...base.steps].sort((a, b) => a.stepOrder - b.stepOrder)) sources.push({ rule: base, step: s, additive: false });
  for (const r of additive) for (const s of [...r.steps].sort((a, b) => a.stepOrder - b.stepOrder)) sources.push({ rule: r, step: s, additive: true });

  const fallbackOrThrow = async (): Promise<string> => {
    const fb = await port.fallback();
    if (!fb || fb === requester.id) {
      throw new ApiError('NO_APPROVER', 'No approver could be resolved and no usable fallback approver is set', { fallbackSet: !!fb, requesterId: requester.id });
    }
    return fb;
  };

  const userCache = new Map<string, ChainUser | null>();
  const loadUser = async (id: string): Promise<ChainUser | null> => {
    if (!userCache.has(id)) userCache.set(id, await port.user(id));
    return userCache.get(id) ?? null;
  };
  const activeId = async (id: string | null): Promise<string | null> => {
    if (!id) return null;
    const u = await loadUser(id);
    return u?.active ? u.id : null;
  };

  const resolve = async (step: RuleStepLite): Promise<Resolved> => {
    let id: string | null = null;
    let group: string[] = [];
    switch (step.approverType) {
      case 'LINE_MANAGER':
        id = await activeId(requester.managerId);
        break;
      case 'DEPT_HEAD':
        id = await activeId(facts.departmentId ? await port.departmentHead(facts.departmentId) : null);
        break;
      case 'USER':
        id = await activeId(step.userId ?? null);
        break;
      case 'POSITION':
        id = await activeId(step.positionKey ? await port.position(step.positionKey) : null);
        break;
      case 'ROLE': {
        const holders = step.roleId ? await port.roleHolders(step.roleId) : [];
        const others = holders.filter((h) => h !== requester.id);
        group = others;
        id = others[0] ?? null;
        // Everyone who could decide is the requester: that is a self-approval skip, not an unknown approver.
        if (!id && holders.includes(requester.id)) return { id: requester.id, group: [], self: true };
        break;
      }
    }
    return { id, group, self: id === requester.id };
  };

  /** Next level above `user` for a resolver type (step 6). */
  const nextLevel = async (type: StepApproverType, user: ChainUser): Promise<string | null> => {
    if (type === 'DEPT_HEAD') {
      let dept = user.departmentId;
      for (let i = 0; dept && i < MAX_UPWARD_LEVELS; i++) {
        const head = await port.departmentHead(dept);
        if (head && head !== user.id) return head;
        dept = await port.departmentParent(dept);
      }
    }
    return user.managerId;
  };

  /** Steps 6 and 7 for a step that cannot be used as it is: the approver one level up, the Finance head, or the fallback. */
  const upward = async (type: StepApproverType, ruleId: string, additiveStep: boolean): Promise<Draft> => {
    const mk = (id: string, t: StepApproverType, fallback = false): Draft => ({ approverId: id, approverType: t, ruleId, skipped: false, fallback, group: [], additive: additiveStep });
    if (requester.isSuperAdmin) {
      const fh = await activeId(await port.position('FINANCE_HEAD'));
      if (fh && fh !== requester.id) return mk(fh, 'POSITION');
      return mk(await fallbackOrThrow(), type, true);
    }
    let cur: ChainUser = requester;
    for (let level = 0; level < MAX_UPWARD_LEVELS; level++) {
      const nextId = await nextLevel(type, cur);
      if (!nextId) break;
      const next = await loadUser(nextId);
      if (!next) break;
      if (next.active && next.id !== requester.id) return mk(next.id, type === 'DEPT_HEAD' ? 'LINE_MANAGER' : type);
      cur = next;
    }
    return mk(await fallbackOrThrow(), type, true);
  };

  const drafts: Draft[] = [];
  for (const { rule, step, additive: isAdditive } of sources) {
    const r = await resolve(step);
    if (r.id && !r.self) {
      drafts.push({ approverId: r.id, approverType: step.approverType, ruleId: rule.id, skipped: false, fallback: false, group: r.group.length > 1 ? r.group : [], additive: isAdditive });
      continue;
    }
    if (r.self || (requester.isSuperAdmin && !r.id)) {
      // Self approval: a SKIPPED row records it, then the next level takes over (step 6).
      drafts.push({ approverId: requester.id, approverType: step.approverType, ruleId: rule.id, skipped: true, fallback: false, group: [], additive: isAdditive });
      drafts.push(await upward(step.approverType, rule.id, isAdditive));
      continue;
    }
    // Unresolved: no active user for the step, the fallback approver takes it (step 7).
    drafts.push({ approverId: await fallbackOrThrow(), approverType: step.approverType, ruleId: rule.id, skipped: false, fallback: true, group: [], additive: isAdditive });
  }

  // Step 4 and 8: an additive step whose user is already in the chain is not added twice, and the same user in two
  // consecutive steps keeps one.
  const kept: Draft[] = [];
  const seen = new Set<string>();
  for (const d of drafts) {
    if (d.skipped) {
      kept.push(d);
      continue;
    }
    if (d.additive && seen.has(d.approverId)) continue;
    const lastLive = [...kept].reverse().find((k) => !k.skipped);
    if (lastLive && lastLive.approverId === d.approverId) continue;
    seen.add(d.approverId);
    kept.push(d);
  }

  // Step 8: an empty chain (no rule matched, or only skips) has the fallback approver as its single step.
  if (!kept.some((k) => !k.skipped)) {
    kept.push({ approverId: await fallbackOrThrow(), approverType: 'USER', ruleId: base?.id ?? null, skipped: false, fallback: true, group: [], additive: false });
  }

  return {
    baseRuleId: base?.id ?? null,
    matchedRuleIds: candidates.map((c) => c.id),
    steps: kept.map((d, i) => ({
      stepOrder: i + 1,
      approverId: d.approverId,
      approverType: d.approverType,
      ruleId: d.ruleId,
      status: d.skipped ? 'SKIPPED' : 'PENDING',
      skipReason: d.skipped ? 'SELF_APPROVAL' : null,
      fallback: d.fallback,
      groupApproverIds: d.group,
    })),
  };
}
