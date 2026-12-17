import { ClockService, toAuditIso } from './clock.service';
import { serializeBigInt } from '../prisma/bigint.interceptor';

describe('ClockService', () => {
  it('returns the real time by default and an ISO string with 3 decimals', () => {
    const c = new ClockService();
    expect(Math.abs(c.now().getTime() - Date.now())).toBeLessThan(1000);
    expect(c.nowIso()).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  });
  it('supports an explicit clock for a scope and a frozen clock', async () => {
    const c = new ClockService();
    const at = new Date('2026-01-05T09:00:00.000Z');
    await c.runAt(at, async () => {
      await Promise.resolve();
      expect(c.nowIso()).toBe('2026-01-05T09:00:00.000Z');
    });
    expect(c.now().getUTCFullYear()).not.toBe(2026 - 10);
    c.freeze(at);
    expect(c.nowIso()).toBe('2026-01-05T09:00:00.000Z');
    c.unfreeze();
    expect(c.nowIso()).not.toBe('2026-01-05T09:00:00.000Z');
  });
  it('toAuditIso rejects an invalid date', () => {
    expect(() => toAuditIso(new Date('x'))).toThrow(RangeError);
  });
});

describe('bigint serialiser', () => {
  it('turns bigint into strings, deeply, and leaves Date and toJSON objects', () => {
    const d = new Date('2026-01-01T00:00:00Z');
    const dec = { toJSON: () => '1.50' };
    expect(serializeBigInt({ s: 5n, a: [{ n: 10n }], d, dec, x: null })).toEqual({ s: '5', a: [{ n: '10' }], d, dec, x: null });
    expect(JSON.stringify(serializeBigInt({ s: 12345678901234567890n }))).toBe('{"s":"12345678901234567890"}');
  });
});
