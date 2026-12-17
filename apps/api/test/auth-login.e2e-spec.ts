import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { AuditVerifier } from '../src/audit/audit-verifier';
import { AuditService } from '../src/audit/audit.service';
import { ClockService } from '../src/common/clock.service';
import { LoginThrottleService } from '../src/auth/login-throttle.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { ADMIN_PASSWORD, client, cookieValue, createAuthApp, makeUser, resetFixtureCache, seedRbac, setCookies } from './auth-helpers';
import { ORIGIN, ownerClient, resetDatabase } from './helpers';

describe('auth: login, cookies, rate limit, lockout (integration)', () => {
  let app: INestApplication;
  let owner: PrismaClient;
  let roles: Record<string, string>;
  let throttle: LoginThrottleService;
  let clock: ClockService;

  beforeAll(async () => {
    resetDatabase();
    resetFixtureCache();
    owner = ownerClient();
    roles = await seedRbac(owner);
    app = await createAuthApp();
    throttle = app.get(LoginThrottleService);
    clock = app.get(ClockService);
  });
  afterAll(async () => {
    clock.unfreeze();
    await app.get(PrismaService).$disconnect();
    await owner.$disconnect();
    await app.close();
  });
  beforeEach(() => {
    throttle.reset();
    clock.unfreeze();
  });

  const auditCount = async (action: string) => Number((await owner.$queryRaw<{ n: bigint }[]>`SELECT COUNT(*)::bigint AS n FROM audit_logs WHERE action = ${action}`)[0].n);

  describe('success', () => {
    it('signs in, sets both cookies with the required flags and audits it', async () => {
      const u = await makeUser(owner, roles);
      const c = client(app);
      const res = await c.post('/auth/login', { email: u.email.toUpperCase(), password: u.password });
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ user: { id: u.id, email: u.email }, mustChangePassword: false });
      expect(res.body.permissions).toEqual(expect.arrayContaining([{ code: 'employees.read', scope: 'OWN' }]));
      expect(JSON.stringify(res.body)).not.toMatch(/passwordHash|password_hash|"password"/i);

      const cookies = setCookies(res);
      const access = cookies.find((x) => x.startsWith('access_token='))!;
      const refresh = cookies.find((x) => x.startsWith('refresh_token='))!;
      expect(access).toMatch(/HttpOnly/i);
      expect(access).toMatch(/SameSite=Lax/i);
      expect(access).toMatch(/Path=\//);
      expect(access).toMatch(/Max-Age=900\b/);
      expect(refresh).toMatch(/HttpOnly/i);
      expect(refresh).toMatch(/SameSite=Lax/i);
      expect(refresh).toMatch(/Path=\/api\/v1\/auth/);
      expect(refresh).toMatch(/Max-Age=604800\b/);
      expect(access).not.toMatch(/Secure/i); // NODE_ENV=test
      expect(await auditCount('auth.login.success')).toBeGreaterThan(0);

      const stored = await owner.$queryRaw<{ token_hash: string }[]>`SELECT token_hash FROM refresh_tokens WHERE user_id = ${u.id}::uuid`;
      expect(stored).toHaveLength(1);
      expect(stored[0].token_hash).toMatch(/^[0-9a-f]{64}$/);
      expect(cookieValue(res, 'refresh_token')).not.toBe(stored[0].token_hash);
      const pw = await owner.$queryRaw<{ password_hash: string }[]>`SELECT password_hash FROM users WHERE id = ${u.id}::uuid`;
      expect(pw[0].password_hash).toMatch(/^\$argon2id\$/);
    });

    it('returns only a local returnTo', async () => {
      const u = await makeUser(owner, roles);
      const a = await client(app).post('/auth/login', { email: u.email, password: u.password, returnTo: '/assets?x=1' });
      expect(a.body.returnTo).toBe('/assets?x=1');
      const b = await client(app).post('/auth/login', { email: u.email, password: u.password, returnTo: '//evil.test' });
      expect(b.body.returnTo).toBeUndefined();
    });

    it('rejects a login whose Origin is not on the allowlist (CSRF)', async () => {
      const u = await makeUser(owner, roles);
      const c = client(app);
      const res = await c.agent.post('/api/v1/auth/login').set('Origin', 'https://evil.test').send({ email: u.email, password: u.password });
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('FORBIDDEN');
    });
  });

  describe('failure is generic (FR-AUTH-003, NFR-SEC-08)', () => {
    it('answers the same for an unknown email and a wrong password, with similar timing, and audits without the password', async () => {
      const u = await makeUser(owner, roles);
      const time = async (email: string, n: number) => {
        const ts: number[] = [];
        for (let i = 0; i < n; i++) {
          const t0 = process.hrtime.bigint();
          const res = await client(app).post('/auth/login', { email, password: 'definitely-wrong-pass' }, `10.1.${i}.${n}`);
          ts.push(Number(process.hrtime.bigint() - t0) / 1e6);
          expect(res.status).toBe(401);
          expect(res.body).toMatchObject({ statusCode: 401, code: 'INVALID_CREDENTIALS', message: 'Invalid email or password' });
          expect(Object.keys(res.body.details)).toEqual(['requestId']);
        }
        return ts.sort((a, b) => a - b)[Math.floor(n / 2)];
      };
      await time(u.email, 2); // warm up
      const known = await time(u.email, 7);
      const unknown = await time('nobody-here@example.test', 7);
      expect(Math.abs(known - unknown)).toBeLessThan(100); // NFR-SEC-08
      expect(unknown).toBeGreaterThan(known / 3); // the unknown path really verifies a hash

      const audit = await app.get(PrismaService).$queryRaw<{ after: Record<string, unknown>; actor_id: string | null }[]>`SELECT "after", actor_id FROM audit_logs WHERE action = 'auth.login.failed'`;
      expect(audit.length).toBeGreaterThan(0);
      const dump = JSON.stringify(audit);
      expect(dump).not.toContain('definitely-wrong-pass');
      expect(dump).not.toContain(u.email);
      expect(audit[0].after.emailHash).toMatch(/^[0-9a-f]{64}$/);
    });

    it('refuses an INACTIVE user after a correct password, without revealing it for a wrong one', async () => {
      const u = await makeUser(owner, roles, { status: 'INACTIVE' });
      const wrong = await client(app).post('/auth/login', { email: u.email, password: 'wrong-password-123' });
      expect(wrong.status).toBe(401);
      const right = await client(app).post('/auth/login', { email: u.email, password: u.password });
      expect(right.status).toBe(403);
      expect(right.body.code).toBe('FORBIDDEN');
      expect(setCookies(right)).toHaveLength(0);
    });

    it('validates the body', async () => {
      const res = await client(app).post('/auth/login', { email: 'not-an-email', password: '' });
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('VALIDATION_FAILED');
    });
  });

  describe('rate limiting (FR-AUTH-004, NFR-SEC-06)', () => {
    it('429 after 5 failures for the same email and IP, with Retry-After; other IPs are unaffected', async () => {
      const u = await makeUser(owner, roles);
      for (let i = 0; i < 5; i++) {
        const r = await client(app).post('/auth/login', { email: u.email, password: 'wrong-password-123' }, '10.2.0.1');
        expect(r.status).toBe(401);
      }
      const blocked = await client(app).post('/auth/login', { email: u.email, password: u.password }, '10.2.0.1');
      expect(blocked.status).toBe(429);
      expect(blocked.body.code).toBe('RATE_LIMITED');
      expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
      // a stranger on another address cannot be locked out by it, and the real user can still sign in from elsewhere
      const other = await client(app).post('/auth/login', { email: u.email, password: u.password }, '10.2.0.2');
      expect(other.status).toBe(200);
    });

    it('429 after 20 failures from one IP across emails', async () => {
      for (let i = 0; i < 20; i++) {
        const r = await client(app).post('/auth/login', { email: `ghost${i}@example.test`, password: 'wrong-password-123' }, '10.3.0.1');
        expect(r.status).toBe(401);
      }
      const r = await client(app).post('/auth/login', { email: 'ghost99@example.test', password: 'x' }, '10.3.0.1');
      expect(r.status).toBe(429);
    });

    it('the window slides: a blocked pair is released after 15 minutes', async () => {
      const u = await makeUser(owner, roles);
      for (let i = 0; i < 5; i++) await client(app).post('/auth/login', { email: u.email, password: 'wrong-password-123' }, '10.4.0.1');
      expect((await client(app).post('/auth/login', { email: u.email, password: u.password }, '10.4.0.1')).status).toBe(429);
      clock.freeze(new Date(Date.now() + 16 * 60_000));
      expect((await client(app).post('/auth/login', { email: u.email, password: u.password }, '10.4.0.1')).status).toBe(200);
    });
  });

  describe('lockout (FR-AUTH-004, NFR-SEC-07)', () => {
    /** 10 failures from different addresses (the per pair limit allows 5 per address). */
    async function failTimes(email: string, n: number) {
      for (let i = 0; i < n; i++) {
        const r = await client(app).post('/auth/login', { email, password: 'wrong-password-123' }, `10.5.${Math.floor(i / 4)}.${i % 4}`);
        expect(r.status).toBe(401);
      }
    }

    it('locks a normal account after 10 failures in 30 minutes: 423, notification, audit, even with the right password', async () => {
      const u = await makeUser(owner, roles);
      await failTimes(u.email, 10);
      const locked = await client(app).post('/auth/login', { email: u.email, password: u.password }, '10.5.9.9');
      expect(locked.status).toBe(423);
      expect(locked.body.code).toBe('ACCOUNT_LOCKED');
      expect(locked.body.details.retryAfterSeconds).toBeGreaterThan(14 * 60 - 5);
      expect(Number(locked.headers['retry-after'])).toBeGreaterThan(0);
      expect(setCookies(locked)).toHaveLength(0);

      const row = await owner.$queryRaw<{ locked_until: Date | null; locked_at: Date | null }[]>`SELECT locked_until, locked_at FROM users WHERE id = ${u.id}::uuid`;
      expect(row[0].locked_until!.getTime() - Date.now()).toBeGreaterThan(14 * 60_000);
      expect(await auditCount('auth.account.lock')).toBeGreaterThan(0);
      const n = await owner.$queryRaw<{ type: string }[]>`SELECT type::text AS type FROM notifications WHERE user_id = ${u.id}::uuid`;
      expect(n.map((x) => x.type)).toEqual(['ACCOUNT_LOCKED']);

      // after the lock has run out the account works again
      clock.freeze(new Date(Date.now() + 16 * 60_000));
      expect((await client(app).post('/auth/login', { email: u.email, password: u.password }, '10.5.9.9')).status).toBe(200);
    });

    it('failures spread over more than 30 minutes do not lock', async () => {
      const u = await makeUser(owner, roles);
      const t0 = Date.now();
      await failTimes(u.email, 6);
      clock.freeze(new Date(t0 + 31 * 60_000));
      await failTimes(u.email, 6);
      const ok = await client(app).post('/auth/login', { email: u.email, password: u.password }, '10.5.9.9');
      expect(ok.status).toBe(200);
    });

    it('survives a restart of the in-memory windows: the persisted counter re-seeds the window', async () => {
      const u = await makeUser(owner, roles);
      await failTimes(u.email, 9);
      throttle.reset(); // simulate a process restart
      await failTimes(u.email, 1);
      const locked = await client(app).post('/auth/login', { email: u.email, password: u.password }, '10.5.9.8');
      expect(locked.status).toBe(423);
    });

    it('an admin account gets an increasing delay, never a hard lock (1, 2, 4 ... 15 minutes)', async () => {
      const a = await makeUser(owner, roles, { roles: ['SYSTEM_ADMIN'], password: ADMIN_PASSWORD });
      await failTimes(a.email, 10);
      const delay = async () => {
        const r = await owner.$queryRaw<{ locked_until: Date }[]>`SELECT locked_until FROM users WHERE id = ${a.id}::uuid`;
        return Math.round((r[0].locked_until.getTime() - Date.now()) / 60_000);
      };
      expect(await delay()).toBe(1);
      expect((await client(app).post('/auth/login', { email: a.email, password: a.password }, '10.6.0.1')).status).toBe(423);

      // each further failure after the delay doubles it, up to the 15 minute cap
      const minutes: number[] = [];
      let prev = 1;
      for (let i = 0; i < 4; i++) {
        clock.freeze(new Date(clock.now().getTime() + prev * 60_000 + 1000));
        throttle.clearEmail(a.email);
        const r = await client(app).post('/auth/login', { email: a.email, password: 'wrong-password-123' }, `10.7.${i}.1`);
        expect(r.status).toBe(401);
        const row = await owner.$queryRaw<{ locked_until: Date }[]>`SELECT locked_until FROM users WHERE id = ${a.id}::uuid`;
        prev = Math.round((row[0].locked_until.getTime() - clock.now().getTime()) / 60_000);
        minutes.push(prev);
      }
      expect(minutes).toEqual([2, 4, 8, 15]);
      // and a correct password works as soon as the delay is over
      clock.freeze(new Date(clock.now().getTime() + 15 * 60_000 + 1000));
      throttle.clearEmail(a.email);
      expect((await client(app).post('/auth/login', { email: a.email, password: a.password }, '10.8.0.1')).status).toBe(200);
    });
  });

  it('every audit row written above chains and verifies', async () => {
    await app.get(AuditService).flushDenied();
    const v = await app.get(AuditVerifier).verifyChain();
    expect(v.ok).toBe(true);
    expect(v.checked).toBeGreaterThan(5);
  });

  it('keeps the Origin constant in use', () => {
    expect(ORIGIN).toMatch(/^http/);
  });
});
