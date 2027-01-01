import { bucket, recentWeeks, weekStartOf } from './dashboard-trends';

describe('dashboard trends', () => {
  it('starts a week on Monday', () => {
    expect(weekStartOf(new Date('2026-12-24T10:00:00Z'))).toBe('2026-12-21'); // Thursday
    expect(weekStartOf(new Date('2026-12-21T00:00:00Z'))).toBe('2026-12-21'); // Monday
    expect(weekStartOf(new Date('2026-12-27T23:59:00Z'))).toBe('2026-12-21'); // Sunday
  });

  it('lists the last eight weeks, oldest first, ending with the current week', () => {
    const weeks = recentWeeks(new Date('2026-12-24T10:00:00Z'));
    expect(weeks).toHaveLength(8);
    expect(weeks[7]).toBe('2026-12-21');
    expect(weeks[0]).toBe('2026-11-02');
  });

  it('counts events per week and ignores events outside the window or without a date', () => {
    const weeks = recentWeeks(new Date('2026-12-24T10:00:00Z'));
    const keys = [
      { key: 'opened', label: 'Opened' },
      { key: 'closed', label: 'Closed' },
    ];
    const points = bucket(weeks, keys, [
      { key: 'opened', at: new Date('2026-12-22T08:00:00Z') },
      { key: 'opened', at: '2026-12-23T08:00:00Z' },
      { key: 'closed', at: new Date('2026-11-04T08:00:00Z') },
      { key: 'closed', at: null },
      { key: 'opened', at: new Date('2026-01-01T00:00:00Z') },
      { key: 'closed', at: new Date('2026-12-22T00:00:00Z'), amount: 5 },
    ]);
    expect(points[7].values).toEqual({ opened: 2, closed: 5 });
    expect(points[0].values).toEqual({ opened: 0, closed: 1 });
    expect(points.reduce((n, p) => n + p.values.opened, 0)).toBe(2);
  });
});
