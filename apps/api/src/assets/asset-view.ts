import { Prisma } from '@prisma/client';
import { computeDepreciation, money, repairOrReplace } from './depreciation';

/** Statuses whose assets carry no book value: the books no longer hold them (BR-124). One list for the live report, the dashboard and the month close. */
export const WRITTEN_OFF_STATUSES = ['DISPOSED', 'LOST', 'RETIRED'] as const;

export const ASSET_INCLUDE = {
  itemModel: {
    include: {
      category: {
        select: {
          id: true,
          name: true,
          parentId: true,
          tagPrefix: true,
          usefulLifeMonths: true,
          salvagePercent: true,
          requiresDataWipe: true,
          isLoanPoolEligible: true,
          managedByRoleId: true,
          parent: { select: { usefulLifeMonths: true } },
        },
      },
    },
  },
  location: { select: { id: true, name: true, type: true, path: true } },
  currentHolder: { select: { id: true, name: true, employeeCode: true, departmentId: true } },
  vendor: { select: { id: true, name: true } },
  disposalsByAsset: { where: { status: 'COMPLETED' }, select: { bookValueAtDisposal: true, completedAt: true, approvedAt: true }, take: 1 },
} satisfies Prisma.AssetInclude;

export type AssetRow = Prisma.AssetGetPayload<{ include: typeof ASSET_INCLUDE }>;

export const dateOnly = (d: Date | null | undefined): string | null => (d ? d.toISOString().slice(0, 10) : null);
export const toDate = (s: string | null | undefined): Date | null => (s ? new Date(`${s}T00:00:00.000Z`) : null);
export const today = (now: Date): Date => new Date(`${now.toISOString().slice(0, 10)}T00:00:00.000Z`);

/** Category useful life, falling back to the parent category (FR-AST-010). */
export function categoryLife(row: { itemModel: { category: { usefulLifeMonths: number | null; parent: { usefulLifeMonths: number | null } | null } } }): number | null {
  const c = row.itemModel.category;
  return c.usefulLifeMonths ?? c.parent?.usefulLifeMonths ?? null;
}

/** Override first, then the category (FR-AST-010). */
export function effectiveLife(row: Parameters<typeof categoryLife>[0] & Pick<AssetRow, 'usefulLifeMonthsOverride'>): number | null {
  return row.usefulLifeMonthsOverride ?? categoryLife(row);
}

/** Depreciation of one asset as of a date. LOST, RETIRED and DISPOSED stop at the status date (BR-124). */
export function depreciationOf(
  row: Parameters<typeof effectiveLife>[0] & Pick<AssetRow, 'status' | 'purchaseCost' | 'salvageValue' | 'inServiceDate' | 'statusChangedAt' | 'disposalsByAsset'>,
  asOf: Date,
) {
  const stops = row.status === 'LOST' || row.status === 'RETIRED' || row.status === 'DISPOSED';
  const completed = row.disposalsByAsset?.[0];
  const dep = computeDepreciation({
    purchaseCost: row.purchaseCost,
    salvageValue: row.salvageValue,
    usefulLifeMonths: effectiveLife(row),
    inServiceDate: row.inServiceDate,
    asOf,
    stopDate: stops ? (completed?.approvedAt ?? row.statusChangedAt) : null,
  });
  if (row.status === 'DISPOSED' && completed?.bookValueAtDisposal && completed.completedAt && completed.completedAt <= asOf) {
    const bookValue = Prisma.Decimal.max(completed.bookValueAtDisposal, dep.salvageValue);
    return { ...dep, bookValue, accumulated: Prisma.Decimal.max(new Prisma.Decimal(row.purchaseCost).minus(bookValue), 0) };
  }
  return dep;
}

export interface ViewOptions {
  /** Caller holds assets.cost.read or reports.finance. */
  cost: boolean;
  now: Date;
  /** Detail only. */
  repair?: { totalRepairCost: Prisma.Decimal.Value; ratio: number };
}

