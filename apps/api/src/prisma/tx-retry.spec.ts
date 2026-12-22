import { isTransientDbError, PrismaService, txRetries } from './prisma.service';

describe('txRetries', () => {
  it('is 0 unless DB_TX_RETRIES is a positive whole number, and never more than 10', () => {
    expect(txRetries({})).toBe(0);
    expect(txRetries({ DB_TX_RETRIES: 'x' })).toBe(0);
    expect(txRetries({ DB_TX_RETRIES: '4' })).toBe(4);
    expect(txRetries({ DB_TX_RETRIES: '99' })).toBe(10);
  });
});

describe('runInTx retry', () => {
  const make = () => {
    const cls = { isActive: () => true, get: () => undefined, set: () => undefined, run: (f: () => unknown) => f() };
    const svc = new PrismaService(cls as never, { databaseUrl: 'postgresql://u:p@localhost:1/x' } as never);
    return svc as unknown as { runInTx: (fn: () => Promise<string>) => Promise<string>; runOnce: jest.Mock };
  };
  const lost = Object.assign(new Error('Transaction not found'), { code: 'P2028' });
  beforeEach(() => {
    jest.useFakeTimers();
    process.env.DB_TX_RETRIES = '2';
  });
  afterEach(() => {
    jest.useRealTimers();
    delete process.env.DB_TX_RETRIES;
  });

  it('knows which codes are a lost connection', () => {
    expect(isTransientDbError(lost)).toBe(true);
    expect(isTransientDbError({ code: 'P2002' })).toBe(false);
  });

  it('runs again after P2028 and returns the result', async () => {
    const svc = make();
    svc.runOnce = jest.fn().mockRejectedValueOnce(lost).mockResolvedValueOnce('ok');
    const p = svc.runInTx(async () => 'x');
    await jest.advanceTimersByTimeAsync(5000);
    await expect(p).resolves.toBe('ok');
    expect(svc.runOnce).toHaveBeenCalledTimes(2);
  });

  it('gives up after the set number of runs, and never retries a wrong query', async () => {
    const svc = make();
    svc.runOnce = jest.fn().mockRejectedValue(lost);
    const p = svc.runInTx(async () => 'x').catch((e) => e);
    await jest.advanceTimersByTimeAsync(20000);
    expect(await p).toBe(lost);
    expect(svc.runOnce).toHaveBeenCalledTimes(3);
    const other = make();
    other.runOnce = jest.fn().mockRejectedValue({ code: 'P2002' });
    await expect(other.runInTx(async () => 'x')).rejects.toEqual({ code: 'P2002' });
    expect(other.runOnce).toHaveBeenCalledTimes(1);
  });

  it('does not retry when DB_TX_RETRIES is not set', async () => {
    delete process.env.DB_TX_RETRIES;
    const svc = make();
    svc.runOnce = jest.fn().mockRejectedValue(lost);
    await expect(svc.runInTx(async () => 'x')).rejects.toBe(lost);
    expect(svc.runOnce).toHaveBeenCalledTimes(1);
  });
});
