import { ApiError } from '../common/api-error';

export type TicketStatusName = 'OPEN' | 'IN_PROGRESS' | 'WAITING_VENDOR' | 'RESOLVED' | 'CLOSED' | 'CANCELLED';

/**
 * Allowed `TicketStatus` moves (SRS 4.5.5, FR-MNT-006). Reopen (RESOLVED or CLOSED back to OPEN, FR-MNT-022) and the
 * automatic close are separate actions with their own guards, so they are listed here too: the map is the one place
 * that says what can follow what.
 */
export const TICKET_TRANSITIONS: Readonly<Record<TicketStatusName, readonly TicketStatusName[]>> = {
  OPEN: ['IN_PROGRESS', 'WAITING_VENDOR', 'CANCELLED'],
  IN_PROGRESS: ['WAITING_VENDOR', 'RESOLVED', 'CANCELLED'],
  WAITING_VENDOR: ['IN_PROGRESS', 'RESOLVED', 'CANCELLED'],
  RESOLVED: ['CLOSED', 'OPEN'],
  CLOSED: ['OPEN'],
  CANCELLED: [],
};

export function isTicketTransition(from: TicketStatusName, to: TicketStatusName): boolean {
  return TICKET_TRANSITIONS[from].includes(to);
}

/** 409 INVALID_TRANSITION with the allowed targets (FR-MNT-006). */
export function assertTicketTransition(from: TicketStatusName, to: TicketStatusName, ticketId?: string): void {
  if (isTicketTransition(from, to)) return;
  throw new ApiError('INVALID_TRANSITION', `A ticket cannot change from ${from} to ${to}`, { from, to, allowed: [...TICKET_TRANSITIONS[from]] }).withDenied({
    action: 'ticket.status.change.denied',
    entityType: 'ticket',
    entityId: ticketId ?? null,
    input: { from, to },
  });
}

const DAY = 86_400_000;

/** Calendar day of `d` in the company time zone, `YYYY-MM-DD`. */
export function dayOf(d: Date, timeZone = 'Asia/Karachi'): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

/** `YYYY-MM-DD` plus whole days. */
export function addDays(day: string, days: number): string {
  return new Date(new Date(`${day}T00:00:00Z`).getTime() + days * DAY).toISOString().slice(0, 10);
}

/** Moment a RESOLVED ticket closes by itself: `resolvedAt` day plus `ticket.autoCloseDays` (FR-MNT-021, BR-220). */
export function autoCloseDay(resolvedAt: Date, autoCloseDays: number): string {
  return addDays(dayOf(resolvedAt), autoCloseDays);
}

export interface AutoCloseInput {
  status: TicketStatusName;
  resolvedAt: Date | null;
  recommendRetire: boolean;
  asOf: string;
  autoCloseDays: number;
}

/** Closed once, not while `recommendRetire` is true and unanswered (4.5.5). A closed or cancelled ticket is skipped. */
export function shouldAutoClose(i: AutoCloseInput): boolean {
  if (i.status !== 'RESOLVED' || !i.resolvedAt || i.recommendRetire) return false;
  return autoCloseDay(i.resolvedAt, i.autoCloseDays) <= i.asOf;
}

/** Last day a ticket can be reopened: from `closedAt` for a CLOSED ticket, from `resolvedAt` for a RESOLVED one (FR-MNT-022). */
export function reopenUntil(t: { status: TicketStatusName; resolvedAt: Date | null; closedAt: Date | null }, reopenDays: number): string | null {
  const from = t.status === 'CLOSED' ? (t.closedAt ?? t.resolvedAt) : t.status === 'RESOLVED' ? t.resolvedAt : null;
  return from ? addDays(dayOf(from), reopenDays) : null;
}

export function canReopenOn(t: { status: TicketStatusName; resolvedAt: Date | null; closedAt: Date | null }, reopenDays: number, today: string): boolean {
  const until = reopenUntil(t, reopenDays);
  return until !== null && today <= until;
}

/** `TKT-000123` (SRS MaintenanceTicket.number). */
export function ticketNumber(n: number): string {
  return `TKT-${String(n).padStart(6, '0')}`;
}

/** Title of a fault ticket that gave none: the first 150 characters of the description (SRS 5.2 POST /tickets). */
export function defaultTitle(description: string): string {
  const flat = description.replace(/\s+/g, ' ').trim();
  return flat.length <= 150 ? flat : flat.slice(0, 150);
}

/** The next due date after a preventive ticket is completed: completion day plus the interval (FR-MNT-018). */
export function nextDueAfter(completedOn: string, intervalDays: number): string {
  return addDays(completedOn, intervalDays);
}

/** A schedule raises its tickets once the due date is within `leadDays` (SRS MaintenanceSchedule.leadDays). */
export function isScheduleDue(nextDueDate: string, leadDays: number, asOf: string): boolean {
  return addDays(nextDueDate, -leadDays) <= asOf;
}

/** Warranty is active when its end date is today or later. */
export function warrantyActive(warrantyEnd: string | null, today: string): boolean {
  return warrantyEnd !== null && warrantyEnd >= today;
}
