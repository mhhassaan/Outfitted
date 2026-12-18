import { assessAdjustment, dayKey, isFirstWorkingDay, isIntegerUnit, lowStockDecision, lowStockDedupeKey, monthStart, quantityProblem, toPieces, weightedAverage } from './stock-math';

describe('pack conversion (FR-STK-023)', () => {
  it('turns 2 boxes of 12 into 24 pieces at a twelfth of the box cost', () => {
    const r = toPieces({ quantity: 2, unit: 'PACK', unitCost: '600', packSize: 12 });
    expect(r.pieces.toString()).toBe('24');
    expect(r.unitCost.toString()).toBe('50');
  });
  it('keeps pieces as they are', () => {
    const r = toPieces({ quantity: 5, unit: 'PIECE', unitCost: '37.5', packSize: 12 });
    expect(r.pieces.toString()).toBe('5');
    expect(r.unitCost.toString()).toBe('37.5');
  });
  it('rounds the piece cost to four decimals and treats a pack size of 0 as 1', () => {
    expect(toPieces({ quantity: 1, unit: 'PACK', unitCost: '100', packSize: 3 }).unitCost.toString()).toBe('33.3333');
    expect(toPieces({ quantity: 3, unit: 'PACK', unitCost: '10', packSize: 0 }).pieces.toString()).toBe('3');
  });
});

describe('units and quantities', () => {
  it('counts boxes whole and kilograms with fractions', () => {
    expect(isIntegerUnit('box')).toBe(true);
    expect(isIntegerUnit('kg')).toBe(false);
    expect(quantityProblem(1.5, 'box')).toMatch(/whole/);
    expect(quantityProblem(1.5, 'kg')).toBeNull();
    expect(quantityProblem(0, 'kg')).toMatch(/greater than 0/);
    expect(quantityProblem('1.2345', 'kg')).toMatch(/3 decimals/);
  });
});

describe('weighted average cost (FR-STK-022)', () => {
  it('blends old and new stock by quantity', () => {
    expect(weightedAverage(10, 100, 10, 200).toString()).toBe('150');
    expect(weightedAverage(30, 100, 10, 200).toString()).toBe('125');
  });
  it('takes the new cost when the level is empty', () => {
    expect(weightedAverage(0, 999, 5, 42).toString()).toBe('42');
  });
  it('rounds to four decimals', () => {
    expect(weightedAverage(1, 10, 2, 10.01).toString()).toBe('10.0067');
  });
});

describe('adjustment approval limits (BR-086, FR-STK-018)', () => {
  const limits = { amount: 5000, percent: 10 };
  it('applies at once under both limits', () => {
    const a = assessAdjustment(-5, 100, 100, limits);
    expect(a.valueAmount.toString()).toBe('500');
    expect(a.percentOfLevel.toString()).toBe('5');
    expect(a.needsApproval).toBe(false);
  });
  it('is held when the value is above PKR 5,000 even though the quantity is small', () => {
    const a = assessAdjustment(-6, 1000, 1000, limits);
    expect(a.overAmount).toBe(true);
    expect(a.overPercent).toBe(false);
    expect(a.needsApproval).toBe(true);
  });
  it('is held when the quantity is above 10 percent of the level though the value is small', () => {
    const a = assessAdjustment(11, 100, 1, limits);
    expect(a.overAmount).toBe(false);
    expect(a.overPercent).toBe(true);
    expect(a.needsApproval).toBe(true);
  });
  it('treats exactly the limit as under it', () => {
    expect(assessAdjustment(-10, 100, 500, limits).needsApproval).toBe(false);
    expect(assessAdjustment(-10, 100, 500.01, limits).needsApproval).toBe(true);
  });
  it('counts a change to an empty level as 100 percent', () => {
    const a = assessAdjustment(3, 0, 1, limits);
    expect(a.percentOfLevel.toString()).toBe('100');
    expect(a.needsApproval).toBe(true);
  });
  it('uses the absolute delta', () => {
    expect(assessAdjustment(-20, 100, 1, limits).percentOfLevel.toString()).toBe('20');
  });
});

describe('low stock alert dedupe (BR-093, FR-STK-013)', () => {
  const noon = new Date('2026-12-10T07:00:00Z'); // 12:00 in Karachi
  it('notifies once when the level crosses the reorder point', () => {
    expect(lowStockDecision({ quantity: 5, reorderPoint: 5, notifiedAt: null, now: noon })).toEqual({ action: 'NOTIFY', reason: 'CROSSED' });
  });
  it('stays silent on the same day', () => {
    expect(lowStockDecision({ quantity: 3, reorderPoint: 5, notifiedAt: new Date('2026-12-10T05:00:00Z'), now: noon })).toEqual({ action: 'NONE' });
  });
  it('notifies again the next day while still low', () => {
    expect(lowStockDecision({ quantity: 3, reorderPoint: 5, notifiedAt: new Date('2026-12-09T07:00:00Z'), now: noon })).toEqual({ action: 'NOTIFY', reason: 'DAILY' });
  });
  it('clears the mark when the level is above the point again', () => {
    expect(lowStockDecision({ quantity: 6, reorderPoint: 5, notifiedAt: new Date('2026-12-09T07:00:00Z'), now: noon })).toEqual({ action: 'CLEAR' });
    expect(lowStockDecision({ quantity: 6, reorderPoint: 5, notifiedAt: null, now: noon })).toEqual({ action: 'NONE' });
  });
  it('does nothing without a reorder point', () => {
    expect(lowStockDecision({ quantity: 0, reorderPoint: null, notifiedAt: null, now: noon })).toEqual({ action: 'NONE' });
  });
  it('uses the Karachi calendar day, not UTC', () => {
    // 23:30 UTC on the 9th is 04:30 on the 10th in Karachi
    expect(dayKey(new Date('2026-12-09T23:30:00Z'))).toBe('2026-12-10');
    expect(lowStockDecision({ quantity: 1, reorderPoint: 5, notifiedAt: new Date('2026-12-09T23:30:00Z'), now: noon })).toEqual({ action: 'NONE' });
  });
  it('builds the dedupe key of SRS 5.3', () => {
    expect(lowStockDedupeKey('a', 'b', '2026-12-10')).toBe('LOW_STOCK:a:b:2026-12-10');
  });
});

describe('monthly count reminder day', () => {
  it('is the first Monday to Friday of the month', () => {
    expect(isFirstWorkingDay(new Date('2026-12-01T05:00:00Z'))).toBe(true); // Tuesday
    expect(isFirstWorkingDay(new Date('2026-12-02T05:00:00Z'))).toBe(false);
    expect(isFirstWorkingDay(new Date('2027-05-03T05:00:00Z'))).toBe(true); // 1st is a Saturday, 3rd a Monday
    expect(isFirstWorkingDay(new Date('2027-05-01T05:00:00Z'))).toBe(false);
    expect(isFirstWorkingDay(new Date('2027-05-04T05:00:00Z'))).toBe(false);
  });
  it('names the month', () => {
    expect(monthStart(new Date('2026-12-18T05:00:00Z'))).toBe('2026-12-01');
  });
});
