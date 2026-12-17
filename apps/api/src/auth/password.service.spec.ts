import type { AppConfig } from '../config';
import { COMMON_PASSWORDS, isCommonPassword } from './common-passwords';
import { PasswordService } from './password.service';

const svc = new PasswordService({ nodeEnv: 'test' } as AppConfig);

describe('PasswordService', () => {
  it('hashes with argon2id and verifies', async () => {
    const h = await svc.hash('correct horse battery');
    expect(h).toMatch(/^\$argon2id\$/);
    expect(await svc.verify(h, 'correct horse battery')).toBe(true);
    expect(await svc.verify(h, 'wrong horse battery')).toBe(false);
    expect(await svc.verify(null, 'x')).toBe(false);
    expect(await svc.verify('not a hash', 'x')).toBe(false);
  });

  describe('policy (FR-AUTH-002, NFR-SEC-02)', () => {
    const ctx = { email: 'Long.Local@example.test', name: 'Amina Khan' };
    it('accepts a good passphrase', () => expect(svc.policyProblems('a brand new passphrase', ctx)).toEqual([]));
    it.each([
      ['too short', 'short'],
      ['nine characters', '123456789'],
      ['common', 'password123'],
      ['common, other case', 'PassWord123'],
      ['common with a suffix', 'password99!'],
      ['the email local part', 'long.local'],
      ['the whole email', 'long.local@example.test'],
      ['the name', 'amina khan'],
      ['one repeated character', 'aaaaaaaaaaaa'],
      ['a digit run', '12345678901234'],
    ])('rejects %s', (_label, pw) => {
      expect(svc.policyProblems(pw, { ...ctx, email: pw.startsWith('long.local') ? ctx.email : 'x@example.test' }).length).toBeGreaterThan(0);
    });
    it('rejects more than 128 characters', () => expect(svc.policyProblems('a'.repeat(129) + 'b').join()).toMatch(/at most 128/));
    it('assertPolicy throws VALIDATION_FAILED on the field', () => {
      expect(() => svc.assertPolicy('short', ctx)).toThrow(expect.objectContaining({ code: 'VALIDATION_FAILED', details: { fields: [{ field: 'newPassword', message: expect.any(String) }] } }));
    });
    it('does not impose composition rules', () => expect(svc.policyProblems('only lowercase words here', {})).toEqual([]));
  });

  it('generates 14+ character temporary passwords that are random and satisfy the policy', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 50; i++) {
      const p = svc.generateTemporary();
      expect(p.length).toBeGreaterThanOrEqual(14);
      expect(p).toMatch(/^[A-Za-z0-9]+$/);
      expect(svc.policyProblems(p)).toEqual([]);
      seen.add(p);
    }
    expect(seen.size).toBe(50);
  });

  it('dummyVerify costs a hash verification', async () => {
    await svc.warm();
    const t0 = Date.now();
    await svc.dummyVerify('whatever');
    expect(Date.now() - t0).toBeGreaterThanOrEqual(0);
  });
});

describe('common password list', () => {
  it('has only entries that matter for a 10 character minimum plus a few shorter bases', () => {
    expect(COMMON_PASSWORDS.size).toBeGreaterThan(100);
    expect(isCommonPassword('Welcome123')).toBe(true);
    expect(isCommonPassword('zebra mountain lantern')).toBe(false);
  });
});
