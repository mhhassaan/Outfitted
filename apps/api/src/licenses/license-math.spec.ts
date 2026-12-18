import { addDays, annualCostPkr, daysBetween, daysUnused, licenseCost, needsApproval, noticeStatus, renewalLead, rollForward, unusedSeatCostPkr, usageDate } from './license-math';

const base = { licenseType: 'PER_SEAT' as const, billingCycle: 'MONTHLY' as const, seatsBought: 10, costPerSeat: '100.00', currency: 'USD', exchangeRateToPkr: '280.000000' };

describe('license cost (BR-106, BR-107)', () => {
  it('MONTHLY is the seat price as is, converted with the stored rate', () => {
    const c = licenseCost(base);
    expect(c.monthlySeatCost).toBe('100.00');
    expect(c.monthlyCost).toBe('1000.00');
    expect(c.annualCost).toBe('12000.00');
    expect(c.monthlyCostPkr).toBe('280000.00');
    expect(c.annualCostPkr).toBe('3360000.00');
  });

  it('YEARLY is divided by 12 per month and costs the full price per year', () => {
    const c = licenseCost({ ...base, billingCycle: 'YEARLY', costPerSeat: '85.00', seatsBought: 100 });
    expect(c.monthlySeatCost).toBe('7.08');
    expect(c.annualCost).toBe('8500.00');
    expect(c.annualCostPkr).toBe('2380000.00');
    expect(c.monthlyCostPkr).toBe('198332.40');
  });

  it('ONE_TIME has no monthly cost and shows as one-off spend', () => {
    const c = licenseCost({ ...base, billingCycle: 'ONE_TIME' });
    expect(c.monthlyCost).toBe('0.00');
    expect(c.monthlySeatCost).toBe('0.00');
    expect(c.oneOffCost).toBe('1000.00');
    expect(c.oneOffCostPkr).toBe('280000.00');
  });

  it('PKR ignores the stored rate', () => {
    const c = licenseCost({ ...base, currency: 'PKR', exchangeRateToPkr: '280' });
    expect(c.monthlyCostPkr).toBe('1000.00');
  });

  it('USAGE_BASED costs the entered monthly amount, not amount times seats', () => {
    const c = licenseCost({ ...base, licenseType: 'USAGE_BASED', seatsBought: 3, costPerSeat: '40.00' });
    expect(c.monthlyCost).toBe('40.00');
    expect(c.annualCost).toBe('480.00');
    expect(unusedSeatCostPkr({ ...base, licenseType: 'USAGE_BASED', seatsBought: 3, costPerSeat: '40.00' }, 0)).toBe('0.00');
  });

  it('a USD renewal compares in PKR with the rate on the renewal against the approval amount (BR-217)', () => {
    // 150 seats x USD 36 yearly = USD 5,400; at 280 that is PKR 1,512,000, above 500,000.
    const annual = annualCostPkr({ ...base, billingCycle: 'YEARLY', seatsBought: 150, costPerSeat: '36.00' });
    expect(annual).toBe('1512000.00');
    expect(needsApproval(annual, 500000)).toBe(true);
    // The same amount in USD would be under the limit if it were not converted.
    expect(needsApproval('5400.00', 500000)).toBe(false);
  });

  it('the approval amount itself needs approval (at or above)', () => {
    expect(needsApproval('500000.00', 500000)).toBe(true);
    expect(needsApproval('499999.99', 500000)).toBe(false);
  });

  it('unused seat cost is the free seats at the monthly seat price in PKR (FR-LIC-011)', () => {
    expect(unusedSeatCostPkr({ ...base, seatsBought: 105 }, 103)).toBe('56000.00');
    expect(unusedSeatCostPkr(base, 12)).toBe('0.00');
  });
});

describe('renewal dates', () => {
  it('rolls a month and keeps the month end', () => {
    expect(rollForward('2026-01-31', 'MONTHLY')).toBe('2026-02-28');
    expect(rollForward('2028-01-31', 'MONTHLY')).toBe('2028-02-29');
    expect(rollForward('2026-12-01', 'MONTHLY')).toBe('2027-01-01');
  });
  it('rolls a year for YEARLY and ONE_TIME', () => {
    expect(rollForward('2026-12-25', 'YEARLY')).toBe('2027-12-25');
    expect(rollForward('2028-02-29', 'YEARLY')).toBe('2029-02-28');
  });
  it('counts days and adds days', () => {
    expect(daysBetween('2026-12-18', '2026-12-25')).toBe(7);
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
  });
});

describe('renewal alert leads (FR-LIC-014)', () => {
  it('fires the 30 day lead from 30 days out and the 7 day lead from 7 days out', () => {
    expect(renewalLead('2027-01-17', '2026-12-18', [30, 7])).toBe(30);
    expect(renewalLead('2027-01-17', '2027-01-01', [30, 7])).toBe(30);
    expect(renewalLead('2027-01-17', '2027-01-10', [30, 7])).toBe(7);
    expect(renewalLead('2027-01-17', '2027-01-17', [30, 7])).toBe(7);
  });
  it('is quiet before the first lead and after the date', () => {
    expect(renewalLead('2027-03-01', '2026-12-18', [30, 7])).toBeNull();
    expect(renewalLead('2026-12-01', '2026-12-18', [30, 7])).toBeNull();
  });
});

describe('seat usage and the reclaim notice state (4.5.9)', () => {
  const now = new Date('2026-12-18T09:00:00Z');
  const assignedAt = new Date('2026-06-01T09:00:00Z');
  it('uses the assigned date when the seat was never used (FR-LIC-023)', () => {
    expect(usageDate({ lastUsedAt: null, assignedAt }).toISOString()).toBe(assignedAt.toISOString());
    expect(daysUnused({ lastUsedAt: null, assignedAt }, now)).toBe(200);
    expect(daysUnused({ lastUsedAt: new Date('2026-10-04T09:00:00Z'), assignedAt }, now)).toBe(75);
  });
  it('walks NONE, NOTICE_OPEN, TASK_OPEN and REPLIED', () => {
    const t0 = new Date('2026-12-01T09:00:00Z');
    const t1 = new Date('2026-12-08T09:00:00Z');
    const none = { reclaimNoticeAt: null, reclaimRepliedAt: null, reclaimTaskAt: null };
    expect(noticeStatus(none)).toBe('NONE');
    expect(noticeStatus({ ...none, reclaimNoticeAt: t0 })).toBe('NOTICE_OPEN');
    expect(noticeStatus({ ...none, reclaimNoticeAt: t0, reclaimTaskAt: t1 })).toBe('TASK_OPEN');
    expect(noticeStatus({ ...none, reclaimNoticeAt: t0, reclaimRepliedAt: t1 })).toBe('REPLIED');
  });
  it('a reply from an earlier notice does not close a newer one', () => {
    const old = new Date('2026-10-01T09:00:00Z');
    const fresh = new Date('2026-12-01T09:00:00Z');
    expect(noticeStatus({ reclaimNoticeAt: fresh, reclaimRepliedAt: old, reclaimTaskAt: null })).toBe('NOTICE_OPEN');
  });
});
