import {
  TICKET_TRANSITIONS,
  addDays,
  assertTicketTransition,
  autoCloseDay,
  canReopenOn,
  defaultTitle,
  isScheduleDue,
  nextDueAfter,
  reopenUntil,
  shouldAutoClose,
  ticketNumber,
  warrantyActive,
} from './ticket-math';

describe('ticket math (SRS 4.5.5, FR-MNT-006, FR-MNT-018, FR-MNT-021, FR-MNT-022)', () => {
  it('FR-MNT-006 allows only the moves of the map and returns INVALID_TRANSITION with the allowed targets otherwise', () => {
    expect(() => assertTicketTransition('OPEN', 'IN_PROGRESS')).not.toThrow();
    expect(() => assertTicketTransition('WAITING_VENDOR', 'IN_PROGRESS')).not.toThrow();
    expect(() => assertTicketTransition('IN_PROGRESS', 'RESOLVED')).not.toThrow();
    for (const [from, to] of [
      ['OPEN', 'RESOLVED'],
      ['OPEN', 'CLOSED'],
      ['RESOLVED', 'IN_PROGRESS'],
      ['CANCELLED', 'OPEN'],
      ['CLOSED', 'RESOLVED'],
    ] as const) {
      try {
        assertTicketTransition(from, to);
        throw new Error(`${from} to ${to} should be refused`);
      } catch (e) {
        expect((e as { code: string }).code).toBe('INVALID_TRANSITION');
        expect((e as { details: { allowed: string[] } }).details.allowed).toEqual([...TICKET_TRANSITIONS[from]]);
      }
    }
  });

  it('CANCELLED is terminal; RESOLVED and CLOSED can only be reopened or closed', () => {
    expect(TICKET_TRANSITIONS.CANCELLED).toEqual([]);
    expect(TICKET_TRANSITIONS.CLOSED).toEqual(['OPEN']);
    expect(TICKET_TRANSITIONS.RESOLVED).toEqual(['CLOSED', 'OPEN']);
  });

  it('BR-220 auto-closes after the configured days, once, never while a retirement recommendation is unanswered', () => {
    const resolvedAt = new Date('2026-12-01T09:00:00Z'); // 14:00 in Karachi
    expect(autoCloseDay(resolvedAt, 3)).toBe('2026-12-04');
    const base = { status: 'RESOLVED' as const, resolvedAt, recommendRetire: false, autoCloseDays: 3 };
    expect(shouldAutoClose({ ...base, asOf: '2026-12-03' })).toBe(false);
    expect(shouldAutoClose({ ...base, asOf: '2026-12-04' })).toBe(true);
    expect(shouldAutoClose({ ...base, asOf: '2026-12-04', recommendRetire: true })).toBe(false);
    expect(shouldAutoClose({ ...base, asOf: '2026-12-09', status: 'CLOSED' as never })).toBe(false);
  });

  it('FR-MNT-022 counts the reopen window from resolvedAt for RESOLVED and from closedAt for CLOSED', () => {
    const resolvedAt = new Date('2026-12-01T09:00:00Z');
    const closedAt = new Date('2026-12-04T09:00:00Z');
    expect(reopenUntil({ status: 'RESOLVED', resolvedAt, closedAt: null }, 7)).toBe('2026-12-08');
    expect(reopenUntil({ status: 'CLOSED', resolvedAt, closedAt }, 7)).toBe('2026-12-11');
    expect(reopenUntil({ status: 'OPEN', resolvedAt: null, closedAt: null }, 7)).toBeNull();
    expect(canReopenOn({ status: 'CLOSED', resolvedAt, closedAt }, 7, '2026-12-11')).toBe(true);
    expect(canReopenOn({ status: 'CLOSED', resolvedAt, closedAt }, 7, '2026-12-12')).toBe(false);
  });

  it('FR-MNT-018 sets the next due date from the completion date, and a schedule is due inside its lead days', () => {
    expect(nextDueAfter('2026-12-10', 90)).toBe('2027-03-10');
    expect(isScheduleDue('2027-01-10', 3, '2027-01-06')).toBe(false);
    expect(isScheduleDue('2027-01-10', 3, '2027-01-07')).toBe(true);
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
  });

  it('formats the ticket number, the default title and the warranty flag', () => {
    expect(ticketNumber(123)).toBe('TKT-000123');
    expect(defaultTitle('Screen   flickers\nafter wake')).toBe('Screen flickers after wake');
    expect(defaultTitle('x'.repeat(400))).toHaveLength(150);
    expect(warrantyActive('2026-12-18', '2026-12-18')).toBe(true);
    expect(warrantyActive('2026-12-17', '2026-12-18')).toBe(false);
    expect(warrantyActive(null, '2026-12-18')).toBe(false);
  });
});
