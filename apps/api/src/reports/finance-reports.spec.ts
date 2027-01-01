import { isSpendOnly } from './finance-reports';

describe('R23 default', () => {
  it('shows spend only unless a status or open commitments are asked for', () => {
    expect(isSpendOnly(undefined, undefined)).toBe(true);
    expect(isSpendOnly(undefined, 'false')).toBe(true);
    expect(isSpendOnly(undefined, 'true')).toBe(false);
    expect(isSpendOnly('REJECTED', undefined)).toBe(false);
  });
});
