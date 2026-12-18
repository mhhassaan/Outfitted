import { workingDaysBetween } from '../approvals/working-days';
import type { WaitingContext, WaitingItem, WaitingKey } from './waiting.types';

/** Working days an item has waited since `since` (never negative). */
export function ageDaysOf(since: Date, ctx: Pick<WaitingContext, 'now' | 'calendar'>): number {
  return workingDaysBetween(since, ctx.now, ctx.calendar);
}

/** True when the wait reached the escalation threshold (BR-012): the item is highlighted. */
export function isOverdue(ageDays: number, escalationDays: number): boolean {
  return ageDays >= escalationDays;
}

/** Builds an item that waits since a moment, with its age and highlight. */
export function waitingItem(
  ctx: WaitingContext,
  p: { kind: WaitingKey; id: string; label: string; detail?: string | null; href?: string | null; since: Date; escalated?: boolean; forceOverdue?: boolean },
): WaitingItem {
  const ageDays = ageDaysOf(p.since, ctx);
  return {
    id: p.id,
    kind: p.kind,
    label: p.label,
    detail: p.detail ?? null,
    href: p.href ?? null,
    since: p.since.toISOString(),
    ageDays,
    overdue: !!p.escalated || !!p.forceOverdue || isOverdue(ageDays, ctx.escalationDays),
    escalated: !!p.escalated,
  };
}

/** Oldest first, so the longest wait leads the list; ties by id for a stable order. */
export function byAge(a: WaitingItem, b: WaitingItem): number {
  const x = a.since ?? '9999';
  const y = b.since ?? '9999';
  return x < y ? -1 : x > y ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** Whole calendar days from `today` (YYYY-MM-DD) to `date` (YYYY-MM-DD); negative when `date` is past. */
export function daysUntil(today: string, date: string): number {
  return Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
}
