import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { AuditVerifier } from '../src/audit/audit-verifier';
import { AuditService } from '../src/audit/audit.service';
import { LoginThrottleService } from '../src/auth/login-throttle.service';
import { ClockService } from '../src/common/clock.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { ADMIN_PASSWORD, Client, FixtureUser, client, createAuthApp, ensureFloor, loginAs, makeUser, resetFixtureCache, seedRbac } from './auth-helpers';
import { ownerClient, resetDatabase } from './helpers';

describe('users (integration)', () => {
  let app: INestApplication;
  let owner: PrismaClient;
  let roles: Record<string, string>;
  let floor: string;
  let throttle: LoginThrottleService;
  let clock: ClockService;
  let admin: FixtureUser;
  let sa: Client;
  let hr: FixtureUser;
  let hrc: Client;
  let out = '';
  const writes: ((s: string) => void)[] = [];
  const realOut = process.stdout.write.bind(process.stdout);
  const realErr = process.stderr.write.bind(process.stderr);

  beforeAll(async () => {
    resetDatabase();
    resetFixtureCache();
    owner = ownerClient();
    roles = await seedRbac(owner);
    floor = await ensureFloor(owner);
    app = await createAuthApp();
    throttle = app.get(LoginThrottleService);
    clock = app.get(ClockService);
    admin = await makeUser(owner, roles, { roles: ['SYSTEM_ADMIN'], password: ADMIN_PASSWORD, name: 'Sysadmin One' });
    await makeUser(owner, roles, { roles: ['SUPER_ADMIN'], password: ADMIN_PASSWORD, name: 'Super One' });
    hr = await makeUser(owner, roles, { roles: ['HR'], name: 'Hina HR' });
    // Capture everything written to stdout or stderr (the Nest logger) for the "never logged" checks.
    process.stdout.write = ((s: string | Uint8Array) => {
      out += String(s);
      return true;
    }) as typeof process.stdout.write;
    process.stderr.write = ((s: string | Uint8Array) => {
      out += String(s);
      return true;
    }) as typeof process.stderr.write;
    writes.push(() => undefined);
    sa = await loginAs(app, admin, '10.40.0.1');
    hrc = await loginAs(app, hr, '10.40.0.2');
  });
  afterAll(async () => {
    process.stdout.write = realOut;
    process.stderr.write = realErr;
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

  const body = (n: string, extra: Record<string, unknown> = {}) => ({
    name: `New Person ${n}`,
    email: `new.${n}@example.test`,
    employeeCode: `NP-${n}`,
    floorLocationId: floor,
    joinedAt: '2026-01-05',
    ...extra,
  });
  const count = async (sql: string) => Number(((await owner.$queryRawUnsafe(sql)) as { n: bigint }[])[0].n);
  const auditCount = (action: string) => count(`SELECT COUNT(*)::bigint AS n FROM audit_logs WHERE action = '${action}'`);
  const sanitize = (s: string) => s.replace(/\u001b\[[0-9;]*m/g, '');

  async function expectNoSecret(secret: string) {
    const dump = await owner.$queryRaw<{ t: string }[]>`SELECT COALESCE(string_agg(row_to_json(a)::text, ' '), '') AS t FROM audit_logs a`;
    expect(dump[0].t).not.toContain(secret);
    expect(sanitize(out)).not.toContain(secret);
    const stored = await owner.$queryRaw<{ n: bigint }[]>`SELECT COUNT(*)::bigint AS n FROM users WHERE password_hash = ${secret}`;
    expect(Number(stored[0].n)).toBe(0);
  }

  describe('POST /users', () => {
    it('HR creates an EMPLOYEE-only user; the temporary password is shown once, hashed, forced to change, never logged or audited', async () => {
      const res = await hrc.post('/users', body('hr1', { password: 'client-chosen-secret-1' }));
      expect(res.status).toBe(201);
      const tmp = res.body.temporaryPassword as string;
      expect(tmp.length).toBeGreaterThanOrEqual(14);
      expect(tmp).not.toBe('client-chosen-secret-1');
      expect(res.body.user).toMatchObject({ email: 'new.hr1@example.test', status: 'ACTIVE', mustChangePassword: true, roles: [{ code: 'EMPLOYEE' }] });
      expect(JSON.stringify(res.body.user)).not.toMatch(/hash|temporary/i);

      const row = await owner.$queryRaw<{ password_hash: string; temp_password_issued_by_id: string; temp_password_expires_at: Date; token_version: number }[]>`
        SELECT password_hash, temp_password_issued_by_id::text, temp_password_expires_at, token_version FROM users WHERE email = 'new.hr1@example.test'`;
      expect(row[0].password_hash).toMatch(/^\$argon2id\$/);
      expect(row[0].temp_password_issued_by_id).toBe(hr.id);
      expect(row[0].temp_password_expires_at.getTime() - Date.now()).toBeGreaterThan(71 * 3_600_000);
      await expectNoSecret(tmp);
      await expectNoSecret('client-chosen-secret-1');

      // it can sign in with the temporary password, but only to change it
      const c = client(app, '10.41.0.1');
      const login = await c.post('/auth/login', { email: 'new.hr1@example.test', password: tmp });
      expect(login.status).toBe(200);
      expect(login.body.mustChangePassword).toBe(true);
      expect((await c.get('/users')).body.code).toBe('PASSWORD_CHANGE_REQUIRED');
      const same = await c.post('/auth/change-password', { currentPassword: tmp, newPassword: tmp });
      expect(same.status).toBe(400);
      expect((await c.post('/auth/change-password', { currentPassword: tmp, newPassword: 'my own long passphrase' })).status).toBe(204);

      const a = await owner.$queryRaw<
        { action: string; actor_id: string; after: Record<string, unknown> }[]
      >`SELECT action, actor_id::text, "after" FROM audit_logs WHERE action = 'user.create' ORDER BY sequence DESC LIMIT 1`;
      expect(a[0].actor_id).toBe(hr.id);
      expect(a[0].after.initialAccess).toBe('GENERATED_ONE_TIME');
      expect(JSON.stringify(a[0].after)).not.toMatch(/password_?hash|\$argon2/i);
    });

    it('HR asking for roles is refused with 422 BR-188 and a user.create.denied row', async () => {
      const before = await auditCount('user.create.denied');
      const res = await hrc.post('/users', body('hr2', { roleIds: [roles.HR] }));
      expect(res.status).toBe(422);
      expect(res.body).toMatchObject({ code: 'BUSINESS_RULE', details: { rule: 'BR-188' } });
      expect(await count(`SELECT COUNT(*)::bigint AS n FROM users WHERE email = 'new.hr2@example.test'`)).toBe(0);
      await app.get(AuditService).flushDenied();
      expect(await auditCount('user.create.denied')).toBe(before + 1);
    });

    it('users.manage may grant ordinary roles but never SYSTEM_ADMIN or SUPER_ADMIN', async () => {
      const ok = await sa.post('/users', body('sa1', { roleIds: [roles.HR, roles.MANAGER] }));
      expect(ok.status).toBe(201);
      expect(ok.body.user.roles.map((r: { code: string }) => r.code)).toEqual(['HR', 'MANAGER']);
      for (const code of ['SYSTEM_ADMIN', 'SUPER_ADMIN']) {
        const bad = await sa.post('/users', body(`sa-${code.slice(0, 3)}`, { roleIds: [roles[code]] }));
        expect(bad.status).toBe(422);
        expect(bad.body.details.rule).toBe('BR-188');
      }
      expect((await sa.post('/users', body('sa2', { roleIds: ['3f2b8f0e-0000-4000-8000-000000000000'] }))).status).toBe(400);
    });

    it('validates input, uniqueness and the manager', async () => {
      expect((await hrc.post('/users', body('v1', { email: 'bad' }))).status).toBe(400);
      expect((await hrc.post('/users', body('v2', { employeeCode: 'x' }))).status).toBe(400);
      expect((await hrc.post('/users', body('v3', { unknownField: 1 }))).status).toBe(400);
      expect((await hrc.post('/users', body('v4', { employmentType: 'INTERN' }))).status).toBe(400);
      expect((await hrc.post('/users', body('v5', { employmentType: 'INTERN', contractEndsAt: '2025-12-31' }))).status).toBe(400);
      expect((await hrc.post('/users', body('v6', { employmentType: 'INTERN', contractEndsAt: '2026-06-30' }))).status).toBe(201);
      const dup = await hrc.post('/users', body('v7', { email: 'NEW.hr1@example.test' }));
      expect(dup.status).toBe(409);
      expect(dup.body.code).toBe('CONFLICT');
      const inactive = await makeUser(owner, roles, { status: 'INACTIVE' });
      expect((await hrc.post('/users', body('v8', { managerId: inactive.id }))).status).toBe(400);
      const good = await makeUser(owner, roles);
      expect((await hrc.post('/users', body('v9', { managerId: good.id }))).status).toBe(201);
    });

    it('an employee cannot create users', async () => {
      const e = await makeUser(owner, roles);
      const c = await loginAs(app, e, '10.42.0.1');
      expect((await c.post('/users', body('e1'))).status).toBe(403);
    });
  });

  describe('GET /users scope (FR-AUTH-013, NFR-SEC-11)', () => {
    it('OWN sees only self, TEAM self and reports, ALL everyone; outside scope is 404', async () => {
      const mgr = await makeUser(owner, roles, { roles: ['MANAGER'], name: 'Mgr Scope' });
      const rep = await makeUser(owner, roles, { managerId: mgr.id, name: 'Report Scope' });
      const other = await makeUser(owner, roles, { name: 'Other Scope' });
      const mc = await loginAs(app, mgr, '10.43.0.1');
      const rc = await loginAs(app, rep, '10.43.0.2');
      const ac = hrc;

      const team = await mc.get('/users?q=Scope');
      expect(team.body.items.map((u: { id: string }) => u.id).sort()).toEqual([mgr.id, rep.id].sort());
      expect(team.body.total).toBe(2);
      const own = await rc.get('/users?q=Scope');
      expect(own.body.items.map((u: { id: string }) => u.id)).toEqual([rep.id]);
      const all = await ac.get('/users?q=Scope');
      expect(all.body.total).toBe(3);
      expect(all.body.items[0]).not.toHaveProperty('passwordHash');

      expect((await mc.get(`/users/${rep.id}`)).status).toBe(200);
      expect((await mc.get(`/users/${other.id}`)).status).toBe(404);
      expect((await rc.get(`/users/${other.id}`)).status).toBe(404);
      expect((await rc.get(`/users/${rep.id}`)).status).toBe(200);
      expect((await ac.get(`/users/${other.id}`)).status).toBe(200);
      expect((await ac.get('/users?pageSize=1&page=2')).body).toMatchObject({ page: 2, pageSize: 1 });
      expect((await ac.get('/users?pageSize=1000')).status).toBe(400);
      expect((await ac.get('/users?status=bogus')).status).toBe(400);
      expect((await ac.get('/users/not-a-uuid')).status).toBe(400);
    });
  });

  describe('PATCH /users/:id', () => {
    it('HR edits a profile (audited), an employee may change only their own phone', async () => {
      const t = await makeUser(owner, roles, { name: 'Patch Target' });
      const r = await hrc.patch(`/users/${t.id}`, { jobTitle: 'Buyer', name: 'Patch Renamed' });
      expect(r.status).toBe(200);
      expect(r.body).toMatchObject({ jobTitle: 'Buyer', name: 'Patch Renamed' });
      const a = await owner.$queryRaw<
        { before: Record<string, unknown>; after: Record<string, unknown> }[]
      >`SELECT "before", "after" FROM audit_logs WHERE action = 'user.update' AND entity_id = ${t.id}::uuid`;
      expect(a).toHaveLength(1);
      expect(a[0].after).toMatchObject({ jobTitle: 'Buyer' });
      expect(a[0].before).toMatchObject({ name: 'Patch Target' });
      expect(Object.keys(a[0].after).sort()).toEqual(['jobTitle', 'name']);

      const noop = await hrc.patch(`/users/${t.id}`, { jobTitle: 'Buyer' });
      expect(noop.status).toBe(200);
      expect(await auditCount('user.update')).toBeGreaterThanOrEqual(1);

      const c = await loginAs(app, t, '10.44.0.1');
      expect((await c.patch(`/users/${t.id}`, { phone: '+92 300 1234567' })).status).toBe(200);
      expect((await c.patch(`/users/${t.id}`, { jobTitle: 'CEO' })).status).toBe(403);
      const peer = await makeUser(owner, roles);
      expect((await c.patch(`/users/${peer.id}`, { phone: '+92 300 7654321' })).status).toBe(403);
      expect((await hrc.patch(`/users/${t.id}`, { status: 'INACTIVE' })).status).toBe(422);
    });

    it('refuses a manager cycle, a self-manager, and an inactive manager', async () => {
      const a = await makeUser(owner, roles);
      const b = await makeUser(owner, roles, { managerId: a.id });
      const c = await makeUser(owner, roles, { managerId: b.id });
      const cycle = await hrc.patch(`/users/${a.id}`, { managerId: c.id });
      expect(cycle.status).toBe(422);
      expect(cycle.body.details.rule).toBe('MANAGER_CYCLE');
      expect((await hrc.patch(`/users/${a.id}`, { managerId: a.id })).status).toBe(422);
      expect((await hrc.patch(`/users/${c.id}`, { managerId: a.id })).status).toBe(200);
      expect((await hrc.patch(`/users/${c.id}`, { managerId: null })).body.managerId).toBeNull();
      const gone = await makeUser(owner, roles, { status: 'INACTIVE' });
      expect((await hrc.patch(`/users/${c.id}`, { managerId: gone.id })).status).toBe(400);
    });

    it('role changes need users.manage and a reason, bump tokenVersion and are audited; admin roles never go through here', async () => {
      const t = await makeUser(owner, roles);
      expect((await hrc.patch(`/users/${t.id}`, { roleIds: [roles.EMPLOYEE, roles.MANAGER], reason: 'promoted to team lead' })).status).toBe(422);
      expect((await sa.patch(`/users/${t.id}`, { roleIds: [roles.EMPLOYEE, roles.MANAGER] })).status).toBe(400); // reason missing
      const ok = await sa.patch(`/users/${t.id}`, { roleIds: [roles.EMPLOYEE, roles.MANAGER], reason: 'promoted to team lead' });
      expect(ok.status).toBe(200);
      expect(ok.body.roles.map((r: { code: string }) => r.code)).toEqual(['EMPLOYEE', 'MANAGER']);
      expect(await auditCount('user.role.change')).toBe(1);
      const tv = await owner.$queryRaw<{ token_version: number }[]>`SELECT token_version FROM users WHERE id = ${t.id}::uuid`;
      expect(tv[0].token_version).toBe(1);
      const bad = await sa.patch(`/users/${t.id}`, { roleIds: [roles.EMPLOYEE, roles.SYSTEM_ADMIN], reason: 'make admin directly' });
      expect(bad.status).toBe(422);
      expect(bad.body.details.rule).toBe('BR-188');
      const emptyRoles = await sa.patch(`/users/${t.id}`, { roleIds: [], reason: 'remove all roles here' });
      expect(emptyRoles.status).toBe(400);
    });

    it('employment type and contract date changes are audited with a reason', async () => {
      const t = await makeUser(owner, roles);
      expect((await hrc.patch(`/users/${t.id}`, { employmentType: 'CONTRACTOR', contractEndsAt: '2027-01-31' })).status).toBe(400);
      const ok = await hrc.patch(`/users/${t.id}`, { employmentType: 'CONTRACTOR', contractEndsAt: '2027-01-31', reason: 'converted to contractor' });
      expect(ok.status).toBe(200);
      expect(ok.body).toMatchObject({ employmentType: 'CONTRACTOR', contractEndsAt: '2027-01-31' });
      expect(await auditCount('user.employment.update')).toBe(1);
      expect((await hrc.patch(`/users/${t.id}`, { employmentType: 'EMPLOYEE', contractEndsAt: null, reason: 'back to employee' })).status).toBe(200);
    });
  });

  describe('deactivate (FR-AUTH-017, 018, 024)', () => {
    it('keeps the row, revokes every session and refuses the access token at once', async () => {
      const t = await makeUser(owner, roles, { roles: ['HR'] });
      const c = await loginAs(app, t, '10.45.0.1');
      expect((await c.get('/users')).status).toBe(200);
      expect((await sa.post(`/users/${t.id}/deactivate`, { reason: 'x' })).status).toBe(400);
      // HR holds employees.manage and may deactivate people (FR-AUTH-014), but not a system administrator account.
      const sysAdminId = (await owner.userRole.findFirstOrThrow({ where: { roleId: roles.SYSTEM_ADMIN } })).userId;
      expect((await hrc.post(`/users/${sysAdminId}/deactivate`, { reason: 'left the company' })).status).toBe(403);
      const res = await sa.post(`/users/${t.id}/deactivate`, { reason: 'left the company' });
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('INACTIVE');
      expect((await c.get('/users')).status).toBe(401);
      expect((await c.post('/auth/refresh')).status).toBe(401);
      expect(await count(`SELECT COUNT(*)::bigint AS n FROM users WHERE id = '${t.id}'`)).toBe(1);
      expect(await count(`SELECT COUNT(*)::bigint AS n FROM refresh_tokens WHERE user_id = '${t.id}' AND revoked_reason = 'DEACTIVATED'`)).toBe(1);
      expect((await client(app, '10.45.0.2').post('/auth/login', { email: t.email, password: t.password })).status).toBe(403);
      expect((await sa.post(`/users/${t.id}/deactivate`, { reason: 'left the company' })).status).toBe(409);
      expect((await sa.del(`/users/${t.id}`)).status).toBe(404); // there is no delete route
      const a = await owner.$queryRaw<{ reason: string }[]>`SELECT reason FROM audit_logs WHERE action = 'user.deactivate' AND entity_id = ${t.id}::uuid`;
      expect(a[0].reason).toBe('left the company');
    });

    it('refuses to leave no ACTIVE SUPER_ADMIN or SYSTEM_ADMIN: 409 and a user.role.change.denied row', async () => {
      const supers = await owner.$queryRaw<{ id: string }[]>`SELECT ur.user_id::text AS id FROM user_roles ur WHERE ur.role_id = ${roles.SUPER_ADMIN}::uuid`;
      const lastSuper = supers[0].id;
      const before = await auditCount('user.role.change.denied');
      const r = await sa.post(`/users/${lastSuper}/deactivate`, { reason: 'trying to remove the last super admin' });
      expect(r.status).toBe(409);
      expect(r.body.code).toBe('CONFLICT');
      await app.get(AuditService).flushDenied();
      expect(await auditCount('user.role.change.denied')).toBe(before + 1);
      const still = await owner.$queryRaw<{ status: string }[]>`SELECT status::text AS status FROM users WHERE id = ${lastSuper}::uuid`;
      expect(still[0].status).toBe('ACTIVE');

      // with a second holder it works, and then the remaining one is protected
      const second = await makeUser(owner, roles, { roles: ['SUPER_ADMIN'], password: ADMIN_PASSWORD });
      expect((await sa.post(`/users/${lastSuper}/deactivate`, { reason: 'handover to the second super admin' })).status).toBe(200);
      expect((await sa.post(`/users/${second.id}/deactivate`, { reason: 'now this one is the last super admin' })).status).toBe(409);

      // the only SYSTEM_ADMIN is the caller: a second admin must exist before the first can go
      const adminRow = await owner.$queryRaw<{ n: bigint }[]>`SELECT COUNT(*)::bigint AS n FROM user_roles WHERE role_id = ${roles.SYSTEM_ADMIN}::uuid`;
      expect(Number(adminRow[0].n)).toBe(1);
      const selfDeact = await sa.post(`/users/${admin.id}/deactivate`, { reason: 'deactivating the only system admin' });
      expect(selfDeact.status).toBe(409);
    });
  });

  describe('unlock (FR-AUTH-030)', () => {
    it('clears a lock, needs a reason, notifies the owner, 409 when not locked', async () => {
      const t = await makeUser(owner, roles, { name: 'Lock Target' });
      for (let i = 0; i < 10; i++) {
        await client(app).post('/auth/login', { email: t.email, password: 'wrong-password-123' }, `10.46.${Math.floor(i / 4)}.${i % 4}`);
      }
      expect((await client(app).post('/auth/login', { email: t.email, password: t.password }, '10.46.9.9')).status).toBe(423);
      const listed = await hrc.get('/users?locked=true&q=Lock Target');
      expect(listed.body.items.map((u: { id: string }) => u.id)).toEqual([t.id]);
      expect(listed.body.items[0]).toMatchObject({ locked: true });

      expect((await hrc.post(`/users/${t.id}/unlock`, { reason: 'verified by phone call' })).status).toBe(403);
      expect((await sa.post(`/users/${t.id}/unlock`, {})).status).toBe(400);
      const res = await sa.post(`/users/${t.id}/unlock`, { reason: 'verified by phone call' });
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ locked: false, lockedUntil: null });
      const row = await owner.$queryRaw<
        { failed_login_count: number; unlocked_by_id: string; locked_until: Date | null }[]
      >`SELECT failed_login_count, unlocked_by_id::text, locked_until FROM users WHERE id = ${t.id}::uuid`;
      expect(row[0]).toMatchObject({ failed_login_count: 0, unlocked_by_id: admin.id, locked_until: null });
      expect((await client(app).post('/auth/login', { email: t.email, password: t.password }, '10.46.9.9')).status).toBe(200);
      const n = await owner.$queryRaw<{ type: string }[]>`SELECT type::text AS type FROM notifications WHERE user_id = ${t.id}::uuid ORDER BY created_at`;
      expect(n.map((x) => x.type)).toEqual(['ACCOUNT_LOCKED', 'ACCOUNT_UNLOCKED']);
      expect(await auditCount('auth.account.unlock')).toBe(1);
      expect((await sa.post(`/users/${t.id}/unlock`, { reason: 'unlock again for nothing' })).status).toBe(200); // idempotent (SYS-03)
      expect((await sa.post('/users/3f2b8f0e-0000-4000-8000-000000000000/unlock', { reason: 'unknown user id here' })).status).toBe(404);
    });
  });

  describe('admin reset password and revoke sessions (FR-AUTH-029, 031)', () => {
    it('issues a one-time temporary password, forces a change, revokes sessions, notifies, and never logs it', async () => {
      const t = await makeUser(owner, roles, { name: 'Reset Target' });
      const c = await loginAs(app, t, '10.47.0.1');
      expect((await hrc.post(`/users/${t.id}/reset-password`, { reason: 'user forgot the password' })).status).toBe(403);
      expect((await sa.post(`/users/${t.id}/reset-password`, { reason: 'short' })).status).toBe(400);
      const res = await sa.post(`/users/${t.id}/reset-password`, { reason: 'user forgot the password' });
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('DONE');
      const tmp = res.body.temporaryPassword as string;
      expect(tmp.length).toBeGreaterThanOrEqual(14);
      expect((await c.get('/auth/me')).status).toBe(401);
      await expectNoSecret(tmp);
      const login = await client(app, '10.47.0.2').post('/auth/login', { email: t.email, password: tmp });
      expect(login.body.mustChangePassword).toBe(true);
      expect((await client(app, '10.47.0.3').post('/auth/login', { email: t.email, password: t.password })).status).toBe(401);
      const n = await owner.$queryRaw<{ type: string }[]>`SELECT type::text AS type FROM notifications WHERE user_id = ${t.id}::uuid`;
      expect(n.map((x) => x.type)).toContain('PASSWORD_RESET_BY_ADMIN');
      const a = await owner.$queryRaw<{ reason: string }[]>`SELECT reason FROM audit_logs WHERE action = 'auth.password.reset.admin' AND entity_id = ${t.id}::uuid`;
      expect(a[0].reason).toBe('user forgot the password');
    });

    it('a SYSTEM_ADMIN or SUPER_ADMIN target gets 202, a PENDING PASSWORD_RESET change and no password', async () => {
      const t = await makeUser(owner, roles, { roles: ['SYSTEM_ADMIN'], password: ADMIN_PASSWORD });
      const res = await sa.post(`/users/${t.id}/reset-password`, { reason: 'admin lost the device' });
      expect(res.status).toBe(202);
      expect(res.body).toMatchObject({ status: 'PENDING_CONFIRMATION' });
      expect(res.body.pendingChangeId).toBeTruthy();
      expect(res.body.temporaryPassword).toBeUndefined();
      const p = await owner.$queryRaw<{ change_type: string; status: string; requested_by_id: string; target_user_id: string; reason: string }[]>`
        SELECT change_type::text AS change_type, status::text AS status, requested_by_id::text, target_user_id::text, reason FROM pending_admin_changes WHERE id = ${res.body.pendingChangeId}::uuid`;
      expect(p[0]).toMatchObject({ change_type: 'PASSWORD_RESET', status: 'PENDING', requested_by_id: admin.id, target_user_id: t.id, reason: 'admin lost the device' });
      expect(await auditCount('admin.change.request')).toBe(1);
      // the account itself is untouched
      expect((await client(app, '10.48.0.1').post('/auth/login', { email: t.email, password: t.password })).status).toBe(200);
    });

    it('revoke-sessions signs the user out everywhere with a reason; GET sessions lists them', async () => {
      const t = await makeUser(owner, roles);
      const c1 = await loginAs(app, t, '10.49.0.1');
      const c2 = await loginAs(app, t, '10.49.0.2');
      expect((await sa.get(`/users/${t.id}/sessions`)).body).toHaveLength(2);
      expect((await hrc.get(`/users/${t.id}/sessions`)).status).toBe(403);
      expect((await sa.post(`/users/${t.id}/revoke-sessions`, { reason: 'suspected compromise' })).status).toBe(204);
      expect((await c1.get('/auth/me')).status).toBe(401);
      expect((await c2.get('/auth/me')).status).toBe(401);
      expect((await c2.post('/auth/refresh')).status).toBe(401);
      expect((await sa.get(`/users/${t.id}/sessions`)).body).toHaveLength(0);
      expect((await client(app, '10.49.0.3').post('/auth/login', { email: t.email, password: t.password })).status).toBe(200);
      const a = await owner.$queryRaw<{ reason: string }[]>`SELECT reason FROM audit_logs WHERE action = 'auth.session.revoke' AND entity_id = ${t.id}::uuid`;
      expect(a[0].reason).toBe('suspected compromise');
      expect((await sa.post('/users/3f2b8f0e-0000-4000-8000-000000000000/revoke-sessions', { reason: 'unknown user id here' })).status).toBe(404);
    });
  });

  it('no audit row or log line anywhere holds a hash or a password, and the whole chain verifies', async () => {
    await app.get(AuditService).flushDenied();
    const dump = await owner.$queryRaw<{ t: string }[]>`SELECT COALESCE(string_agg(row_to_json(a)::text, ' '), '') AS t FROM audit_logs a`;
    expect(dump[0].t).not.toMatch(/\$argon2/);
    expect(sanitize(out)).not.toMatch(/\$argon2/);
    const v = await app.get(AuditVerifier).verifyChain();
    expect(v).toMatchObject({ ok: true, breaks: [] });
    expect(v.checked).toBeGreaterThan(30);
  });
});
