import { financialYearOfDate, formatFinancialYear, parseFinancialYear } from './financial-year';

describe('financial year', () => {
  it('writes the SRS format and accepts the older shapes', () => {
    expect(formatFinancialYear(2025)).toBe('2025-26');
    expect(formatFinancialYear(1999)).toBe('1999-00');
    for (const text of ['2025-26', '2025-2026', '2025']) expect(parseFinancialYear(text)?.label).toBe('2025-26');
    expect(parseFinancialYear('2026')?.start.toISOString()).toBe('2026-07-01T00:00:00.000Z');
    expect(parseFinancialYear('2025-26')?.end.toISOString()).toBe('2026-06-30T00:00:00.000Z');
  });
  it('refuses ranges that are not consecutive', () => {
    for (const text of ['2025-27', '2025-2027', '25-26', '2025-6', 'abc', '']) expect(parseFinancialYear(text)).toBeNull();
  });
  it('places a date in its July to June year', () => {
    expect(financialYearOfDate(new Date('2026-06-30')).label).toBe('2025-26');
    expect(financialYearOfDate(new Date('2026-07-01')).label).toBe('2026-27');
  });
});
