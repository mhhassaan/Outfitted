import { WorkCalendar, endOfLocalDay, isWorkingDay, localYmd, workingDaysBetween } from '../approvals/working-days';

/** Pure rules of the pool loans (SRS 3.5, 7.3). No database, unit tested. */

const DAY = 86_400_000;
export const LIVE_LOAN_STATUSES = ['RESERVED', 'ACTIVE', 'EXTENDED', 'OVERDUE'] as const;
/** Statuses in which the borrower holds the asset. A LOST loan pending review still counts as held (BR-040, BR-041). */
export const HELD_LOAN_STATUSES = ['ACTIVE', 'EXTENDED', 'OVERDUE'] as const;

const ymdMs = (ymd: string): number => {
  const [y, m, d] = ymd.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
};
const msYmd = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

/** Company calendar date (Asia/Karachi) of an instant. */
export const companyDay = (at: Date): string => localYmd(at);

/** The calendar date `n` working days after `ymd` (BR-030). `n` of 0 returns `ymd` itself. */
export function addWorkingDays(ymd: string, n: number, cal: WorkCalendar): string {
  let t = ymdMs(ymd);
  let left = n;
  for (let guard = 0; left > 0 && guard < 4000; guard++) {
    t += DAY;
    if (isWorkingDay(msYmd(t), cal)) left -= 1;
  }
  return msYmd(t);
}

/** Working days after `fromYmd` up to and including `toYmd`; zero when `toYmd` is not later. */
export function workingDaysAfter(fromYmd: string, toYmd: string, cal: WorkCalendar): number {
  if (toYmd <= fromYmd) return 0;
  return workingDaysBetween(new Date(`${fromYmd}T07:00:00Z`), new Date(`${toYmd}T07:00:00Z`), cal);
}

/** Working days a loan is past its due date on `todayYmd` (0 while it is not overdue). */
export const overdueWorkingDays = (dueYmd: string, todayYmd: string, cal: WorkCalendar): number => workingDaysAfter(dueYmd, todayYmd, cal);

/** The ladder rung to action now: the highest configured rung reached and not yet actioned (FR-ASG-017, 018). Null when none. */
export function nextLadderRung(ladder: readonly number[], overdueDays: number, stage: number): { rung: number; index: number } | null {
  let found: { rung: number; index: number } | null = null;
  ladder.forEach((rung, index) => {
    if (overdueDays >= rung && rung > stage) found = { rung, index };
  });
  return found;
}

/** What a rung does: the borrower, the borrower's manager, Admin, then the loss review flag (BR-037 to BR-040). */
export type LadderAction = 'BORROWER' | 'MANAGER' | 'ADMIN' | 'LOST_REVIEW';
export const LADDER_ACTIONS: readonly LadderAction[] = ['BORROWER', 'MANAGER', 'ADMIN', 'LOST_REVIEW'];

/** A loan is due-soon (LOAN_DUE) when its due date is exactly one working day after `todayYmd` (FR-NTF-008). */
export function isDueTomorrow(dueYmd: string, todayYmd: string, cal: WorkCalendar): boolean {
  return dueYmd > todayYmd && workingDaysAfter(todayYmd, dueYmd, cal) === 1;
}

/** End of the hold: the end of the company day `holdDays` working days after `from` (BR-033). */
export function holdExpiry(from: Date, holdDays: number, cal: WorkCalendar): Date {
  return endOfLocalDay(addWorkingDays(companyDay(from), holdDays, cal));
}

/** The latest due date a checkout may ask for: two loan periods from today (7.x "expected return"). */
export const maxDueDate = (todayYmd: string, periodDays: number, cal: WorkCalendar): string => addWorkingDays(todayYmd, periodDays * 2, cal);

export interface QueueEntry {
  id: string;
  queuedAt: Date;
}

/** 1-based place in a first come first served queue; 0 when the entry is not in it. */
export function queuePosition(queue: readonly QueueEntry[], id: string): number {
  const sorted = [...queue].sort((a, b) => a.queuedAt.getTime() - b.queuedAt.getTime() || a.id.localeCompare(b.id));
  const i = sorted.findIndex((q) => q.id === id);
  return i < 0 ? 0 : i + 1;
}

export interface DayCount {
  date: string;
  activeLoans: number;
  heldReservations: number;
  free: number;
}

export interface Occupancy {
  /** Inclusive start and end dates of the period the asset or hold is taken. */
  from: string;
  to: string;
  kind: 'LOAN' | 'HOLD';
}

/** Free pool items per day for the calendar: `poolSize` less the loans and holds that cover the day (FR-ASG-048). */
export function calendarDays(from: string, to: string, poolSize: number, spans: readonly Occupancy[]): DayCount[] {
  const days: DayCount[] = [];
  for (let t = ymdMs(from), end = ymdMs(to), i = 0; t <= end && i < 400; t += DAY, i++) {
    const date = msYmd(t);
    const covering = spans.filter((s) => s.from <= date && date <= s.to);
    const activeLoans = covering.filter((s) => s.kind === 'LOAN').length;
    const heldReservations = covering.filter((s) => s.kind === 'HOLD').length;
    days.push({ date, activeLoans, heldReservations, free: Math.max(poolSize - activeLoans - heldReservations, 0) });
  }
  return days;
}
