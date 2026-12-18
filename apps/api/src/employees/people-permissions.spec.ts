import { addDays, dateOnly, localDate, toDate } from './people-permissions';

describe('date helpers of the people slice', () => {
  it('reads the calendar date in the company time zone (Asia/Karachi is UTC+5)', () => {
    expect(localDate(new Date('2026-03-01T19:30:00Z'), 'Asia/Karachi')).toBe('2026-03-02');
    expect(localDate(new Date('2026-03-01T18:59:59Z'), 'Asia/Karachi')).toBe('2026-03-01');
  });

  it('round-trips date-only values and adds days across a month end', () => {
    expect(dateOnly(toDate('2026-01-31'))).toBe('2026-01-31');
    expect(dateOnly(addDays(toDate('2026-01-31') as Date, 1))).toBe('2026-02-01');
    expect(dateOnly(null)).toBeNull();
    expect(toDate(undefined)).toBeNull();
  });
});
