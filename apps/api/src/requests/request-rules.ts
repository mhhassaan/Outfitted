import type { RequestKind, RequestStatus } from '@prisma/client';

/**
 * Pure rules of the request engine (SRS 3.7): which lines a kind accepts, how a value is computed, who may cancel
 * from which status (FR-REQ-005, FR-REQ-006) and when an urgent request may be fulfilled before approval (FR-REQ-023).
 */

/** Request types that only the system raises (the pre-approved joiner kit). A person cannot create a request of these types. */
export const SYSTEM_ONLY_REQUEST_TYPES: readonly string[] = ['JOINER_KIT'];

export const MAX_LINES = 50;
export const MAX_QUANTITY = 1000;

export type LineTarget = 'itemModelId' | 'softwareLicenseId' | 'assetId';

/** Which reference a line of each kind carries. Exactly one of them is set on a line. */
export const KIND_LINE_TARGETS: Record<RequestKind, readonly LineTarget[]> = {
  NEW_ITEM: ['itemModelId'],
  REPLACEMENT: ['itemModelId', 'assetId'],
  RETURN: ['assetId', 'softwareLicenseId'],
  FAULT: ['assetId'],
  CONSUMABLE: ['itemModelId'],
  LICENSE: ['softwareLicenseId'],
  LOAN: ['itemModelId'],
  TRANSFER: ['assetId'],
};

export interface LineShape {
  itemModelId?: string | null;
  softwareLicenseId?: string | null;
  assetId?: string | null;
  quantity: number;
}

/** Messages for every problem of one line; empty when the line is fine for the kind. */
export function lineProblems(kind: RequestKind, line: LineShape): string[] {
  const set = (['itemModelId', 'softwareLicenseId', 'assetId'] as const).filter((k) => !!line[k]);
  const problems: string[] = [];
  if (set.length !== 1) problems.push('give exactly one of itemModelId, softwareLicenseId and assetId');
  else if (!KIND_LINE_TARGETS[kind].includes(set[0])) problems.push(`a ${kind} request line takes ${KIND_LINE_TARGETS[kind].join(' or ')}, not ${set[0]}`);
  if (!Number.isInteger(line.quantity) || line.quantity < 1 || line.quantity > MAX_QUANTITY) problems.push(`quantity must be a whole number from 1 to ${MAX_QUANTITY}`);
  else if ((line.assetId || line.softwareLicenseId) && line.quantity !== 1) problems.push('an asset or license line has quantity 1');
  return problems;
}

/** Money as integer cents so sums never drift: quantity x unit cost, summed, back to a two place decimal string. */
export function lineValueCents(quantity: number, unitCost: string): bigint {
  const [whole, frac = ''] = unitCost.split('.');
  const cents = BigInt(whole) * 100n + BigInt((frac + '00').slice(0, 2));
  return cents * BigInt(Math.round(quantity));
}

export function centsToDecimal(cents: bigint): string {
  const s = cents.toString().padStart(3, '0');
  return `${s.slice(0, -2)}.${s.slice(-2)}`;
}

export function requestValue(lines: { quantity: number; unitCost: string }[]): string {
  return centsToDecimal(lines.reduce((sum, l) => sum + lineValueCents(l.quantity, l.unitCost), 0n));
}

export const FINAL_STATUSES: readonly RequestStatus[] = ['COMPLETED', 'REJECTED', 'CANCELLED'];

export type CancelDecision = { ok: true; byFulfiller: boolean; reasonRequired: boolean } | { ok: false; code: 'INVALID_TRANSITION' | 'FORBIDDEN'; message: string };

/**
 * Cancel rules (FR-REQ-005, FR-REQ-006). The requester cancels from DRAFT, SUBMITTED, PENDING_APPROVAL and APPROVED.
 * Once the request is IN_FULFILMENT only a holder of `requests.fulfil` cancels, and must give a reason. A fulfiller
 * may also cancel an APPROVED request. Every other move is 409 INVALID_TRANSITION.
 */
export function cancelDecision(status: RequestStatus, who: { isRequester: boolean; holdsFulfil: boolean }): CancelDecision {
  if ((FINAL_STATUSES as readonly string[]).includes(status)) return { ok: false, code: 'INVALID_TRANSITION', message: `The request is ${status} and cannot be cancelled` };
  switch (status) {
    case 'DRAFT':
    case 'SUBMITTED':
    case 'PENDING_APPROVAL':
      return who.isRequester ? { ok: true, byFulfiller: false, reasonRequired: false } : { ok: false, code: 'FORBIDDEN', message: 'Only the requester can cancel a request that is not yet approved' };
    case 'APPROVED':
      if (who.isRequester) return { ok: true, byFulfiller: false, reasonRequired: false };
      if (who.holdsFulfil) return { ok: true, byFulfiller: true, reasonRequired: true };
      return { ok: false, code: 'FORBIDDEN', message: 'Only the requester or a fulfiller can cancel an approved request' };
    case 'IN_FULFILMENT':
      if (who.holdsFulfil) return { ok: true, byFulfiller: true, reasonRequired: true };
      return { ok: false, code: 'INVALID_TRANSITION', message: 'Fulfilment has started: only a fulfiller can cancel, with a reason' };
    default:
      return { ok: false, code: 'INVALID_TRANSITION', message: `The request is ${status} and cannot be cancelled` };
  }
}

export interface UrgentCheck {
  urgent: boolean;
  allowUrgent: boolean;
  /** Server-set line values in cents; a line with an unknown (0) cost blocks the bypass (FR-REQ-045). */
  lineUnitCostsKnown: boolean;
  valueCents: bigint;
  limitCents: bigint;
}

export type UrgentDecision = { ok: true } | { ok: false; code: 'NOT_FULLY_APPROVED' | 'FORBIDDEN'; message: string };

/** FR-REQ-023: IT may fulfil an urgent request before approval only under the limit, from server-set values. */
export function urgentBypass(c: UrgentCheck): UrgentDecision {
  if (!c.urgent || !c.allowUrgent) return { ok: false, code: 'NOT_FULLY_APPROVED', message: 'The request is not fully approved and is not urgent' };
  if (!c.lineUnitCostsKnown) return { ok: false, code: 'FORBIDDEN', message: 'A line has no known cost, so it cannot be fulfilled before approval. Set the cost first' };
  if (c.valueCents >= c.limitCents)
    return { ok: false, code: 'FORBIDDEN', message: `An urgent request can be fulfilled before approval only when its value is under PKR ${centsToDecimal(c.limitCents)}` };
  return { ok: true };
}
