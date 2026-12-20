import { AssetStatus } from '@prisma/client';
import { ApiError } from '../common/api-error';

/**
 * The one shared transition map of the asset lifecycle (SRS 4.5.1, BR-113, FR-AST-006). Every status change
 * in the system, from any module, is checked against it. Unit tested.
 */
export const ASSET_TRANSITIONS: Readonly<Record<AssetStatus, readonly AssetStatus[]>> = {
  ORDERED: ['IN_STOCK'],
  IN_STOCK: ['ASSIGNED', 'ON_LOAN', 'IN_REPAIR', 'RETIRED', 'LOST', 'ORDERED'],
  ASSIGNED: ['IN_STOCK', 'IN_REPAIR', 'LOST'],
  ON_LOAN: ['IN_STOCK', 'IN_REPAIR', 'LOST'],
  IN_REPAIR: ['IN_STOCK', 'ASSIGNED', 'RETIRED', 'LOST'],
  LOST: ['IN_STOCK', 'DISPOSED', 'ASSIGNED', 'ON_LOAN', 'IN_REPAIR'],
  RETIRED: ['DISPOSED'],
  DISPOSED: [],
};

/**
 * Moves that only a dedicated flow may make (the receipt reversal back to ORDERED, BR-113 note). They are in
 * the map above for the flow, and refused on every manual endpoint.
 */
const WRITEOFF_ONLY: ReadonlyArray<readonly [AssetStatus, AssetStatus]> = [
  ['IN_REPAIR', 'LOST'],
  ['LOST', 'ASSIGNED'],
  ['LOST', 'ON_LOAN'],
  ['LOST', 'IN_REPAIR'],
];
export const FLOW_ONLY: ReadonlyArray<readonly [AssetStatus, AssetStatus]> = [['IN_STOCK', 'ORDERED'], ...WRITEOFF_ONLY];

/**
 * Status changes IT or Admin may make by hand with `POST /assets/{id}/status` and the bulk status action
 * (FR-AST-006, FR-AST-020, FR-AST-029): mark lost (from IN_STOCK, ASSIGNED, ON_LOAN), found (LOST to IN_STOCK),
 * and receive (ORDERED to IN_STOCK, FR-AST-021). Assignment, loans, tickets and disposal own the rest.
 */
export const MANUAL_TRANSITIONS: Readonly<Record<AssetStatus, readonly AssetStatus[]>> = {
  ORDERED: ['IN_STOCK'],
  IN_STOCK: ['LOST'],
  ASSIGNED: ['LOST'],
  ON_LOAN: ['LOST'],
  IN_REPAIR: [],
  LOST: ['IN_STOCK'],
  RETIRED: [],
  DISPOSED: [],
};

export function allowedTargets(from: AssetStatus, manual = false): AssetStatus[] {
  const map = manual ? MANUAL_TRANSITIONS : ASSET_TRANSITIONS;
  return map[from].filter((to) => manual || !FLOW_ONLY.some(([f, t]) => f === from && t === to));
}

export function isAllowedTransition(from: AssetStatus, to: AssetStatus, manual = false): boolean {
  return allowedTargets(from, manual).includes(to);
}

/**
 * Throws 409 INVALID_TRANSITION with `details { from, to, allowed }` when the move is not on the map
 * (FR-AST-006). `manual` checks the narrower set of the hand-made endpoints.
 */
export function assertTransition(from: AssetStatus, to: AssetStatus, manual = false, assetId?: string, flow?: 'writeoff'): void {
  if (flow === 'writeoff' && WRITEOFF_ONLY.some(([f, t]) => f === from && t === to)) return;
  if (isAllowedTransition(from, to, manual)) return;
  const allowed = allowedTargets(from, manual);
  throw new ApiError('INVALID_TRANSITION', `An asset cannot change from ${from} to ${to}`, { from, to, allowed }).withDenied({
    action: 'asset.status.change',
    entityType: 'asset',
    entityId: assetId ?? null,
    input: { from, to },
  });
}
