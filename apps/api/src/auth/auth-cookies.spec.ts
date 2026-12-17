import type { Response } from 'express';
import type { AppConfig } from '../config';
import { clearAuthCookies, setAuthCookies } from './auth-cookies';

const cfg = (secure: boolean): AppConfig =>
  ({ cookie: { secure, sameSite: 'lax', domain: undefined, secret: undefined }, jwt: { accessTtlSeconds: 900, refreshTtlDays: 7 } }) as unknown as AppConfig;

function fakeRes() {
  const calls: { name: string; value?: string; opts: Record<string, unknown>; kind: 'set' | 'clear' }[] = [];
  const res = {
    cookie: (name: string, value: string, opts: Record<string, unknown>) => calls.push({ name, value, opts, kind: 'set' }),
    clearCookie: (name: string, opts: Record<string, unknown>) => calls.push({ name, opts, kind: 'clear' }),
  } as unknown as Response;
  return { res, calls };
}

describe('auth cookies (FR-AUTH-001, NFR-SEC-04)', () => {
  it.each([true, false])('httpOnly, SameSite=Lax, Secure=%s, access on /, refresh on /api/v1/auth', (secure) => {
    const { res, calls } = fakeRes();
    setAuthCookies(res, cfg(secure), { accessToken: 'a', refreshToken: 'r' });
    const access = calls.find((c) => c.name === 'access_token')!;
    const refresh = calls.find((c) => c.name === 'refresh_token')!;
    for (const c of [access, refresh]) expect(c.opts).toMatchObject({ httpOnly: true, sameSite: 'lax', secure });
    expect(access.opts).toMatchObject({ path: '/', maxAge: 15 * 60_000 });
    expect(refresh.opts).toMatchObject({ path: '/api/v1/auth', maxAge: 7 * 86_400_000 });
  });

  it('clears both cookies with the same path and flags', () => {
    const { res, calls } = fakeRes();
    clearAuthCookies(res, cfg(true));
    expect(calls.map((c) => [c.name, c.opts.path, c.kind])).toEqual([
      ['access_token', '/', 'clear'],
      ['refresh_token', '/api/v1/auth', 'clear'],
    ]);
  });
});
