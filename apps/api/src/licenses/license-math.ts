/**
 * Pure license arithmetic (SRS FR-LIC-002, FR-LIC-011, FR-LIC-018, BR-106, BR-107). Money is computed in integer
 * hundredths so repeated runs give the same figures; results are returned as two-place decimal strings.
 */
export type BillingCycleName = 'MONTHLY' | 'YEARLY' | 'ONE_TIME';
export type LicenseTypeName = 'PER_SEAT' | 'PER_ACCOUNT' | 'USAGE_BASED' | 'SERVER';

const cents = (v: string | number): bigint => BigInt(Math.round(Number(v) * 100));
const fmt = (c: bigint): string => {
  const neg = c < 0n;
  const a = neg ? -c : c;
  return `${neg ? '-' : ''}${a / 100n}.${String(a % 100n).padStart(2, '0')}`;
};
/** Rate is stored with 6 decimals. */
const rateMicro = (rate: string | number): bigint => BigInt(Math.round(Number(rate) * 1_000_000));
const mulRate = (c: bigint, rate: string | number): bigint => {
  const p = c * rateMicro(rate);
  const half = 500_000n;
  return p >= 0n ? (p + half) / 1_000_000n : (p - half) / 1_000_000n;
};

export interface CostInput {
  licenseType: LicenseTypeName;
  billingCycle: BillingCycleName;
  seatsBought: number;
  costPerSeat: string | number;
  currency: string;
  exchangeRateToPkr: string | number;
}

export interface CostFigures {
  /** Cost of one seat per month, in the license currency (BR-107): MONTHLY as is, YEARLY divided by 12, ONE_TIME 0. */
  monthlySeatCost: string;
  /** Monthly cost of the whole license in the license currency. */
  monthlyCost: string;
  annualCost: string;
  monthlyCostPkr: string;
  annualCostPkr: string;
  /** One-off spend of a ONE_TIME license (shown as one-off, not monthly). */
  oneOffCost: string;
  oneOffCostPkr: string;
}

/**
 * USAGE_BASED licenses have no seat limit in the cost: `costPerSeat` holds the monthly usage amount entered by hand
 * (FR-LIC-020), so the license costs that amount, not amount times seats.
 */
export function licenseCost(i: CostInput): CostFigures {
  const per = cents(i.costPerSeat);
  const units = i.licenseType === 'USAGE_BASED' ? 1n : BigInt(i.seatsBought);
  const total = per * units;
  let monthlySeat = 0n;
  let monthly = 0n;
  let oneOff = 0n;
  if (i.billingCycle === 'MONTHLY') {
    monthlySeat = per;
    monthly = total;
  } else if (i.billingCycle === 'YEARLY') {
    monthlySeat = (per + 6n) / 12n;
    monthly = (total + 6n) / 12n;
  } else {
    oneOff = total;
  }
  const annual = i.billingCycle === 'MONTHLY' ? monthly * 12n : i.billingCycle === 'YEARLY' ? total : oneOff;
  const rate = i.currency === 'PKR' ? 1 : Number(i.exchangeRateToPkr);
  return {
    monthlySeatCost: fmt(monthlySeat),
    monthlyCost: fmt(monthly),
    annualCost: fmt(annual),
    monthlyCostPkr: fmt(mulRate(monthly, rate)),
    annualCostPkr: fmt(mulRate(annual, rate)),
    oneOffCost: fmt(oneOff),
    oneOffCostPkr: fmt(mulRate(oneOff, rate)),
  };
}

/** Annual cost in PKR of a renewal (FR-LIC-016), the figure compared with `license.renewalApprovalAmount`. */
export function annualCostPkr(i: CostInput): string {
  return licenseCost(i).annualCostPkr;
}

export function needsApproval(annualPkr: string, limit: number): boolean {
  return cents(annualPkr) >= cents(limit);
}

/** Monthly cost in PKR of the seats bought but not assigned (FR-LIC-011 "unused seat cost", BR-108). */
export function unusedSeatCostPkr(i: CostInput, seatsAssigned: number): string {
  if (i.licenseType === 'USAGE_BASED') return '0.00';
  const free = Math.max(i.seatsBought - seatsAssigned, 0);
  const seat = cents(licenseCost(i).monthlySeatCost);
  const rate = i.currency === 'PKR' ? 1 : Number(i.exchangeRateToPkr);
  return fmt(mulRate(seat, rate) * BigInt(free));
}

/** Adds one billing cycle to a `YYYY-MM-DD` date (month end kept: 31 Jan plus a month is 28 or 29 Feb). ONE_TIME adds a year. */
export function rollForward(date: string, cycle: BillingCycleName): string {
  const [y, m, d] = date.split('-').map(Number);
  const addMonths = cycle === 'MONTHLY' ? 1 : 12;
  const total = y * 12 + (m - 1) + addMonths;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  const last = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
  return `${ny}-${String(nm).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
}

export function daysBetween(fromDay: string, toDay: string): number {
  return Math.round((Date.parse(`${toDay}T00:00:00Z`) - Date.parse(`${fromDay}T00:00:00Z`)) / 86_400_000);
}

export function addDays(day: string, n: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
}

/** Usage date of a seat: `lastUsedAt`, or the assigned date when never used (FR-LIC-023). */
export function usageDate(seat: { lastUsedAt: Date | null; assignedAt: Date }): Date {
  return seat.lastUsedAt ?? seat.assignedAt;
}

export function daysUnused(seat: { lastUsedAt: Date | null; assignedAt: Date }, now: Date): number {
  return Math.max(Math.floor((now.getTime() - usageDate(seat).getTime()) / 86_400_000), 0);
}

export type NoticeStatus = 'NONE' | 'NOTICE_OPEN' | 'REPLIED' | 'TASK_OPEN';

/** State of the reclaim workflow of one open seat (4.5.9). A reply or a task closes the notice. */
export function noticeStatus(seat: { reclaimNoticeAt: Date | null; reclaimRepliedAt: Date | null; reclaimTaskAt: Date | null }): NoticeStatus {
  if (!seat.reclaimNoticeAt) return 'NONE';
  if (seat.reclaimTaskAt && (!seat.reclaimRepliedAt || seat.reclaimRepliedAt < seat.reclaimTaskAt)) return 'TASK_OPEN';
  if (seat.reclaimRepliedAt && seat.reclaimRepliedAt >= seat.reclaimNoticeAt) return 'REPLIED';
  return 'NOTICE_OPEN';
}

/** Renewal alert thresholds (FR-LIC-014): the lead (30 or 7 days) that applies today, or null. A lead fires once per cycle. */
export function renewalLead(renewalDay: string, today: string, leads: readonly number[]): number | null {
  const left = daysBetween(today, renewalDay);
  if (left < 0) return null;
  const sorted = [...leads].sort((a, b) => a - b);
  return sorted.find((l) => left <= l) ?? null;
}
