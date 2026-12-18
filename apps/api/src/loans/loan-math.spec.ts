import { WorkCalendar } from '../approvals/working-days';
import { addWorkingDays, calendarDays, holdExpiry, isDueTomorrow, maxDueDate, nextLadderRung, overdueWorkingDays, queuePosition, workingDaysAfter } from './loan-math';

const cal: WorkCalendar = { weekend: ['SAT', 'SUN'], holidays: [] };
// 2026-12-21 is a Monday.

describe('working day arithmetic (BR-030)', () => {
  it('adds working days over a weekend', () => {
    expect(addWorkingDays('2026-12-21', 5, cal)).toBe('2026-12-28'); // Mon + 5 = next Mon
    expect(addWorkingDays('2026-12-25', 1, cal)).toBe('2026-12-28'); // Fri + 1 skips the weekend
    expect(addWorkingDays('2026-12-26', 1, cal)).toBe('2026-12-28'); // from a Saturday
    expect(addWorkingDays('2026-12-21', 0, cal)).toBe('2026-12-21');
  });

  it('skips holidays', () => {
    const withHoliday: WorkCalendar = { weekend: ['SAT', 'SUN'], holidays: ['2026-12-23'] };
    expect(addWorkingDays('2026-12-21', 5, withHoliday)).toBe('2026-12-29');
  });

  it('counts working days after a date, never negative', () => {
    expect(workingDaysAfter('2026-12-24', '2026-12-28', cal)).toBe(2); // Fri, Mon
    expect(workingDaysAfter('2026-12-28', '2026-12-24', cal)).toBe(0);
    expect(overdueWorkingDays('2026-12-24', '2026-12-24', cal)).toBe(0);
  });

  it('limits a requested due date to twice the loan period', () => {
    expect(maxDueDate('2026-12-21', 5, cal)).toBe('2027-01-04');
  });
});

describe('overdue ladder (FR-ASG-017, 018, BR-037 to BR-040)', () => {
  const ladder = [1, 3, 7, 14];
  it('picks the highest rung reached and not yet done', () => {
    expect(nextLadderRung(ladder, 0, 0)).toBeNull();
    expect(nextLadderRung(ladder, 1, 0)).toEqual({ rung: 1, index: 0 });
    expect(nextLadderRung(ladder, 2, 1)).toBeNull();
    expect(nextLadderRung(ladder, 3, 1)).toEqual({ rung: 3, index: 1 });
    expect(nextLadderRung(ladder, 7, 3)).toEqual({ rung: 7, index: 2 });
    expect(nextLadderRung(ladder, 14, 7)).toEqual({ rung: 14, index: 3 });
  });
  it('is idempotent: a rung already actioned is never repeated', () => {
    expect(nextLadderRung(ladder, 14, 14)).toBeNull();
    expect(nextLadderRung(ladder, 20, 14)).toBeNull();
  });
  it('catches up after a missed run with the highest rung reached', () => {
    expect(nextLadderRung(ladder, 8, 0)).toEqual({ rung: 7, index: 2 });
  });
  it('counts +1 +3 +7 +14 in working days across a weekend and a holiday', () => {
    const c: WorkCalendar = { weekend: ['SAT', 'SUN'], holidays: ['2026-12-29'] };
    const due = '2026-12-24'; // Thursday
    const days = (d: string) => overdueWorkingDays(due, d, c);
    expect(days('2026-12-25')).toBe(1); // Fri
    expect(days('2026-12-27')).toBe(1); // Sun adds nothing
    expect(days('2026-12-30')).toBe(3); // Fri, Mon, (Tue holiday skipped) Wed
    expect(days('2027-01-05')).toBe(7);
    expect(days('2027-01-14')).toBe(14);
    expect(days('2027-01-13')).toBe(13);
  });
});

describe('due reminder (FR-NTF-008)', () => {
  it('is due tomorrow when exactly one working day away', () => {
    expect(isDueTomorrow('2026-12-22', '2026-12-21', cal)).toBe(true);
    expect(isDueTomorrow('2026-12-28', '2026-12-25', cal)).toBe(true); // Friday before a Monday due date
    expect(isDueTomorrow('2026-12-23', '2026-12-21', cal)).toBe(false);
    expect(isDueTomorrow('2026-12-21', '2026-12-21', cal)).toBe(false);
  });
});

describe('hold and queue (BR-033, FR-ASG-013)', () => {
  it('holds an asset until the end of the second working day', () => {
    const fri = new Date('2026-12-25T05:00:00Z');
    const exp = holdExpiry(fri, 2, cal);
    expect(exp.toISOString()).toBe('2026-12-29T18:59:59.999Z'); // end of Tue 29 Dec in Karachi
  });
  it('orders the queue first come first served', () => {
    const q = [
      { id: 'b', queuedAt: new Date('2026-12-02T09:00:00Z') },
      { id: 'a', queuedAt: new Date('2026-12-01T09:00:00Z') },
      { id: 'c', queuedAt: new Date('2026-12-03T09:00:00Z') },
    ];
    expect(queuePosition(q, 'a')).toBe(1);
    expect(queuePosition(q, 'c')).toBe(3);
    expect(queuePosition(q, 'zz')).toBe(0);
  });
});

describe('calendar days (FR-ASG-048)', () => {
  it('counts loans and holds against the pool size', () => {
    const days = calendarDays('2026-12-21', '2026-12-23', 3, [
      { from: '2026-12-20', to: '2026-12-22', kind: 'LOAN' },
      { from: '2026-12-22', to: '2026-12-24', kind: 'HOLD' },
      { from: '2026-12-22', to: '2026-12-22', kind: 'LOAN' },
    ]);
    expect(days.map((d) => [d.activeLoans, d.heldReservations, d.free])).toEqual([
      [1, 0, 2],
      [2, 1, 0],
      [0, 1, 2],
    ]);
  });
  it('never reports negative free', () => {
    const d = calendarDays('2026-12-21', '2026-12-21', 1, [
      { from: '2026-12-21', to: '2026-12-21', kind: 'LOAN' },
      { from: '2026-12-21', to: '2026-12-21', kind: 'HOLD' },
    ]);
    expect(d[0].free).toBe(0);
  });
});
