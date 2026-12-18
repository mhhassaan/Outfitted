import { Prisma } from '@prisma/client';

type Num = Prisma.Decimal | string | number;
const D = (v: Num) => new Prisma.Decimal(v);

/** Units that may hold fractions. Every other unit (pcs, pack, box, jar, ream, roll, ...) is whole numbers only (FR-STK-023). */
const FRACTIONAL_UNITS = new Set(['kg', 'g', 'l', 'ltr', 'litre', 'liter', 'ml', 'm', 'cm']);

export function isIntegerUnit(unit: string): boolean {
  return !FRACTIONAL_UNITS.has(unit.trim().toLowerCase());
}

/** True when `qty` has more than three decimals or, for an integer unit, any decimals. */
export function quantityProblem(qty: Num, unit: string): string | null {
  const q = D(qty);
  if (!q.isFinite() || q.lte(0)) return 'quantity must be greater than 0';
  if (q.decimalPlaces() > 3) return 'quantity has at most 3 decimals';
  if (isIntegerUnit(unit) && !q.isInteger()) return `${unit} is counted in whole numbers`;
  return null;
}

export interface ReceiptLine {
  quantity: Num;
  unit: 'PACK' | 'PIECE';
  /** Cost of one pack when unit is PACK, of one piece otherwise. */
  unitCost: Num;
  packSize: number;
}

/** A receipt in packs becomes pieces at the pack size and the cost per piece is the pack cost over the pack size (FR-STK-023). */
export function toPieces(line: ReceiptLine): { pieces: Prisma.Decimal; unitCost: Prisma.Decimal } {
  const size = line.unit === 'PACK' ? Math.max(1, line.packSize) : 1;
  return { pieces: D(line.quantity).mul(size), unitCost: D(line.unitCost).div(size).toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP) };
}

/** Weighted average unit cost after a receipt (FR-STK-022), four decimals. An empty level takes the new cost. */
export function weightedAverage(onHand: Num, currentAvg: Num, received: Num, receivedCost: Num): Prisma.Decimal {
  const q0 = D(onHand);
  const q1 = D(received);
  if (q0.lte(0)) return D(receivedCost).toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP);
  const total = q0.plus(q1);
  if (total.lte(0)) return D(currentAvg);
  return q0.mul(currentAvg).plus(q1.mul(receivedCost)).div(total).toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP);
}

export interface AdjustmentLimits {
  amount: Num;
  percent: Num;
}

export interface AdjustmentAssessment {
  valueAmount: Prisma.Decimal;
  percentOfLevel: Prisma.Decimal;
  overAmount: boolean;
  overPercent: boolean;
  needsApproval: boolean;
}

const MAX_PERCENT = D('99999.99');

/**
 * BR-086, FR-STK-018: an adjustment is held for approval when its value at the average cost is above the amount
 * limit or its quantity is above the percentage limit of the level. Either limit alone triggers approval. A change
 * to an empty level is 100 percent of it.
 */
export function assessAdjustment(delta: Num, level: Num, avgCost: Num, limits: AdjustmentLimits): AdjustmentAssessment {
  const abs = D(delta).abs();
  const valueAmount = abs.mul(avgCost).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
  const lvl = D(level);
  let percent = lvl.lte(0) ? D(100) : abs.div(lvl).mul(100);
  if (percent.gt(MAX_PERCENT)) percent = MAX_PERCENT;
  const percentOfLevel = percent.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
  const overAmount = valueAmount.gt(limits.amount);
  const overPercent = percent.gt(limits.percent);
  return { valueAmount, percentOfLevel, overAmount, overPercent, needsApproval: overAmount || overPercent };
}

export interface LowStockInput {
  quantity: Num;
  reorderPoint: Num | null;
  notifiedAt: Date | null;
  now: Date;
  /** Time zone of the "once a day" boundary. */
  timeZone?: string;
}

export type LowStockDecision = { action: 'NONE' } | { action: 'NOTIFY'; reason: 'CROSSED' | 'DAILY' } | { action: 'CLEAR' };

/** Calendar day of `d` in the company time zone, `YYYY-MM-DD`. */
export function dayKey(d: Date, timeZone = 'Asia/Karachi'): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

/**
 * BR-093, FR-STK-013: alert once when the level reaches or falls below the reorder point, then once a day while it
 * stays there; clear the mark when the level is above the point again.
 */
export function lowStockDecision(i: LowStockInput): LowStockDecision {
  if (i.reorderPoint === null) return i.notifiedAt ? { action: 'CLEAR' } : { action: 'NONE' };
  const low = D(i.quantity).lte(i.reorderPoint);
  if (!low) return i.notifiedAt ? { action: 'CLEAR' } : { action: 'NONE' };
  if (!i.notifiedAt) return { action: 'NOTIFY', reason: 'CROSSED' };
  return dayKey(i.notifiedAt, i.timeZone) === dayKey(i.now, i.timeZone) ? { action: 'NONE' } : { action: 'NOTIFY', reason: 'DAILY' };
}

/** `LOW_STOCK:{itemModelId}:{locationId}:{date}` (SRS 5.3). */
export function lowStockDedupeKey(itemModelId: string, locationId: string, day: string): string {
  return `LOW_STOCK:${itemModelId}:${locationId}:${day}`;
}

/** First working day (Monday to Friday) of the month of `d` in the company time zone. */
export function isFirstWorkingDay(d: Date, timeZone = 'Asia/Karachi'): boolean {
  const key = dayKey(d, timeZone);
  const [y, m, day] = key.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, day)).getUTCDay();
  if (dow === 0 || dow === 6) return false;
  for (let n = 1; n < day; n++) {
    const w = new Date(Date.UTC(y, m - 1, n)).getUTCDay();
    if (w !== 0 && w !== 6) return false;
  }
  return true;
}

/** First day of the month of `d` as `YYYY-MM-01`. */
export function monthStart(d: Date, timeZone = 'Asia/Karachi'): string {
  return `${dayKey(d, timeZone).slice(0, 7)}-01`;
}
