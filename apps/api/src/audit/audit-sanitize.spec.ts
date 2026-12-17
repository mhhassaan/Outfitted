import { maskEmail, maskName, sanitizeForAudit } from './audit-sanitize';

describe('audit sanitising', () => {
  it('strips passwords, hashes, tokens and attachment keys at any depth', () => {
    const out = sanitizeForAudit({
      id: 'a',
      password: 'x',
      passwordHash: 'x',
      resetToken: 'x',
      refreshTokenHash: 'x',
      storageKey: 'x',
      nested: { apiKey: 'x', secret: 'x', keep: 1, list: [{ token: 'x', ok: true }] },
    });
    expect(out).toEqual({ id: 'a', nested: { keep: 1, list: [{ ok: true }] } });
  });

  it('keeps file and email digests that are evidence, not credentials', () => {
    expect(sanitizeForAudit({ fileHash: 'abc', emailHash: 'def', sha256: '1' })).toEqual({ fileHash: 'abc', emailHash: 'def', sha256: '1' });
  });

  it('masks email, drops phone, masks the name of user snapshots', () => {
    const out = sanitizeForAudit({ id: 'u1', employeeCode: 'E1', name: 'Ayesha Khan', email: 'ayesha@outfitted.test', phone: '0300', jobTitle: 'Engineer' });
    expect(out).toEqual({ id: 'u1', employeeCode: 'E1', name: 'A. K.', email: 'a***@outfitted.test', jobTitle: 'Engineer' });
  });

  it('leaves the name of non-user records alone', () => {
    expect(sanitizeForAudit({ name: 'Finance Department', code: 'FIN' })).toEqual({ name: 'Finance Department', code: 'FIN' });
  });

  it('turns bigint, Date and undefined into plain JSON and survives cycles', () => {
    const a: Record<string, unknown> = { n: 10n, d: new Date('2026-01-01T00:00:00.000Z'), u: undefined };
    a.self = a;
    const out = sanitizeForAudit(a) as Record<string, unknown>;
    expect(out.n).toBe('10');
    expect(out.d).toBe('2026-01-01T00:00:00.000Z');
    expect('u' in out).toBe(false);
    expect(out.self).toBe('[truncated]');
    expect(() => JSON.stringify(out)).not.toThrow();
  });

  it('removes NUL characters and lone surrogates that jsonb rejects', () => {
    expect(sanitizeForAudit({ s: 'a\u0000b\uD800c' })).toEqual({ s: 'ab\uFFFDc' });
  });

  it('mask helpers', () => {
    expect(maskEmail('bob@x.test')).toBe('b***@x.test');
    expect(maskEmail('nonsense')).toBe('***');
    expect(maskName('mary jane watson')).toBe('M. J. W.');
  });
});
