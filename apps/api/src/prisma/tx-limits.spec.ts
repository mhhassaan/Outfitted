import { TX_MAX_WAIT_MS, TX_TIMEOUT_MS, txLimits } from './prisma.service';

describe('txLimits', () => {
  it('keeps the 15 s defaults', () => {
    expect(txLimits({})).toEqual({ maxWait: TX_MAX_WAIT_MS, timeout: TX_TIMEOUT_MS });
  });
  it('takes DB_TX_TIMEOUT_MS and DB_TX_MAX_WAIT_MS', () => {
    expect(txLimits({ DB_TX_TIMEOUT_MS: '600000', DB_TX_MAX_WAIT_MS: '60000' })).toEqual({ maxWait: 60000, timeout: 600000 });
  });
  it('ignores junk and values under one second', () => {
    expect(txLimits({ DB_TX_TIMEOUT_MS: 'abc', DB_TX_MAX_WAIT_MS: '5' })).toEqual({ maxWait: TX_MAX_WAIT_MS, timeout: TX_TIMEOUT_MS });
  });
});
