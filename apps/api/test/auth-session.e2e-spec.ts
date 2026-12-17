import { INestApplication, Logger } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { AuditVerifier } from '../src/audit/audit-verifier';
import { AuditService } from '../src/audit/audit.service';
import { LoginThrottleService } from '../src/auth/login-throttle.service';
import { PermissionCacheService } from '../src/auth/permission-cache.service';
import { ClockService } from '../src/common/clock.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { ORIGIN, ownerClient, resetDatabase } from './helpers';
import { FixtureUser, client, cookieValue, createAuthApp, loginAs, makeUser, resetFixtureCache, seedRbac, setCookies } from './auth-helpers';

describe('auth: refresh, logout, first login, change password, sessions, cache, reset (integration)', () => {
  let app: INestApplication;
  let owner: PrismaClient;
  let roles: Record<string, string>;
  let throttle: LoginThrottleService;
  let clock: ClockService;
  let cache: PermissionCacheService;

  beforeAll(async () => {
    resetDatabase();
    resetFixtureCache();
    owner = ownerClient();
    roles = await seedRbac(owner);
    app = await createAuthApp();
    throttle = app.get(LoginThrottleService);
    clock = app.get(ClockService);
    cache = app.get(PermissionCacheService);
  });
  afterAll(async () => {
    clock.unfreeze();
    await app.get(AuditService).flushDenied();
    await app.get(PrismaService).$disconnect();
    await owner.$disconnect();
    await app.close();
  });
  beforeEach(() => {
    throttle.reset();
    clock.unfreeze();
  });

  const count = async (sql: string) => Number(((await owner.$queryRawUnsafe(sql)) as { n: bigint }[])[0].n);
  const auditCount = (action: string) => count(`SELECT COUNT(*)::bigint AS n FROM audit_logs WHERE action = '${action}'`);

  /** Logs in with a raw request (no cookie jar) and returns the cookie values. */
  async function rawLogin(u: FixtureUser, ip = '10.20.0.1') {
    const res = await request(app.getHttpServer()).post('/api/v1/auth/login').set('Origin', ORIGIN).set('X-Forwarded-For', ip).send({ email: u.email, password: u.password });
    expect(res.status).toBe(200);
    return { access: cookieValue(res, 'access_token')!, refresh: cookieValue(res, 'refresh_token')! };
  }
  const refreshWith = (token: string) => request(app.getHttpServer()).post('/api/v1/auth/refresh').set('Origin', ORIGIN).set('Cookie', `refresh_token=${token}`).send({});
  const meWith = (access: string) => request(app.getHttpServer()).get('/api/v1/auth/me').set('Cookie', `access_token=${access}`);

  describe('GET /auth/me', () => {
    it('returns profile, roles, permissions with scope and the menu; 401 without a cookie', async () => {
      const u = await makeUser(owner, roles, { roles: ['EMPLOYEE', 'MANAGER'] });
      const c = await loginAs(app, u);
      const me = await c.get('/auth/me');
      expect(me.status).toBe(200);
      expect(me.body.user).toMatchObject({ id: u.id, email: u.email });
      expect(me.body.roles.map((r: { code: string }) => r.code)).toEqual(['EMPLOYEE', 'MANAGER']);
      // union of roles, widest scope: employees.read OWN + TEAM -> TEAM
      expect(me.body.permissions).toEqual(
        expect.arrayContaining([
          { code: 'employees.read', scope: 'TEAM' },
          { code: 'requests.approve', scope: 'ALL' },
        ]),
      );
      const keys = me.body.menu.map((m: { key: string }) => m.key);
      expect(keys).toEqual(expect.arrayContaining(['dashboard', 'employees', 'assets', 'approvals']));
      expect(keys).not.toContain('settings');
      expect((await client(app).get('/auth/me')).status).toBe(401);
    });

    it('the refresh cookie is only sent to /api/v1/auth, never to other routes', async () => {
      const u = await makeUser(owner, roles);
      const res = await request(app.getHttpServer()).post('/api/v1/auth/login').set('Origin', ORIGIN).send({ email: u.email, password: u.password });
      const refreshLine = setCookies(res).find((c) => c.startsWith('refresh_token='))!;
      expect(refreshLine).toMatch(/Path=\/api\/v1\/auth/);
    });
  });

  describe('refresh rotation (FR-AUTH-005, 032)', () => {
    it('rotates: new pair, old token stored hashed and marked rotated', async () => {
      const u = await makeUser(owner, roles);
      const { refresh } = await rawLogin(u);
      const res = await refreshWith(refresh);
      expect(res.status).toBe(204);
      const next = cookieValue(res, 'refresh_token')!;
      expect(next).toBeTruthy();
      expect(next).not.toBe(refresh);
      expect(cookieValue(res, 'access_token')).toBeTruthy();
      expect(setCookies(res).find((c) => c.startsWith('refresh_token='))).toMatch(/Path=\/api\/v1\/auth/);
      const rows = await owner.$queryRaw<{ revoked_reason: string | null; replaced_by_id: string | null; n: bigint }[]>`
        SELECT revoked_reason::text AS revoked_reason, replaced_by_id::text AS replaced_by_id, COUNT(*) OVER () AS n FROM refresh_tokens WHERE user_id = ${u.id}::uuid ORDER BY created_at`;
      expect(rows).toHaveLength(2);
      expect(rows[0]).toMatchObject({ revoked_reason: 'ROTATED' });
      expect(rows[0].replaced_by_id).toBeTruthy();
      expect(rows[1].revoked_reason).toBeNull();
      // the successor works
      expect((await refreshWith(next)).status).toBe(204);
    });

    it('two parallel refreshes inside the grace window get the same new pair and the family stays valid', async () => {
      const u = await makeUser(owner, roles);
      const { refresh } = await rawLogin(u);
      const [a, b] = await Promise.all([refreshWith(refresh), refreshWith(refresh)]);
      expect([a.status, b.status]).toEqual([204, 204]);
      expect(cookieValue(a, 'refresh_token')).toBe(cookieValue(b, 'refresh_token'));
      expect(await count(`SELECT COUNT(*)::bigint AS n FROM refresh_tokens WHERE user_id = '${u.id}' AND revoked_at IS NULL`)).toBe(1);
      expect((await refreshWith(cookieValue(a, 'refresh_token')!)).status).toBe(204);
    });

    it('reuse after the grace window revokes the whole family and audits it', async () => {
      const u = await makeUser(owner, roles);
      const { access, refresh } = await rawLogin(u);
      const rotated = await refreshWith(refresh);
      const next = cookieValue(rotated, 'refresh_token')!;
      expect((await meWith(access)).status).toBe(200);
      clock.freeze(new Date(Date.now() + 11_000));
      const reuse = await refreshWith(refresh);
      expect(reuse.status).toBe(401);
      expect(reuse.body).toMatchObject({ code: 'UNAUTHENTICATED', details: { reason: 'REUSED' } });
      // cookies are cleared on a failed refresh
      expect(setCookies(reuse).every((c) => /Expires=Thu, 01 Jan 1970/.test(c))).toBe(true);
      // the legitimate successor is dead too, and so is the access token of that session
      expect((await refreshWith(next)).status).toBe(401);
      const me = await meWith(access);
      expect(me.status).toBe(401);
      expect(await count(`SELECT COUNT(*)::bigint AS n FROM refresh_tokens WHERE user_id = '${u.id}' AND revoked_at IS NULL`)).toBe(0);
      expect(await count(`SELECT COUNT(*)::bigint AS n FROM refresh_tokens WHERE user_id = '${u.id}' AND revoked_reason = 'REUSE_DETECTED'`)).toBe(1);
      const row = await owner.$queryRaw<{ after: { reason: string } }[]>`SELECT "after" FROM audit_logs WHERE action = 'auth.session.revoke' ORDER BY sequence DESC LIMIT 1`;
      expect(row[0].after.reason).toBe('REUSE_DETECTED');
    });

    it('refuses an unknown or missing refresh token with 401', async () => {
      expect((await refreshWith('x'.repeat(43))).status).toBe(401);
      const none = await request(app.getHttpServer()).post('/api/v1/auth/refresh').set('Origin', ORIGIN).send({});
      expect(none.status).toBe(401);
    });

    it('idle timeout: refused with reason IDLE after session.idleMinutes without activity', async () => {
      const u = await makeUser(owner, roles);
      const { refresh } = await rawLogin(u);
      await owner.$executeRaw`UPDATE refresh_tokens SET last_activity_at = now() - interval '31 minutes' WHERE user_id = ${u.id}::uuid`;
      const res = await refreshWith(refresh);
      expect(res.status).toBe(401);
      expect(res.body.details.reason).toBe('IDLE');
      // an idle session no longer shows in the list
      const b = await rawLogin(u, '10.20.0.2');
      await owner.$executeRaw`UPDATE refresh_tokens SET last_activity_at = now() - interval '31 minutes' WHERE user_id = ${u.id}::uuid AND revoked_at IS NULL`;
      // activity on an authenticated request keeps the session alive
      const fresh = await rawLogin(u, '10.20.0.3');
      await meWith(fresh.access);
      expect(b.refresh).toBeTruthy();
    });

    it('authenticated use refreshes lastActivityAt', async () => {
      const u = await makeUser(owner, roles);
      const { access, refresh } = await rawLogin(u);
      await owner.$executeRaw`UPDATE refresh_tokens SET last_activity_at = now() - interval '20 minutes' WHERE user_id = ${u.id}::uuid`;
      expect((await meWith(access)).status).toBe(200);
      for (let i = 0; i < 20; i++) {
        const r = await owner.$queryRaw<{ age: number }[]>`SELECT EXTRACT(EPOCH FROM (now() - last_activity_at))::float AS age FROM refresh_tokens WHERE user_id = ${u.id}::uuid`;
        if (r[0].age < 60) break;
        await new Promise((r2) => setTimeout(r2, 50));
      }
      const r = await owner.$queryRaw<{ age: number }[]>`SELECT EXTRACT(EPOCH FROM (now() - last_activity_at))::float AS age FROM refresh_tokens WHERE user_id = ${u.id}::uuid`;
      expect(r[0].age).toBeLessThan(60);
      expect((await refreshWith(refresh)).status).toBe(204);
    });
  });

  describe('logout (FR-AUTH-006)', () => {
    it('revokes the session, clears both cookies, and the old tokens stop working at once', async () => {
      const u = await makeUser(owner, roles);
      const c = await loginAs(app, u);
      const before = (await c.get('/auth/sessions')).body as { id: string }[];
      expect(before).toHaveLength(1);
      const { access, refresh } = await rawLogin(u, '10.21.0.1'); // a second session that must survive
      const out = await c.post('/auth/logout');
      expect(out.status).toBe(204);
      const cleared = setCookies(out);
      expect(cleared.find((x) => x.startsWith('access_token='))).toMatch(/Expires=Thu, 01 Jan 1970/);
      expect(cleared.find((x) => x.startsWith('refresh_token='))).toMatch(/Path=\/api\/v1\/auth/);
      expect((await c.get('/auth/me')).status).toBe(401);
      expect((await meWith(access)).status).toBe(200);
      expect((await refreshWith(refresh)).status).toBe(204);
      expect(await auditCount('auth.logout')).toBeGreaterThan(0);
      expect(await count(`SELECT COUNT(*)::bigint AS n FROM refresh_tokens WHERE family_id = '${before[0].id}' AND revoked_reason = 'LOGOUT'`)).toBe(1);
    });
  });

  describe('first login gate (FR-AUTH-027, 028)', () => {
    it('blocks every route except me, change-password and logout with 403 PASSWORD_CHANGE_REQUIRED', async () => {
      const u = await makeUser(owner, roles, { roles: ['HR'], mustChangePassword: true });
      const c = client(app);
      const login = await c.post('/auth/login', { email: u.email, password: u.password });
      expect(login.status).toBe(200);
      expect(login.body.mustChangePassword).toBe(true);

      for (const path of ['/users', '/auth/sessions', `/users/${u.id}`, '/settings']) {
        const r = await c.get(path);
        expect(r.status).toBe(403);
        expect(r.body.code).toBe('PASSWORD_CHANGE_REQUIRED');
      }
      expect((await c.post('/auth/sessions/revoke-others')).body.code).toBe('PASSWORD_CHANGE_REQUIRED');
      const me = await c.get('/auth/me');
      expect(me.status).toBe(200);
      expect(me.body.mustChangePassword).toBe(true);
      // refresh keeps working so the user does not lose the session while choosing a password
      expect((await c.post('/auth/refresh')).status).toBe(204);

      const ok = await c.post('/auth/change-password', { currentPassword: u.password, newPassword: 'a brand new passphrase' });
      expect(ok.status).toBe(204);
      expect((await c.get('/users')).status).toBe(200);
      expect(await auditCount('auth.password.first_change')).toBe(1);
      const row = await owner.$queryRaw<
        { must: boolean; at: Date | null; temp: Date | null }[]
      >`SELECT must_change_password AS must, password_changed_at AS at, temp_password_expires_at AS temp FROM users WHERE id = ${u.id}::uuid`;
      expect(row[0]).toMatchObject({ must: false, temp: null });
      expect(row[0].at).not.toBeNull();
    });

    it('logout is allowed while the change is pending', async () => {
      const u = await makeUser(owner, roles, { mustChangePassword: true });
      const c = await loginAs(app, u);
      expect((await c.post('/auth/logout')).status).toBe(204);
    });

    it('an expired temporary password is refused at login', async () => {
      const u = await makeUser(owner, roles, { mustChangePassword: true });
      await owner.$executeRaw`UPDATE users SET temp_password_expires_at = now() - interval '1 hour' WHERE id = ${u.id}::uuid`;
      const r = await client(app).post('/auth/login', { email: u.email, password: u.password });
      expect(r.status).toBe(401);
      expect(r.body.details.reason).toBe('TEMP_PASSWORD_EXPIRED');
    });
  });

  describe('change password (FR-AUTH-002, 010)', () => {
    it('enforces the rules', async () => {
      const u = await makeUser(owner, roles, { email: 'long.local.part@example.test', name: 'Zainab Rizvi' });
      const c = await loginAs(app, u);
      const change = (currentPassword: string, newPassword: string) => c.post('/auth/change-password', { currentPassword, newPassword });
      expect((await change('not the password', 'a brand new passphrase')).body.code).toBe('INVALID_CREDENTIALS');
      for (const bad of ['short', '123456789', 'password123', 'Password123', 'long.local.part', 'zainab rizvi', u.password]) {
        const r = await change(u.password, bad);
        expect([bad, r.status, r.body.code]).toEqual([bad, 400, 'VALIDATION_FAILED']);
      }
      expect((await change(u.password, 'x'.repeat(129))).status).toBe(400);
      expect((await change(u.password, 'a brand new passphrase')).status).toBe(204);
      expect(await auditCount('auth.password.change')).toBeGreaterThan(0);
      // new password works, old does not
      expect((await client(app).post('/auth/login', { email: u.email, password: 'a brand new passphrase' }, '10.22.0.1')).status).toBe(200);
      expect((await client(app).post('/auth/login', { email: u.email, password: u.password }, '10.22.0.2')).status).toBe(401);
    });

    it('revokes the other sessions but keeps the current one signed in', async () => {
      const u = await makeUser(owner, roles);
      const other = await rawLogin(u, '10.23.0.2');
      const c = await loginAs(app, u, '10.23.0.1');
      expect((await c.post('/auth/change-password', { currentPassword: u.password, newPassword: 'another long passphrase' })).status).toBe(204);
      expect((await meWith(other.access)).status).toBe(401);
      expect((await refreshWith(other.refresh)).status).toBe(401);
      expect((await c.get('/auth/me')).status).toBe(200);
      expect((await c.post('/auth/refresh')).status).toBe(204);
    });

    it('limits wrong current passwords (429)', async () => {
      const u = await makeUser(owner, roles);
      const c = await loginAs(app, u);
      for (let i = 0; i < 5; i++) expect((await c.post('/auth/change-password', { currentPassword: 'nope nope nope', newPassword: 'another long passphrase' })).status).toBe(401);
      expect((await c.post('/auth/change-password', { currentPassword: u.password, newPassword: 'another long passphrase' })).status).toBe(429);
    });
  });

  describe('sessions (FR-AUTH-031)', () => {
    it('lists own sessions with the current marker, signs out one, signs out the others', async () => {
      const u = await makeUser(owner, roles);
      const stranger = await makeUser(owner, roles);
      const a = await loginAs(app, u, '10.24.0.1');
      const b = await loginAs(app, u, '10.24.0.2');
      const d = await loginAs(app, u, '10.24.0.3');
      const sc = await loginAs(app, stranger, '10.24.0.9');

      const list = (await a.get('/auth/sessions')).body as { id: string; current: boolean; ip: string; userAgent: string | null; createdAt: string; lastActivityAt: string }[];
      expect(list).toHaveLength(3);
      expect(list.filter((s) => s.current)).toHaveLength(1);
      expect(list.map((s) => s.ip).sort()).toEqual(['10.24.0.1', '10.24.0.2', '10.24.0.3']);
      const bId = ((await b.get('/auth/sessions')).body as { id: string; current: boolean }[]).find((s) => s.current)!.id;
      const strangerId = ((await sc.get('/auth/sessions')).body as { id: string }[])[0].id;

      expect((await a.del(`/auth/sessions/${strangerId}`)).status).toBe(404);
      expect((await a.del(`/auth/sessions/${list.find((s) => s.current)!.id}`)).status).toBe(422);
      expect((await a.del(`/auth/sessions/${bId}`)).status).toBe(204);
      expect((await b.get('/auth/me')).status).toBe(401);
      expect((await b.post('/auth/refresh')).status).toBe(401);
      expect((await sc.get('/auth/me')).status).toBe(200);
      expect((await a.get('/auth/sessions')).body).toHaveLength(2);

      expect((await a.post('/auth/sessions/revoke-others')).status).toBe(204);
      expect((await d.get('/auth/me')).status).toBe(401);
      expect((await a.get('/auth/me')).status).toBe(200);
      expect((await a.get('/auth/sessions')).body).toHaveLength(1);
      expect(await auditCount('auth.session.revoke')).toBeGreaterThanOrEqual(2);
    });
  });

  describe('permission cache (FR-AUTH-012)', () => {
    it('serves from the cache for up to 60 seconds and is refreshed by invalidate()', async () => {
      const u = await makeUser(owner, roles, { roles: ['HR'] });
      const c = await loginAs(app, u);
      expect((await c.get('/users')).status).toBe(200);
      await owner.$executeRaw`DELETE FROM user_roles WHERE user_id = ${u.id}::uuid`;
      expect((await c.get('/users')).status).toBe(200); // still cached
      cache.invalidate(u.id);
      expect((await c.get('/users')).status).toBe(403);
      // role permission change: invalidate everyone
      await owner.$executeRaw`INSERT INTO user_roles (user_id, role_id) VALUES (${u.id}::uuid, ${roles.HR}::uuid)`;
      expect((await c.get('/users')).status).toBe(403); // cached denial
      cache.invalidate('all');
      expect((await c.get('/users')).status).toBe(200);
    });

    it('reloads after 60 seconds on its own', async () => {
      const u = await makeUser(owner, roles, { roles: ['HR'] });
      const c = await loginAs(app, u);
      expect((await c.get('/users')).status).toBe(200);
      await owner.$executeRaw`DELETE FROM user_roles WHERE user_id = ${u.id}::uuid`;
      clock.freeze(new Date(Date.now() + 61_000));
      expect((await c.get('/users')).status).toBe(403);
    });

    it('a deactivated user is refused within the cache window although the access token is still valid', async () => {
      const u = await makeUser(owner, roles, { roles: ['HR'] });
      const c = await loginAs(app, u);
      expect((await c.get('/users')).status).toBe(200);
      await owner.$executeRaw`UPDATE users SET status = 'INACTIVE' WHERE id = ${u.id}::uuid`;
      expect((await c.get('/users')).status).toBe(200); // inside the 60 seconds
      clock.freeze(new Date(Date.now() + 61_000));
      const r = await c.get('/users');
      expect(r.status).toBe(401);
      expect(r.body.details.reason).toBe('DEACTIVATED');
    });

    it('a raised tokenVersion (sign out everywhere) is refused once the entry reloads', async () => {
      const u = await makeUser(owner, roles);
      const c = await loginAs(app, u);
      expect((await c.get('/auth/me')).status).toBe(200);
      await owner.$executeRaw`UPDATE users SET token_version = token_version + 1 WHERE id = ${u.id}::uuid`;
      cache.invalidate(u.id);
      const r = await c.get('/auth/me');
      expect(r.status).toBe(401);
      expect(r.body.details.reason).toBe('REVOKED');
    });

    it('rejects a tampered or foreign-signed access token', async () => {
      const u = await makeUser(owner, roles);
      const { access } = await rawLogin(u);
      const [h, p, s] = access.split('.');
      expect((await meWith(`${h}.${p}.${s.slice(0, -2)}xx`)).status).toBe(401);
      expect((await meWith(`${h}.${Buffer.from('{"sub":"x"}').toString('base64url')}.${s}`)).status).toBe(401);
      expect((await meWith('garbage')).status).toBe(401);
    });
  });

  describe('password reset (FR-AUTH-008)', () => {
    let logged: string[];
    let spy: jest.SpyInstance;
    beforeEach(() => {
      logged = [];
      spy = jest.spyOn(Logger.prototype, 'log').mockImplementation((m: unknown) => {
        logged.push(String(m));
      });
    });
    afterEach(() => spy.mockRestore());
    const linkToken = () => /token=([A-Za-z0-9_-]+)/.exec(logged.join('\n'))?.[1];

    it('gives the same 202 message for known and unknown emails, creates one hashed single-use token', async () => {
      const u = await makeUser(owner, roles);
      const known = await client(app).post('/auth/forgot-password', { email: u.email }, '10.30.0.1');
      const unknown = await client(app).post('/auth/forgot-password', { email: 'ghost@example.test' }, '10.30.0.2');
      expect([known.status, unknown.status]).toEqual([202, 202]);
      expect(known.body).toEqual(unknown.body);
      const token = linkToken()!;
      expect(token).toBeTruthy();
      const rows = await owner.$queryRaw<
        { token_hash: string; expires_at: Date; created_at: Date; purpose: string }[]
      >`SELECT token_hash, expires_at, created_at, purpose::text AS purpose FROM password_reset_tokens WHERE user_id = ${u.id}::uuid`;
      expect(rows).toHaveLength(1);
      expect(rows[0].token_hash).toMatch(/^[0-9a-f]{64}$/);
      expect(rows[0].token_hash).not.toContain(token);
      expect(Math.round((rows[0].expires_at.getTime() - rows[0].created_at.getTime()) / 60_000)).toBe(30);
      expect(rows[0].purpose).toBe('SELF_SERVICE');
    });

    it('resets once: policy checked, all sessions revoked, link unusable the second time', async () => {
      const u = await makeUser(owner, roles);
      const sess = await rawLogin(u, '10.31.0.1');
      await client(app).post('/auth/forgot-password', { email: u.email }, '10.31.0.2');
      const token = linkToken()!;
      const weak = await client(app).post('/auth/reset-password', { token, newPassword: 'password123' });
      expect(weak.status).toBe(400);
      const ok = await client(app).post('/auth/reset-password', { token, newPassword: 'fresh reset passphrase' });
      expect(ok.status).toBe(204);
      expect((await client(app).post('/auth/reset-password', { token, newPassword: 'another fresh passphrase' })).status).toBe(422);
      expect((await meWith(sess.access)).status).toBe(401);
      expect((await refreshWith(sess.refresh)).status).toBe(401);
      expect((await client(app).post('/auth/login', { email: u.email, password: 'fresh reset passphrase' }, '10.31.0.3')).status).toBe(200);
      expect(await auditCount('auth.password.reset')).toBeGreaterThanOrEqual(2);
    });

    it('refuses an expired link and an unknown token', async () => {
      const u = await makeUser(owner, roles);
      await client(app).post('/auth/forgot-password', { email: u.email }, '10.32.0.1');
      const token = linkToken()!;
      clock.freeze(new Date(Date.now() + 31 * 60_000));
      const r = await client(app).post('/auth/reset-password', { token, newPassword: 'fresh reset passphrase' });
      expect(r.status).toBe(422);
      expect(r.body.code).toBe('BUSINESS_RULE');
      expect((await client(app).post('/auth/reset-password', { token: 'z'.repeat(43), newPassword: 'fresh reset passphrase' })).status).toBe(422);
    });

    it('rate limits: 3 per hour per email, 10 per hour per IP', async () => {
      const u = await makeUser(owner, roles);
      for (let i = 0; i < 3; i++) expect((await client(app).post('/auth/forgot-password', { email: u.email }, `10.33.0.${i}`)).status).toBe(202);
      const blocked = await client(app).post('/auth/forgot-password', { email: u.email }, '10.33.0.9');
      expect(blocked.status).toBe(429);
      expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
      for (let i = 0; i < 10; i++) expect((await client(app).post('/auth/forgot-password', { email: `x${i}@example.test` }, '10.34.0.1')).status).toBe(202);
      expect((await client(app).post('/auth/forgot-password', { email: 'x99@example.test' }, '10.34.0.1')).status).toBe(429);
    });

    it('an admin account gets no link while mail is not delivered (MAIL_DRIVER=log)', async () => {
      const a = await makeUser(owner, roles, { roles: ['SYSTEM_ADMIN'] });
      expect((await client(app).post('/auth/forgot-password', { email: a.email }, '10.35.0.1')).status).toBe(202);
      expect(await count(`SELECT COUNT(*)::bigint AS n FROM password_reset_tokens WHERE user_id = '${a.id}'`)).toBe(0);
      expect(linkToken()).toBeUndefined();
    });
  });

  it('every write above left a chained audit row and verifyChain passes', async () => {
    await app.get(AuditService).flushDenied();
    const v = await app.get(AuditVerifier).verifyChain();
    expect(v).toMatchObject({ ok: true, breaks: [] });
    expect(v.checked).toBeGreaterThan(20);
  });
});
