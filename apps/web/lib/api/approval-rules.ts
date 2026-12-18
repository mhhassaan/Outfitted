import { api } from './client';
import { arr, bool, num, rec, refOf, str, text, toPage, type RefLite } from './normalize';
import type { Page } from './types';

// SRS 5.2.2 /approval-rules, SCR-66. Saving a rule creates a two-person change (SCR-82).

export const RULE_SUBJECTS = ['REQUEST', 'PURCHASE', 'DISPOSAL', 'STOCK_ADJUSTMENT', 'WRITE_OFF', 'LICENSE_RENEWAL', 'PO_SHORT_CLOSE'] as const;
export type RuleSubject = (typeof RULE_SUBJECTS)[number];
export const APPROVER_TYPES = ['LINE_MANAGER', 'DEPT_HEAD', 'ROLE', 'USER', 'POSITION'] as const;
export type ApproverType = (typeof APPROVER_TYPES)[number];
export const POSITION_KEYS = ['FINANCE_HEAD', 'CTO', 'CEO'] as const;
export type PositionKey = (typeof POSITION_KEYS)[number];

export const APPROVER_TYPE_LABEL: Record<ApproverType, string> = {
  LINE_MANAGER: 'Line manager',
  DEPT_HEAD: 'Department head',
  ROLE: 'Anyone with a role',
  USER: 'A named person',
  POSITION: 'A position',
};
export const POSITION_LABEL: Record<PositionKey, string> = { FINANCE_HEAD: 'Finance head', CTO: 'CTO', CEO: 'CEO' };

export interface RuleStep {
  stepOrder: number;
  approverType: ApproverType;
  roleId: string | null;
  userId: string | null;
  positionKey: PositionKey | null;
  label: string;
}

export interface ApprovalRule {
  id: string;
  name: string;
  subject: RuleSubject;
  requestType: RefLite | null;
  category: RefLite | null;
  department: RefLite | null;
  minAmount: string | null;
  maxAmount: string | null;
  conditions: string;
  isAdditive: boolean;
  priority: number;
  active: boolean;
  archivedAt: string | null;
  steps: RuleStep[];
  pendingChangeId: string | null;
}

function stepOf(r: Record<string, unknown>): RuleStep {
  return {
    stepOrder: num(r.stepOrder, 1),
    approverType: text(r.approverType, 'LINE_MANAGER') as ApproverType,
    roleId: str(r.roleId),
    userId: str(r.userId),
    positionKey: str(r.positionKey) as PositionKey | null,
    label: text(r.label, text(r.approverType)),
  };
}

export function ruleOf(r: Record<string, unknown>): ApprovalRule {
  return {
    id: text(r.id),
    name: text(r.name),
    subject: text(r.subject, 'REQUEST') as RuleSubject,
    requestType: refOf(r, 'requestType'),
    category: refOf(r, 'category'),
    department: refOf(r, 'department'),
    minAmount: str(r.minAmount),
    maxAmount: str(r.maxAmount),
    conditions: text(r.conditions),
    isAdditive: bool(r.isAdditive),
    priority: num(r.priority, 100),
    active: r.active === undefined ? true : bool(r.active),
    archivedAt: str(r.archivedAt),
    steps: arr(r.steps).map(stepOf),
    pendingChangeId: str(r.pendingChangeId),
  };
}

export interface RuleStepBody {
  stepOrder: number;
  approverType: ApproverType;
  roleId?: string | null;
  userId?: string | null;
  positionKey?: PositionKey | null;
}

export interface RuleBody {
  name: string;
  subject: RuleSubject;
  requestTypeId: string | null;
  categoryId: string | null;
  departmentId: string | null;
  minAmount: string | null;
  maxAmount: string | null;
  isAdditive: boolean;
  priority: number;
  active: boolean;
  steps: RuleStepBody[];
  reason: string;
}

/** The PendingAdminChange the API answers (202), or the applied change (200 or 201) when the two-person rule is skipped. */
export interface RuleChangeResult {
  id: string;
  status: 'PENDING' | 'CONFIRMED';
  ruleId: string | null;
  expiresAt: string;
  twoPersonSkipped: boolean;
}

const resultOf = (raw: unknown): RuleChangeResult => {
  const r = rec(raw);
  return {
    id: text(r.id),
    status: text(r.status, 'PENDING') === 'CONFIRMED' ? 'CONFIRMED' : 'PENDING',
    ruleId: str(r.ruleId),
    expiresAt: text(r.expiresAt),
    twoPersonSkipped: bool(r.twoPersonSkipped),
  };
};

export interface SimulateBody {
  subject: RuleSubject;
  amount: string;
  requestTypeId?: string;
  categoryId?: string;
  departmentId?: string;
  requesterId?: string;
  draftRuleId?: string;
  draft?: {
    name: string;
    isAdditive: boolean;
    priority: number;
    minAmount: string | null;
    maxAmount: string | null;
    requestTypeId?: string | null;
    categoryId?: string | null;
    departmentId?: string | null;
    steps: RuleStepBody[];
  };
}

export interface SimulatedStep {
  stepOrder: number;
  approverType: ApproverType;
  approver: RefLite | null;
  anyOf: RefLite[];
  status: string;
  skipReason: string | null;
  fallback: boolean;
  ruleName: string | null;
}

export interface Simulation {
  amount: string;
  matchedRules: { id: string | null; name: string; base: boolean; additive: boolean; draft: boolean }[];
  steps: SimulatedStep[];
  error: { code: string; message: string } | null;
}

export const approvalRulesApi = {
  list: async (query: { page: number; pageSize: number; subject?: string; active?: string; archived?: string; q?: string }): Promise<Page<ApprovalRule>> => {
    const clean = Object.fromEntries(Object.entries(query).filter(([, v]) => v !== undefined && v !== ''));
    return toPage(await api.get<unknown>('/approval-rules', clean), ruleOf);
  },
  create: async (body: RuleBody) => resultOf(await api.post<unknown>('/approval-rules', body)),
  update: async (id: string, body: RuleBody) => resultOf(await api.put<unknown>(`/approval-rules/${id}`, body)),
  archive: async (id: string, reason: string) => resultOf(await api.post<unknown>(`/approval-rules/${id}/archive`, { reason })),
  simulate: async (body: SimulateBody): Promise<Simulation> => {
    const r = rec(await api.post<unknown>('/approval-rules/simulate', body));
    const err = rec(r.error);
    return {
      amount: text(r.amount),
      matchedRules: arr(r.matchedRules).map((m) => ({ id: str(m.id), name: text(m.name), base: bool(m.base), additive: bool(m.additive), draft: bool(m.draft) })),
      steps: arr(r.steps).map((s) => ({
        stepOrder: num(s.stepOrder, 1),
        approverType: text(s.approverType) as ApproverType,
        approver: refOf(s, 'approver'),
        anyOf: arr(s.anyOf).map((a) => ({ id: text(a.id), name: text(a.name) })),
        status: text(s.status, 'PENDING'),
        skipReason: str(s.skipReason),
        fallback: bool(s.fallback),
        ruleName: str(s.ruleName),
      })),
      error: err.code ? { code: text(err.code), message: text(err.message) } : null,
    };
  },
};
