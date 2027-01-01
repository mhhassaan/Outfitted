import { allowAsOf, backDatedCloses, jobName, monthEnd, names, nextRun, validateAsOf } from './catalogue';

describe('Karachi job calendar', () => {
  it('resolves local weekdays and month ends across leap years', () => {
    expect(nextRun('low-stock', new Date('2026-12-18T03:00:01Z')).toISOString()).toBe('2026-12-21T03:00:00.000Z');
    expect(nextRun('monthly-depreciation', new Date('2028-02-01')).toISOString()).toBe('2028-02-29T18:50:00.000Z');
    expect(nextRun('year-end-snapshot', new Date('2026-06-29')).toISOString()).toBe('2026-06-30T18:55:00.000Z');
    expect(monthEnd('2026-02-28')).toBe(true);
    expect(monthEnd('2026-04-29')).toBe(false);
  });
  it('rejects unknown names, impossible calendar dates and destructive overrides', () => {
    expect(names).toHaveLength(27);
    expect(() => jobName('constructor')).toThrow();
    const demo = { nodeEnv: 'demo', demoMode: true } as const;
    expect(() => validateAsOf('low-stock', demo, '2026-02-29')).toThrow();
    for (const name of names) expect(allowAsOf(name, { nodeEnv: 'production', demoMode: false })).toBe(backDatedCloses.has(name));
    for (const name of ['anonymise-leavers', 'token-cleanup', 'audit-purge', 'notification-purge', 'import-cleanup', 'loan-ladder'] as const)
      expect(() => validateAsOf(name, demo, '2026-01-01')).toThrow();
  });
});
