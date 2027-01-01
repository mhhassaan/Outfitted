import { Prisma } from '@prisma/client';
import type { AssetRow } from '../assets/asset-view';
import { WRITTEN_OFF_STATUSES } from '../assets/asset-view';

/** A recorded status change of an asset (asset_histories). */
export interface StatusEvent {
  fromStatus: string | null;
  toStatus: string | null;
  occurredAt: Date;
}

/** A recorded edit of the asset record (audit log rows `asset.update` and `asset.cost.update`). */
export interface FieldChange {
  at: Date;
  before: Record<string, unknown> | null;
}

/** Fields that feed depreciation, and the audit keys that carry them. */
const FIELDS = ['purchaseCost', 'salvageValue', 'inServiceDate', 'usefulLifeMonthsOverride', 'purchaseDate'] as const;

const isWrittenOff = (status: string) => (WRITTEN_OFF_STATUSES as readonly string[]).includes(status);

/**
 * The asset as the books held it at `cutoff`, rebuilt from history instead of the current row:
 *  - status: the `fromStatus` of the first status change after the cutoff, else the current status;
 *  - the date a written-off asset left the books: the status change that put it there (BR-124);
 *  - cost, salvage, in-service date, useful-life override and purchase date: the `before` value of the first
 *    recorded edit after the cutoff, else the current value.
 * Returns null when the asset was not yet on the books (purchase date, else in-service date, else creation date, after the period end).
 */
export function assetAsOf(asset: AssetRow, cutoff: Date, periodEnd: Date, events: StatusEvent[], changes: FieldChange[]): AssetRow | null {
  const byTime = <T>(items: T[], at: (item: T) => Date) => [...items].sort((a, b) => at(a).getTime() - at(b).getTime());
  const later = byTime(
    changes.filter((c) => c.at > cutoff),
    (c) => c.at,
  );
  const restored: Record<string, unknown> = {};
  for (const field of FIELDS) {
    const first = later.find((c) => c.before && field in c.before);
    if (first?.before) restored[field] = first.before[field];
  }
  const asDate = (value: unknown, fallback: Date | null) => (value === undefined ? fallback : value ? new Date(`${String(value).slice(0, 10)}T00:00:00.000Z`) : null);
  const asMoney = (value: unknown, fallback: Prisma.Decimal) => (value === undefined || value === null ? fallback : new Prisma.Decimal(value as Prisma.Decimal.Value));
  const purchaseDate = asDate(restored.purchaseDate, asset.purchaseDate);
  const inServiceDate = asDate(restored.inServiceDate, asset.inServiceDate);
  const acquired = purchaseDate ?? inServiceDate;
  if (acquired ? acquired > periodEnd : asset.createdAt > cutoff) return null;

  const statusEvents = byTime(
    events.filter((e) => e.toStatus),
    (e) => e.occurredAt,
  );
  const firstLater = statusEvents.find((e) => e.occurredAt > cutoff && e.fromStatus);
  const status = (firstLater?.fromStatus ?? asset.status) as AssetRow['status'];
  let statusChangedAt = asset.statusChangedAt;
  if (firstLater || status !== asset.status) {
    const entered = [...statusEvents].reverse().find((e) => e.occurredAt <= cutoff && e.toStatus === status);
    statusChangedAt = entered?.occurredAt ?? asset.createdAt;
  }
  return {
    ...asset,
    status,
    statusChangedAt,
    purchaseDate,
    purchaseCost: asMoney(restored.purchaseCost, asset.purchaseCost),
    salvageValue: asMoney(restored.salvageValue, asset.salvageValue),
    inServiceDate,
    usefulLifeMonthsOverride: restored.usefulLifeMonthsOverride === undefined ? asset.usefulLifeMonthsOverride : (restored.usefulLifeMonthsOverride as number | null),
    // A disposal completed or approved after the cutoff did not exist yet at the cutoff.
    disposalsByAsset: (asset.disposalsByAsset ?? []).filter((d) => !d.approvedAt || d.approvedAt <= cutoff),
  };
}

/** Whether the books still carried the asset at the cutoff (BR-124: lost, retired and disposed assets carry no book value). */
export const onBooks = (asset: Pick<AssetRow, 'status'>) => !isWrittenOff(asset.status);

export interface StockMove {
  occurredAt: Date;
  createdAt: Date;
  balanceAfter: Prisma.Decimal;
  unitCost: Prisma.Decimal | null;
}

/** Stock value at the cutoff: quantity from the last movement's running balance, cost from the last priced movement. */
export function stockValueAsOf(levels: { quantity: Prisma.Decimal; avgUnitCost: Prisma.Decimal; moves: StockMove[] }[], cutoff: Date): Prisma.Decimal {
  let total = new Prisma.Decimal(0);
  for (const level of levels) {
    const moves = level.moves.filter((m) => m.occurredAt <= cutoff).sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime() || a.createdAt.getTime() - b.createdAt.getTime());
    const last = moves[moves.length - 1];
    if (!last) continue;
    const priced = [...moves].reverse().find((m) => m.unitCost !== null);
    total = total.plus(last.balanceAfter.times(priced?.unitCost ?? level.avgUnitCost));
  }
  return total;
}
