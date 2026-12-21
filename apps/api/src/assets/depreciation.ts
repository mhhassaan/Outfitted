import { Prisma } from '@prisma/client';

type Dec = Prisma.Decimal;
const D = (v: Prisma.Decimal.Value): Dec => new Prisma.Decimal(v);
const HALF_UP = Prisma.Decimal.ROUND_HALF_UP;

/** Half-up rounding to 2 places (FR-AST-010). */
export function round2(v: Prisma.Decimal.Value): Dec {
  return D(v).toDecimalPlaces(2, HALF_UP);
}

/** Decimal string with exactly two places, the API money format (SRS 5.2.1 Money). */
export function money(v: Prisma.Decimal.Value | null | undefined): string | null {
  return v === null || v === undefined ? null : round2(v).toFixed(2);
}

/** The cut-off day of BR-120: an in-service date on or before it counts its own month as month 1. */
export const HALF_MONTH_DAY = 15;

/** A calendar month as year * 12 + zero-based month, in UTC (dates are stored as `date`, so UTC is the date itself). */
const monthIndex = (d: Date): number => d.getUTCFullYear() * 12 + d.getUTCMonth();

/** Index of the first counted month (month 1) for an in-service date (BR-120, FR-AST-009). */
export function firstCountedMonth(inService: Date): number {
  return monthIndex(inService) + (inService.getUTCDate() <= HALF_MONTH_DAY ? 0 : 1);
}

/**
 * Whole in-service months up to and including the month of `asOf` (BR-120). Month 1 is the in-service month when
 * the date is on or before the 15th, otherwise the next month. Never negative. An asset with no in-service date
 * (ORDERED, not in service) has 0 months (BR-124).
 */
export function monthsInService(inService: Date | null | undefined, asOf: Date): number {
  if (!inService || asOf < inService) return 0;
  return Math.max(0, monthIndex(asOf) - firstCountedMonth(inService) + 1);
}

export interface DepreciationInput {
  purchaseCost: Prisma.Decimal.Value;
  salvageValue: Prisma.Decimal.Value;
  usefulLifeMonths: number | null;
  inServiceDate: Date | null;
  asOf: Date;
  /** LOST, RETIRED and DISPOSED stop depreciating on the date of that status (BR-124). */
  stopDate?: Date | null;
}

export interface DepreciationResult {
  method: 'STRAIGHT_LINE';
  usefulLifeMonths: number | null;
  monthsInService: number;
  salvageValue: Dec;
  monthlyCharge: Dec;
  accumulated: Dec;
  bookValue: Dec;
  pastUsefulLife: boolean;
}

/**
 * Straight-line depreciation (FR-AST-009, FR-AST-010, BR-119 to BR-121, BR-124).
 *
 *   monthly     = round_half_up((cost - salvage) / life, 2)
 *   accumulated = min(monthly * months, cost - salvage); the full amount once the life is over
 *   book value  = cost - accumulated, so never below salvage value
 *
 * All arithmetic is Decimal. With no useful life the asset does not depreciate (book value is the cost).
 */
export function computeDepreciation(i: DepreciationInput): DepreciationResult {
  const cost = round2(i.purchaseCost);
  const salvage = round2(i.salvageValue);
  const depreciable = Prisma.Decimal.max(cost.minus(salvage), D(0));
  const life = i.usefulLifeMonths && i.usefulLifeMonths > 0 ? i.usefulLifeMonths : null;
  const effective = i.stopDate && i.stopDate < i.asOf ? i.stopDate : i.asOf;
  const months = life ? monthsInService(i.inServiceDate, effective) : 0;
  const monthly = life ? round2(depreciable.div(life)) : D(0);
  let accumulated = life ? round2(Prisma.Decimal.min(monthly.times(months), depreciable)) : D(0);
  if (life && months >= life) accumulated = depreciable;
  const bookValue = Prisma.Decimal.max(cost.minus(accumulated), salvage);
  return {
    method: 'STRAIGHT_LINE',
    usefulLifeMonths: life,
    monthsInService: months,
    salvageValue: salvage,
    monthlyCharge: monthly,
    accumulated,
    bookValue,
    pastUsefulLife: life !== null && months >= life,
  };
}

export interface ScheduleRow {
  /** 1-based month number in service. */
  month: number;
  /** Calendar month the charge belongs to, `YYYY-MM`. */
  period: string;
  charge: string;
  accumulated: string;
  bookValue: string;
}

/** Month by month schedule over the whole useful life, ending at salvage value. */
export function depreciationSchedule(i: Omit<DepreciationInput, 'asOf' | 'stopDate'>): ScheduleRow[] {
  const life = i.usefulLifeMonths && i.usefulLifeMonths > 0 ? i.usefulLifeMonths : 0;
  if (!life || !i.inServiceDate) return [];
  const cost = round2(i.purchaseCost);
  const salvage = round2(i.salvageValue);
  const depreciable = Prisma.Decimal.max(cost.minus(salvage), D(0));
  const monthly = round2(depreciable.div(life));
  const start = firstCountedMonth(i.inServiceDate);
  const rows: ScheduleRow[] = [];
  let acc = D(0);
  for (let m = 1; m <= life; m++) {
    const next = m === life ? depreciable : Prisma.Decimal.min(acc.plus(monthly), depreciable);
    const charge = next.minus(acc);
    acc = next;
    const idx = start + m - 1;
    rows.push({
      month: m,
      period: `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, '0')}`,
      charge: money(charge) as string,
      accumulated: money(acc) as string,
      bookValue: money(cost.minus(acc)) as string,
    });
  }
  return rows;
}

/** Repair-or-replace test (FR-AST-025, BR-118): repair cost over `ratio` of book value, or past useful life. */
export function repairOrReplace(
  totalRepairCost: Prisma.Decimal.Value,
  bookValue: Prisma.Decimal.Value,
  ratio: number,
  pastUsefulLife: boolean,
): { recommend: boolean; reasons: ('REPAIR_COST_OVER_RATIO' | 'PAST_USEFUL_LIFE')[] } {
  const reasons: ('REPAIR_COST_OVER_RATIO' | 'PAST_USEFUL_LIFE')[] = [];
  const repairs = D(totalRepairCost);
  if (repairs.gt(0) && repairs.gt(D(bookValue).times(D(ratio)))) reasons.push('REPAIR_COST_OVER_RATIO');
  if (pastUsefulLife) reasons.push('PAST_USEFUL_LIFE');
  return { recommend: reasons.length > 0, reasons };
}
