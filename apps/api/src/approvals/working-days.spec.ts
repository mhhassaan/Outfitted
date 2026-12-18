import { endOfNextWorkingDay, isWorkingDay, localYmd, workingDaysBetween } from './working-days';

const cal = { weekend: ['SAT', 'SUN'], holidays: ['2026-12-25'] };

describe('working days', () => {
  it('reads the calendar date in Asia/Karachi', () => {
    expect(localYmd(new Date('2026-12-14T20:30:00Z'))).toBe('2026-12-15');
    expect(localYmd(new Date('2026-12-14T18:30:00Z'))).toBe('2026-12-14');
  });

  it('knows weekends and holidays', () => {
    expect(isWorkingDay('2026-12-18', cal)).toBe(true); // Friday
    expect(isWorkingDay('2026-12-19', cal)).toBe(false); // Saturday
    expect(isWorkingDay('2026-12-25', cal)).toBe(false);
  });

  it('counts working days after the start date up to the end date', () => {
    const mon = new Date('2026-12-14T05:00:00Z');
    expect(workingDaysBetween(mon, new Date('2026-12-14T11:00:00Z'), cal)).toBe(0);
    expect(workingDaysBetween(mon, new Date('2026-12-16T05:00:00Z'), cal)).toBe(2);
    // Friday to the next Tuesday: Monday and Tuesday count, the weekend does not.
    expect(workingDaysBetween(new Date('2026-12-18T05:00:00Z'), new Date('2026-12-22T05:00:00Z'), cal)).toBe(2);
    // A holiday does not count either.
    expect(workingDaysBetween(new Date('2026-12-24T05:00:00Z'), new Date('2026-12-28T05:00:00Z'), cal)).toBe(1);
    expect(workingDaysBetween(new Date('2026-12-20T05:00:00Z'), new Date('2026-12-14T05:00:00Z'), cal)).toBe(0);
  });

  it('finds the end of the next working day', () => {
    const end = endOfNextWorkingDay(new Date('2026-12-18T07:00:00Z'), cal); // Friday -> Monday 21st
    expect(localYmd(end)).toBe('2026-12-21');
    expect(end.toISOString()).toBe('2026-12-21T18:59:59.999Z');
  });
});
