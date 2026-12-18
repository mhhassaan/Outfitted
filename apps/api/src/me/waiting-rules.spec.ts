import { ageDaysOf, byAge, daysUntil, isOverdue, waitingItem } from './waiting-rules';
import type { WaitingContext } from './waiting.types';

const ctx = (now: string): WaitingContext => ({
  principal: { userId: 'u1', name: 'U', sessionId: null, permissions: new Set() },
  now: new Date(now),
  calendar: { weekend: ['SAT', 'SUN'], holidays: [] },
  escalationDays: 4,
});

describe('waiting rules', () => {
  it('counts working days only', () => {
    // Friday 2026-01-02 to Wednesday 2026-01-07: Mon, Tue, Wed
    expect(ageDaysOf(new Date('2026-01-02T05:00:00Z'), ctx('2026-01-07T08:00:00Z'))).toBe(3);
  });

  it('highlights at the escalation threshold, not before', () => {
    expect(isOverdue(3, 4)).toBe(false);
    expect(isOverdue(4, 4)).toBe(true);
  });

  it('builds an item with age and highlight', () => {
    const c = ctx('2026-01-09T08:00:00Z');
    const old = waitingItem(c, { kind: 'approvals', id: 'a', label: 'x', since: new Date('2026-01-01T08:00:00Z') });
    const fresh = waitingItem(c, { kind: 'approvals', id: 'b', label: 'y', since: new Date('2026-01-08T08:00:00Z') });
    expect(old.overdue).toBe(true);
    expect(fresh.overdue).toBe(false);
    expect(fresh.ageDays).toBe(1);
  });

  it('an escalated step is always highlighted', () => {
    const c = ctx('2026-01-09T08:00:00Z');
    expect(waitingItem(c, { kind: 'approvals', id: 'a', label: 'x', since: new Date('2026-01-09T07:00:00Z'), escalated: true })).toMatchObject({ overdue: true, escalated: true });
  });

  it('sorts the longest wait first', () => {
    const c = ctx('2026-01-09T08:00:00Z');
    const a = waitingItem(c, { kind: 'approvals', id: 'a', label: 'a', since: new Date('2026-01-05T08:00:00Z') });
    const b = waitingItem(c, { kind: 'approvals', id: 'b', label: 'b', since: new Date('2026-01-02T08:00:00Z') });
    expect([a, b].sort(byAge).map((i) => i.id)).toEqual(['b', 'a']);
  });

  it('counts calendar days to a date', () => {
    expect(daysUntil('2026-01-01', '2026-01-31')).toBe(30);
    expect(daysUntil('2026-01-10', '2026-01-08')).toBe(-2);
  });
});
