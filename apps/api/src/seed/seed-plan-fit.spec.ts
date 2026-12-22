import { planFits, planUsers } from './seed-people';

const now = new Date('2026-12-22T00:00:00Z');

describe('planFits', () => {
  const small = planUsers('small', now);
  const full = planUsers('full', now);
  const rows = (plan: typeof small, n: number) => plan.slice(0, n).map(({ email, employeeCode }) => ({ email, employeeCode }));

  it('accepts an empty database and a partial run of the same mode', () => {
    expect(planFits(small, [])).toBe(true);
    expect(planFits(small, rows(small, 20))).toBe(true);
  });

  it('rejects users that another mode created (same employee code, other person)', () => {
    expect(planFits(full, rows(small, small.length))).toBe(false);
    expect(planFits(small, rows(full, full.length))).toBe(false);
  });
});