/** The API shape of an asset. Cost fields are null and `costMasked` true without cost rights (FR-AST-011). */
export function toAssetView(row: AssetRow, o: ViewOptions) {
  const dep = o.cost ? depreciationOf(row, o.now) : null;
  const view = {
    id: row.id,
    tag: row.tag,
    serial: row.serial,
    status: row.status,
    condition: row.condition,
    itemModel: {
      id: row.itemModel.id,
      name: row.itemModel.name,
      manufacturer: row.itemModel.manufacturer,
      modelNumber: row.itemModel.modelNumber,
      isSerialised: row.itemModel.isSerialised,
      categoryId: row.itemModel.categoryId,
      categoryName: row.itemModel.category.name,
    },
    location: row.location ? { id: row.location.id, name: row.location.name, type: row.location.type, path: row.location.path } : null,
    currentHolder: row.currentHolder,
    isLoanPool: row.isLoanPool,
    lossReviewPending: row.lossReviewPending,
    disposalPending: row.disposalPending,
    pendingDisposalId: row.pendingDisposalId,
    purchaseDate: dateOnly(row.purchaseDate),
    currency: row.currency,
    vendor: row.vendor,
    invoiceRef: row.invoiceRef,
    warrantyEnd: dateOnly(row.warrantyEnd),
    inServiceDate: dateOnly(row.inServiceDate),
    usefulLifeMonthsOverride: row.usefulLifeMonthsOverride,
    usefulLifeMonths: effectiveLife(row),
    statusChangedAt: row.statusChangedAt.toISOString(),
    labelPrintedAt: row.labelPrintedAt?.toISOString() ?? null,
    labelPrintCount: row.labelPrintCount,
    needsLabel: row.labelPrintedAt === null,
    notes: row.notes,
    customFields: (row.customFields ?? {}) as Record<string, unknown>,
    version: row.version,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    costMasked: !o.cost,
    purchaseCost: o.cost ? money(row.purchaseCost) : null,
    taxAmount: o.cost ? money(row.taxAmount) : null,
    salvageValue: o.cost ? money(row.salvageValue) : null,
    bookValue: dep ? money(dep.bookValue) : null,
    accumulatedDepreciation: dep ? money(dep.accumulated) : null,
  } as Record<string, unknown>;
  if (o.repair && dep) {
    const r = repairOrReplace(o.repair.totalRepairCost, dep.bookValue, o.repair.ratio, dep.pastUsefulLife);
    view.repairOrReplace = { ...r, totalRepairCost: money(o.repair.totalRepairCost), ratio: o.repair.ratio };
  } else if (o.repair) {
    // Without cost rights only the verdict is shown, never the amounts.
    const dep2 = depreciationOf(row, o.now);
    const r = repairOrReplace(o.repair.totalRepairCost, dep2.bookValue, o.repair.ratio, dep2.pastUsefulLife);
    view.repairOrReplace = { recommend: r.recommend, reasons: r.reasons };
  }
  return view;
}

/** Audit snapshot of the fields an update can change (cost fields included; the audit log is financially restricted). */
export function snapshot(row: AssetRow): Record<string, unknown> {
  return {
    serial: row.serial,
    condition: row.condition,
    purchaseDate: dateOnly(row.purchaseDate),
    purchaseCost: money(row.purchaseCost),
    taxAmount: money(row.taxAmount),
    salvageValue: money(row.salvageValue),
    currency: row.currency,
    vendorId: row.vendorId,
    invoiceRef: row.invoiceRef,
    warrantyEnd: dateOnly(row.warrantyEnd),
    inServiceDate: dateOnly(row.inServiceDate),
    usefulLifeMonthsOverride: row.usefulLifeMonthsOverride,
    isLoanPool: row.isLoanPool,
    notes: row.notes,
    customFields: row.customFields,
  };
}
