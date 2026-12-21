import { computeDepreciation, depreciationSchedule, firstCountedMonth, monthsInService, money, repairOrReplace, round2 } from './depreciation';

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
const base = { purchaseCost: '120000.00', salvageValue: '12000.00', usefulLifeMonths: 36 };

describe('depreciation (FR-AST-009, FR-AST-010, BR-120 to BR-124)', () => {
  describe('month count with the 15th cut-off', () => {
    it('counts the in-service month as month 1 on or before the 15th', () => {
      expect(monthsInService(d('2026-01-01'), d('2026-01-31'))).toBe(1);
      expect(monthsInService(d('2026-01-15'), d('2026-01-31'))).toBe(1);
      expect(monthsInService(d('2026-01-15'), d('2026-03-01'))).toBe(3);
    });
    it('starts the next month after the 15th', () => {
      expect(monthsInService(d('2026-01-16'), d('2026-01-31'))).toBe(0);
      expect(monthsInService(d('2026-01-16'), d('2026-02-01'))).toBe(1);
      expect(monthsInService(d('2026-01-31'), d('2026-03-10'))).toBe(2);
    });
    it('crosses year ends and never goes negative', () => {
      expect(monthsInService(d('2025-12-20'), d('2026-02-02'))).toBe(2);
      expect(monthsInService(d('2026-06-01'), d('2026-01-01'))).toBe(0);
      expect(firstCountedMonth(d('2025-12-20'))).toBe(2026 * 12);
    });
    it('does not count a month before the asset enters service', () => {
      const result = computeDepreciation({ ...base, inServiceDate: d('2026-01-15'), asOf: d('2026-01-14') });
      expect(result.monthsInService).toBe(0);
      expect(money(result.accumulated)).toBe('0.00');
      expect(money(result.bookValue)).toBe('120000.00');
    });
    it('has no months without an in-service date (ORDERED, BR-124)', () => {
      expect(monthsInService(null, d('2030-01-01'))).toBe(0);
    });
  });

  describe('straight line with Decimal and half-up rounding', () => {
    it('charges (cost - salvage) / life per month', () => {
      const r = computeDepreciation({ ...base, inServiceDate: d('2026-01-10'), asOf: d('2026-03-20') });
      expect(money(r.monthlyCharge)).toBe('3000.00');
      expect(r.monthsInService).toBe(3);
      expect(money(r.accumulated)).toBe('9000.00');
      expect(money(r.bookValue)).toBe('111000.00');
    });
    it('rounds the monthly charge half up to 2 places (50.025 becomes 50.03)', () => {
      const r = computeDepreciation({ purchaseCost: '100.05', salvageValue: '0', usefulLifeMonths: 2, inServiceDate: d('2026-01-01'), asOf: d('2026-01-31') });
      expect(money(r.monthlyCharge)).toBe('50.03');
      expect(round2('0.005').toFixed(2)).toBe('0.01');
      expect(round2('1.004').toFixed(2)).toBe('1.00');
    });
    it('never mixes floating point: 100000 over 36 months is 2777.78 and sums back to exactly the cost at the end', () => {
      const input = { purchaseCost: '100000', salvageValue: '0', usefulLifeMonths: 36, inServiceDate: d('2026-01-01') };
      expect(money(computeDepreciation({ ...input, asOf: d('2026-01-31') }).monthlyCharge)).toBe('2777.78');
      const end = computeDepreciation({ ...input, asOf: d('2029-01-01') });
      expect(money(end.accumulated)).toBe('100000.00');
      expect(money(end.bookValue)).toBe('0.00');
    });
    it('floors the book value at the salvage value and keeps it there past the useful life (BR-121)', () => {
      const r = computeDepreciation({ ...base, inServiceDate: d('2020-01-01'), asOf: d('2030-01-01') });
      expect(money(r.bookValue)).toBe('12000.00');
      expect(money(r.accumulated)).toBe('108000.00');
      expect(r.pastUsefulLife).toBe(true);
    });
    it('does not depreciate with no useful life or no in-service date', () => {
      expect(money(computeDepreciation({ ...base, usefulLifeMonths: null, inServiceDate: d('2020-01-01'), asOf: d('2026-01-01') }).bookValue)).toBe('120000.00');
      expect(money(computeDepreciation({ ...base, inServiceDate: null, asOf: d('2026-01-01') }).bookValue)).toBe('120000.00');
    });
    it('stops at the date of LOST, RETIRED or DISPOSED (BR-124)', () => {
      const stopped = computeDepreciation({ ...base, inServiceDate: d('2026-01-01'), asOf: d('2027-01-01'), stopDate: d('2026-04-10') });
      expect(stopped.monthsInService).toBe(4);
      expect(money(stopped.bookValue)).toBe('108000.00');
    });
    it('handles salvage equal to cost (nothing to depreciate)', () => {
      const r = computeDepreciation({ purchaseCost: '500', salvageValue: '500', usefulLifeMonths: 12, inServiceDate: d('2026-01-01'), asOf: d('2027-01-01') });
      expect(money(r.bookValue)).toBe('500.00');
    });
  });

  describe('schedule', () => {
    it('has one row per month, ends at salvage and adds up to cost - salvage', () => {
      const rows = depreciationSchedule({ purchaseCost: '100000', salvageValue: '1000', usefulLifeMonths: 36, inServiceDate: d('2026-01-20') });
      expect(rows).toHaveLength(36);
      expect(rows[0]).toMatchObject({ month: 1, period: '2026-02' });
      expect(rows[35].bookValue).toBe('1000.00');
      expect(rows[35].accumulated).toBe('99000.00');
      const sum = rows.reduce((a, r) => a + Number(r.charge) * 100, 0);
      expect(Math.round(sum)).toBe(9_900_000);
    });
    it('is empty without life or in-service date', () => {
      expect(depreciationSchedule({ ...base, usefulLifeMonths: null, inServiceDate: d('2026-01-01') })).toEqual([]);
      expect(depreciationSchedule({ ...base, inServiceDate: null })).toEqual([]);
    });
  });

  describe('repair or replace (FR-AST-025, BR-118)', () => {
    it('recommends above the ratio of book value', () => {
      expect(repairOrReplace('60000', '100000', 0.5, false)).toEqual({ recommend: true, reasons: ['REPAIR_COST_OVER_RATIO'] });
      expect(repairOrReplace('50000', '100000', 0.5, false).recommend).toBe(false);
    });
    it('recommends past the useful life, and reports both reasons', () => {
      expect(repairOrReplace('0', '12000', 0.5, true)).toEqual({ recommend: true, reasons: ['PAST_USEFUL_LIFE'] });
      expect(repairOrReplace('20000', '12000', 0.5, true).reasons).toEqual(['REPAIR_COST_OVER_RATIO', 'PAST_USEFUL_LIFE']);
    });
  });
});
