import type { Prisma } from '@prisma/client';
import { CostFigures, annualCostPkr, daysBetween, licenseCost, unusedSeatCostPkr } from './license-math';

export const LICENSE_INCLUDE = {
  vendor: { select: { id: true, name: true } },
  category: { select: { id: true, name: true } },
  owner: { select: { id: true, name: true, employeeCode: true } },
  costDepartment: { select: { id: true, name: true, code: true } },
} satisfies Prisma.SoftwareLicenseInclude;

export type LicenseRow = Prisma.SoftwareLicenseGetPayload<{ include: typeof LICENSE_INCLUDE }>;

export const dateOnly = (d: Date | null | undefined): string | null => (d ? d.toISOString().slice(0, 10) : null);
export const toDate = (s: string | null | undefined): Date | null => (s ? new Date(`${s}T00:00:00.000Z`) : null);

export interface ViewOptions {
  /** Company day, `YYYY-MM-DD`. */
  today: string;
  /** Caller may see money fields (UI-021). */
  cost: boolean;
  /** Current Setting fx.usdToPkr, for the "rate differs" flag (FR-LIC-027). */
  defaultRate?: number;
  pendingRenewal?: { id: string; newRenewalDate: string; status: string; annualCostPkr: string } | null;
  reclaimCandidates?: number;
  /** Caller holds licenses.read with scope OWN (an employee): no seat totals, owner, admin account, notes or renewal data. */
  own?: boolean;
}

export function costOf(r: Pick<LicenseRow, 'licenseType' | 'billingCycle' | 'seatsBought' | 'costPerSeat' | 'currency' | 'exchangeRateToPkr'>): CostFigures {
  return licenseCost({
    licenseType: r.licenseType,
    billingCycle: r.billingCycle,
    seatsBought: r.seatsBought,
    costPerSeat: r.costPerSeat.toString(),
    currency: r.currency,
    exchangeRateToPkr: r.exchangeRateToPkr.toString(),
  });
}

export function annualPkrOf(r: Parameters<typeof costOf>[0]): string {
  return annualCostPkr({
    licenseType: r.licenseType,
    billingCycle: r.billingCycle,
    seatsBought: r.seatsBought,
    costPerSeat: r.costPerSeat.toString(),
    currency: r.currency,
    exchangeRateToPkr: r.exchangeRateToPkr.toString(),
  });
}

/** The status a reader sees: ACTIVE with a passed renewal date and no auto-renew is shown EXPIRED (FR-LIC-017). */
export function effectiveStatus(r: Pick<LicenseRow, 'status' | 'autoRenew' | 'renewalDate'>, today: string): 'ACTIVE' | 'EXPIRED' {
  if (r.status === 'EXPIRED') return 'EXPIRED';
  const day = dateOnly(r.renewalDate);
  return !r.autoRenew && day !== null && day < today ? 'EXPIRED' : 'ACTIVE';
}

export function toLicenseView(r: LicenseRow, o: ViewOptions) {
  const renewal = dateOnly(r.renewalDate);
  const c = costOf(r);
  const rate = Number(r.exchangeRateToPkr);
  const out: Record<string, unknown> = {
    id: r.id,
    name: r.name,
    vendor: r.vendor,
    category: r.category,
    licenseType: r.licenseType,
    seatsBought: r.seatsBought,
    seatsAssigned: r.seatsAssigned,
    seatsFree: Math.max(r.seatsBought - r.seatsAssigned, 0),
    billingCycle: r.billingCycle,
    currency: r.currency,
    startDate: dateOnly(r.startDate),
    renewalDate: renewal,
    daysToRenewal: renewal ? daysBetween(o.today, renewal) : null,
    autoRenew: r.autoRenew,
    status: effectiveStatus(r, o.today),
    owner: r.owner,
    costDepartment: r.costDepartment,
    adminAccount: r.adminAccount,
    notes: r.notes,
    customFields: r.customFields,
    version: r.version,
    archivedAt: r.archivedAt?.toISOString() ?? null,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
    costMasked: !o.cost,
  };
  if (o.own) {
    for (const key of ['seatsBought', 'seatsAssigned', 'seatsFree', 'owner', 'costDepartment', 'adminAccount', 'notes', 'customFields']) delete out[key];
    return out;
  }
  if (o.pendingRenewal !== undefined) out.pendingRenewal = o.pendingRenewal;
  if (o.reclaimCandidates !== undefined) out.reclaimCandidates = o.reclaimCandidates;
  if (o.cost) {
    out.costPerSeat = r.costPerSeat.toFixed(2);
    out.exchangeRateToPkr = r.exchangeRateToPkr.toString();
    out.exchangeRateDate = dateOnly(r.exchangeRateDate);
    if (r.currency === 'USD' && o.defaultRate !== undefined) out.rateDiffersFromDefault = Math.abs(rate - o.defaultRate) > 1e-9;
    out.monthlySeatCost = c.monthlySeatCost;
    out.monthlyCost = c.monthlyCost;
    out.annualCost = c.annualCost;
    out.monthlyCostPkr = c.monthlyCostPkr;
    out.annualCostPkr = c.annualCostPkr;
    out.oneOffCostPkr = c.oneOffCostPkr;
    out.unusedSeatCostPkr = unusedSeatCostPkr(
      {
        licenseType: r.licenseType,
        billingCycle: r.billingCycle,
        seatsBought: r.seatsBought,
        costPerSeat: r.costPerSeat.toString(),
        currency: r.currency,
        exchangeRateToPkr: r.exchangeRateToPkr.toString(),
      },
      r.seatsAssigned,
    );
  }
  return out;
}

/** Fields written to the before/after of the audit row. */
export function licenseSnapshot(r: LicenseRow): Record<string, unknown> {
  return {
    name: r.name,
    vendorId: r.vendorId,
    categoryId: r.categoryId,
    licenseType: r.licenseType,
    seatsBought: r.seatsBought,
    seatsAssigned: r.seatsAssigned,
    costPerSeat: r.costPerSeat.toFixed(2),
    currency: r.currency,
    exchangeRateToPkr: r.exchangeRateToPkr.toString(),
    exchangeRateDate: dateOnly(r.exchangeRateDate),
    billingCycle: r.billingCycle,
    startDate: dateOnly(r.startDate),
    renewalDate: dateOnly(r.renewalDate),
    autoRenew: r.autoRenew,
    status: r.status,
    ownerId: r.ownerId,
    costDepartmentId: r.costDepartmentId,
    adminAccount: r.adminAccount,
    notes: r.notes,
    customFields: r.customFields,
    archivedAt: r.archivedAt?.toISOString() ?? null,
  };
}
