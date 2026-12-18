import type { ApprovalSubject } from '@prisma/client';
import type { PositionKey, StepApproverType } from '../approval-chain';

/**
 * Pure rules for an approval rule definition (SRS 3.7 FR-REQ-009, FR-CFG approval rules, BR-007 to BR-009). No database:
 * the service checks that the referenced records exist. Money is a decimal string with up to two places.
 */

export const APPROVAL_SUBJECTS: readonly ApprovalSubject[] = ['REQUEST', 'PURCHASE', 'DISPOSAL', 'STOCK_ADJUSTMENT', 'WRITE_OFF', 'LICENSE_RENEWAL', 'PO_SHORT_CLOSE'];
export const APPROVER_TYPES: readonly StepApproverType[] = ['LINE_MANAGER', 'DEPT_HEAD', 'ROLE', 'USER', 'POSITION'];
export const POSITION_KEYS: readonly PositionKey[] = ['FINANCE_HEAD', 'CTO', 'CEO'];
export const MAX_RULE_STEPS = 8;
export const MAX_PRIORITY = 1000;

export interface RuleStepInput {
  approverType: StepApproverType;
  roleId?: string | null;
  userId?: string | null;
  positionKey?: PositionKey | null;
}

export interface RuleInput {
  name: string;
  subject: ApprovalSubject;
  requestTypeId: string | null;
  categoryId: string | null;
  departmentId: string | null;
  minAmount: string | null;
  maxAmount: string | null;
  isAdditive: boolean;
  priority: number;
  active: boolean;
  steps: RuleStepInput[];
}

export interface Problem {
  field: string;
  message: string;
}

const MONEY = /^\d{1,12}(\.\d{1,2})?$/;

export function moneyToCents(v: string): bigint {
  const [whole, frac = ''] = v.split('.');
  return BigInt(whole) * 100n + BigInt((frac + '00').slice(0, 2));
}

/** Every problem of one rule definition; empty when the shape is fine. */
export function ruleProblems(r: RuleInput): Problem[] {
  const out: Problem[] = [];
  const name = r.name.trim();
  if (name.length < 1 || name.length > 120) out.push({ field: 'name', message: 'name is required (1 to 120 characters)' });
  if (!APPROVAL_SUBJECTS.includes(r.subject)) out.push({ field: 'subject', message: 'unknown subject' });
  if (r.requestTypeId && r.subject !== 'REQUEST') out.push({ field: 'requestTypeId', message: 'a request type applies to REQUEST rules only' });
  for (const [field, v] of [
    ['minAmount', r.minAmount],
    ['maxAmount', r.maxAmount],
  ] as const) {
    if (v !== null && !MONEY.test(v)) out.push({ field, message: 'an amount is a decimal with up to two places' });
  }
  if (r.minAmount !== null && r.maxAmount !== null && MONEY.test(r.minAmount) && MONEY.test(r.maxAmount) && moneyToCents(r.minAmount) >= moneyToCents(r.maxAmount)) {
    out.push({ field: 'maxAmount', message: 'the upper amount must be above the lower amount (the band is from the lower amount up to, not including, the upper amount)' });
  }
  if (!Number.isInteger(r.priority) || r.priority < 0 || r.priority > MAX_PRIORITY) out.push({ field: 'priority', message: `priority is a whole number from 0 to ${MAX_PRIORITY}` });
  if (r.steps.length < 1 || r.steps.length > MAX_RULE_STEPS) out.push({ field: 'steps', message: `a rule has 1 to ${MAX_RULE_STEPS} steps` });
  r.steps.forEach((s, i) => {
    const f = `steps[${i}]`;
    if (!APPROVER_TYPES.includes(s.approverType)) {
      out.push({ field: `${f}.approverType`, message: 'unknown approver type' });
      return;
    }
    if (s.approverType === 'ROLE' && !s.roleId) out.push({ field: `${f}.roleId`, message: 'choose the role' });
    if (s.approverType === 'USER' && !s.userId) out.push({ field: `${f}.userId`, message: 'choose the person' });
    if (s.approverType === 'POSITION' && (!s.positionKey || !POSITION_KEYS.includes(s.positionKey))) out.push({ field: `${f}.positionKey`, message: 'choose FINANCE_HEAD, CTO or CEO' });
    if (s.approverType !== 'ROLE' && s.roleId) out.push({ field: `${f}.roleId`, message: 'a role applies to a ROLE step only' });
    if (s.approverType !== 'USER' && s.userId) out.push({ field: `${f}.userId`, message: 'a person applies to a USER step only' });
    if (s.approverType !== 'POSITION' && s.positionKey) out.push({ field: `${f}.positionKey`, message: 'a position applies to a POSITION step only' });
  });
  return out;
}

/** Plain-language summary of the conditions, for lists and the audit reason. */
export function describeConditions(r: Pick<RuleInput, 'minAmount' | 'maxAmount'>): string {
  if (r.minAmount !== null && r.maxAmount !== null) return `PKR ${r.minAmount} up to ${r.maxAmount}`;
  if (r.minAmount !== null) return `PKR ${r.minAmount} and above`;
  if (r.maxAmount !== null) return `under PKR ${r.maxAmount}`;
  return 'any amount';
}
