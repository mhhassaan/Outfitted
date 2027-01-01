import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { AuditVerifier } from '../src/audit/audit-verifier';
import { AuditService } from '../src/audit/audit.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { RbacSeedService } from '../src/rbac/rbac-seed.service';
import { DEFAULT_ROLES, PERMISSION_CATALOGUE } from '../src/rbac/permission-catalogue';
import { ownerClient } from './helpers';
import { Person, auditActions, countAudit, createRbacApp, freshRbacWorld, person } from './rbac-helpers';

describe('role editor (FR-CFG-012, 029 to 031, FR-AUTH-012, NFR-SEC-31)', () => {
  let app: INestApplication;
  let owner: PrismaClient;
  let roles: Record<string, string>;
  let sa: Person;
  let su: Person;
  let hr: Person;
  const REASON = 'quarterly access review';

  beforeAll(async () => {
    ({ app } = await createRbacApp());
    owner = ownerClient();
    roles = await freshRbacWorld(app);
    sa = await person(app, owner, roles, ['SYSTEM_ADMIN'], 'Sam Sysadmin');
    su = await person(app, owner, roles, ['SUPER_ADMIN'], 'Cee Ceo');
    hr = await person(app, owner, roles, ['HR'], 'Hina HR');
  });
  afterAll(async () => {
    await app.get(AuditService).flushDenied();
    await app.get(PrismaService).$disconnect();
    await owner.$disconnect();
    await app.close();
  });

  const grants = (...codes: string[]) => codes.map((c) => ({ code: c, scope: 'ALL' }));
  const createRole = async (name: string, permissions = grants('assets.read')) => {
    const r = await sa.c.post('/roles', { name, permissions, reason: REASON });
    expect(r.status).toBe(201);
    return r.body as { id: string; code: string; permissions: { code: string; scope: string }[] };
  };
  const rolePerms = async (id: string) => {
    const r = await sa.c.get(`/roles/${id}`);
    return Object.fromEntries((r.body.permissions as { code: string; scope: string }[]).map((p) => [p.code, p.scope]));
  };
  const lastAudit = async (action: string) => {
    const r = await owner.$queryRaw<{ reason: string | null; before: any; after: any; entity_id: string; outcome: string }[]>`
      SELECT reason, "before", "after", entity_id::text, outcome::text AS outcome FROM audit_logs WHERE action = ${action} ORDER BY sequence DESC LIMIT 1`;
    return r[0];
  };

  describe('read', () => {
    it('GET /permissions lists the catalogue with module, scopes and protection flags', async () => {
      const r = await sa.c.get('/permissions');
      expect(r.status).toBe(200);
      expect(r.body).toHaveLength(PERMISSION_CATALOGUE.length);
      const sup = r.body.find((p: { code: string }) => p.code === 'superadmin.manage');
      expect(sup).toMatchObject({ protected: true, scopesAllowed: ['ALL'], supportsScope: false, module: 'Administration' });
      expect(r.body.find((p: { code: string }) => p.code === 'assets.read')).toMatchObject({ protected: false, supportsScope: true, scopesAllowed: ['OWN', 'TEAM', 'ALL'] });
      expect(r.body.find((p: { code: string }) => p.code === 'users.manage').lastHolderGuarded).toBe(true);
    });

    it('GET /roles lists the eight system roles with their grants; SUPER_ADMIN (settings.read) can read', async () => {
      const r = await su.c.get('/roles?pageSize=50');
      expect(r.status).toBe(200);
      const sys = r.body.items.filter((x: { isSystem: boolean }) => x.isSystem);
      expect(sys).toHaveLength(8);
      const admin = sys.find((x: { code: string }) => x.code === 'SYSTEM_ADMIN');
      expect(admin.permissions).toHaveLength(50);
      expect(admin.userCount).toBe(1);
      const one = await su.c.get(`/roles/${roles.SUPER_ADMIN}`);
      expect(one.body.permissions).toHaveLength(DEFAULT_ROLES.find((d) => d.code === 'SUPER_ADMIN')!.permissions.length);
      expect((await su.c.get('/roles/3f2b8f0e-0000-4000-8000-000000000000')).status).toBe(404);
      expect((await su.c.get('/roles/not-a-uuid')).status).toBe(400);
      expect((await su.c.get('/roles?pageSize=1000')).status).toBe(400);
    });

    it('a SUPER_ADMIN cannot write roles (BR-189)', async () => {
      expect((await su.c.post('/roles', { name: 'Nope', permissions: grants('assets.read'), reason: REASON })).status).toBe(403);
      expect((await su.c.put(`/roles/${roles.EMPLOYEE}`, { permissions: grants('assets.read'), reason: REASON })).status).toBe(403);
      expect((await hr.c.get('/roles')).status).toBe(403);
    });
  });

  describe('create, edit, clone, deactivate, delete', () => {
    it('creates a custom role, audited with before null and after, and refuses a duplicate code', async () => {
      const r = await sa.c.post('/roles', {
        name: 'Stock Auditor',
        description: 'counts stock',
        permissions: [
          { code: 'stock.read', scope: 'ALL' },
          { code: 'assets.read', scope: 'TEAM' },
        ],
        reason: REASON,
      });
      expect(r.status).toBe(201);
      expect(r.body).toMatchObject({ code: 'STOCK_AUDITOR', name: 'Stock Auditor', isSystem: false, archived: false, userCount: 0 });
      expect(r.body.permissions).toEqual([
        { code: 'assets.read', scope: 'TEAM' },
        { code: 'stock.read', scope: 'ALL' },
      ]);
      const a = await lastAudit('role.permission.change');
      expect(a.reason).toBe(REASON);
      expect(a.before).toBeNull();
      expect(a.after).toMatchObject({ event: 'create', code: 'STOCK_AUDITOR' });
      const dup = await sa.c.post('/roles', { name: 'Stock Auditor', permissions: grants('assets.read'), reason: REASON });
      expect(dup.status).toBe(409);
      const reserved = await sa.c.post('/roles', { name: 'Whatever', code: 'SUPER_ADMIN', permissions: grants('assets.read'), reason: REASON });
      expect(reserved.status).toBe(409);
    });

    it('validates the body: reason, unknown codes, duplicates, scopes the code does not allow', async () => {
      expect((await sa.c.post('/roles', { name: 'No reason', permissions: grants('assets.read') })).status).toBe(400);
      expect((await sa.c.post('/roles', { name: 'Short reason', permissions: grants('assets.read'), reason: 'short' })).status).toBe(400);
      const unknown = await sa.c.post('/roles', { name: 'Unknown code', permissions: grants('assets.fly'), reason: REASON });
      expect(unknown.status).toBe(400);
      expect(unknown.body.details.fields[0].field).toBe('permissions[0].code');
      const dup = await sa.c.post('/roles', { name: 'Dup code', permissions: grants('assets.read', 'assets.read'), reason: REASON });
      expect(dup.status).toBe(400);
      const scope = await sa.c.post('/roles', { name: 'Bad scope', permissions: [{ code: 'assets.create', scope: 'OWN' }], reason: REASON });
      expect(scope.status).toBe(400);
      expect(scope.body.details.fields[0].field).toBe('permissions[0].scope');
      expect((await sa.c.post('/roles', { name: 'Extra', permissions: [], reason: REASON, isSystem: true })).status).toBe(400);
    });

    it('edits permissions and scopes with before/after, a reason, and a cache refreshed after commit', async () => {
      const role = await createRole('Edit Me', grants('assets.read', 'stock.read'));
      const r = await sa.c.put(`/roles/${role.id}`, {
        description: 'now with tickets',
        permissions: [
          { code: 'assets.read', scope: 'OWN' },
          { code: 'tickets.read', scope: 'ALL' },
        ],
        reason: REASON,
      });
      expect(r.status).toBe(200);
      expect(await rolePerms(role.id)).toEqual({ 'assets.read': 'OWN', 'tickets.read': 'ALL' });
      const a = await lastAudit('role.permission.change');
      expect(a.entity_id).toBe(role.id);
      expect(a.reason).toBe(REASON);
      expect(a.before.permissions).toEqual([
        { code: 'assets.read', scope: 'ALL' },
        { code: 'stock.read', scope: 'ALL' },
      ]);
      expect(a.after.permissions).toEqual([
        { code: 'assets.read', scope: 'OWN' },
        { code: 'tickets.read', scope: 'ALL' },
      ]);
      // no change, no audit row
      const n = await countAudit(owner, 'role.permission.change');
      const same = await sa.c.put(`/roles/${role.id}`, {
        permissions: [
          { code: 'assets.read', scope: 'OWN' },
          { code: 'tickets.read', scope: 'ALL' },
        ],
        reason: REASON,
      });
      expect(same.status).toBe(200);
      expect(await countAudit(owner, 'role.permission.change')).toBe(n);
      expect((await sa.c.put(`/roles/${role.id}`, { permissions: grants('assets.read') })).status).toBe(400);
    });

    it('system roles keep their identity: name locked, permissions editable, never deactivated or deleted', async () => {
      const emp = (await sa.c.get(`/roles/${roles.EMPLOYEE}`)).body;
      const rename = await sa.c.put(`/roles/${roles.EMPLOYEE}`, { name: 'Staff', permissions: emp.permissions, reason: REASON });
      expect(rename.status).toBe(422);
      expect(rename.body.details.rule).toBe('SYSTEM_ROLE_IMMUTABLE');
      const edit = await sa.c.put(`/roles/${roles.EMPLOYEE}`, { description: 'edited', permissions: [...emp.permissions, { code: 'stock.read', scope: 'ALL' }], reason: REASON });
      expect(edit.status).toBe(200);
      expect(edit.body).toMatchObject({ code: 'EMPLOYEE', isSystem: true });
      // put it back
      expect((await sa.c.put(`/roles/${roles.EMPLOYEE}`, { permissions: emp.permissions, reason: REASON })).status).toBe(200);
      expect((await sa.c.post(`/roles/${roles.HR}/deactivate`, { reason: REASON })).status).toBe(422);
      expect((await sa.c.del(`/roles/${roles.HR}?reason=${encodeURIComponent(REASON)}`)).status).toBe(422);
      expect((await sa.c.post(`/roles/${roles.SUPER_ADMIN}/deactivate`, { reason: REASON })).status).toBe(422);
    });

    it('clones a role into a custom one and leaves the protected codes behind', async () => {
      const r = await sa.c.post(`/roles/${roles.SUPER_ADMIN}/clone`, { name: 'Deputy Executive', reason: REASON });
      expect(r.status).toBe(201);
      expect(r.body).toMatchObject({ code: 'DEPUTY_EXECUTIVE', isSystem: false });
      const codes = r.body.permissions.map((p: { code: string }) => p.code);
      expect(codes).toHaveLength(21);
      for (const c of ['approvals.override', 'approvals.decide.any', 'superadmin.manage']) expect(codes).not.toContain(c);
      const a = await lastAudit('role.permission.change');
      expect(a.after).toMatchObject({ event: 'clone', clonedFromCode: 'SUPER_ADMIN' });
      expect(a.after.droppedProtected.sort()).toEqual(['approvals.decide.any', 'approvals.override', 'superadmin.manage']);
      expect((await sa.c.post(`/roles/${roles.HR}/clone`, { name: 'Hr Copy', reason: 'short' })).status).toBe(400);
      expect((await sa.c.post(`/roles/${roles.HR}/clone`, { name: 'Hr Copy', reason: REASON })).status).toBe(201);
      expect((await sa.c.post(`/roles/${roles.HR}/clone`, { name: 'Hr Copy', reason: REASON })).status).toBe(409);
    });

    it('refuses to deactivate a role that still has active users and names them (SYS-05)', async () => {
      const role = await createRole('Busy Role', grants('settings.read'));
      const holder = await person(app, owner, roles, ['EMPLOYEE'], 'Busy Holder');
      await owner.$executeRaw`INSERT INTO user_roles (user_id, role_id) VALUES (${holder.user.id}::uuid, ${role.id}::uuid)`;
      const r = await sa.c.post(`/roles/${role.id}/deactivate`, { reason: REASON });
      expect(r.status).toBe(409);
      expect(r.body.code).toBe('IN_USE');
      expect(r.body.details.activeUsers).toBe(1);
      expect(r.body.details.users).toHaveLength(1);
      expect(r.body.details.users[0]).toHaveProperty('employeeCode');
      expect(r.body.details.users[0].name).toContain('Busy Holder');
      expect((await sa.c.get('/roles')).body.items.map((x: { id: string }) => x.id)).toContain(role.id);
    });

    it('deactivates a custom role: it stops granting at once, holders stay, edits are refused', async () => {
      const role = await createRole('Short Lived', grants('settings.read'));
      const holder = await person(app, owner, roles, ['EMPLOYEE'], 'Holder');
      await owner.$executeRaw`INSERT INTO user_roles (user_id, role_id) VALUES (${holder.user.id}::uuid, ${role.id}::uuid)`;
      await app.get(RbacSeedService).assignRolesForSeed(holder.user.id, []); // no-op, exercises the empty path
      // the holder logs in again so the role is in the token world
      expect((await holder.c.get('/roles')).status).toBe(200);
      // SYS-05: only a role without active users can go, so the holder leaves the company first
      await owner.$executeRaw`UPDATE users SET status = 'INACTIVE' WHERE id = ${holder.user.id}::uuid`;
      const r = await sa.c.post(`/roles/${role.id}/deactivate`, { reason: REASON });
      expect(r.status).toBe(200);
      expect(r.body).toMatchObject({ archived: true, userCount: 1 });
      expect([401, 403]).toContain((await holder.c.get('/roles')).status); // immediately, not after 60 seconds
      expect((await sa.c.post(`/roles/${role.id}/deactivate`, { reason: REASON })).status).toBe(409);
      expect((await sa.c.put(`/roles/${role.id}`, { permissions: grants('assets.read'), reason: REASON })).status).toBe(409);
      expect((await sa.c.get('/roles')).body.items.map((x: { id: string }) => x.id)).not.toContain(role.id);
      expect((await sa.c.get('/roles?includeArchived=true&pageSize=100')).body.items.map((x: { id: string }) => x.id)).toContain(role.id);
      const a = await lastAudit('role.permission.change');
      expect(a.before.event).toBe('deactivate');
      expect(a.after.archived).toBe(true);
    });

    it('deletes an unused custom role (204) and refuses one that is in use (409 IN_USE)', async () => {
      const free = await createRole('Throwaway', grants('assets.read'));
      expect((await sa.c.del(`/roles/${free.id}`)).status).toBe(400); // reason is required
      expect((await sa.c.del(`/roles/${free.id}?reason=${encodeURIComponent(REASON)}`)).status).toBe(204);
      expect((await sa.c.get(`/roles/${free.id}`)).status).toBe(404);
      const used = await createRole('Used Role', grants('assets.read'));
      const holder = await person(app, owner, roles, ['EMPLOYEE'], 'Holder Two');
      await owner.$executeRaw`INSERT INTO user_roles (user_id, role_id) VALUES (${holder.user.id}::uuid, ${used.id}::uuid)`;
      const r = await sa.c.del(`/roles/${used.id}?reason=${encodeURIComponent(REASON)}`);
      expect(r.status).toBe(409);
      expect(r.body.code).toBe('IN_USE');
    });
  });

  describe('protected permissions (BR-176, FR-CFG-029, NFR-SEC-31)', () => {
    const PROTECTED = ['approvals.override', 'approvals.decide.any', 'superadmin.manage'];

    it('refuses each protected code on a custom role, on create, edit and with a denied audit row', async () => {
      const role = await createRole('Would Be Powerful', grants('assets.read'));
      const before = await countAudit(owner, 'role.permission.change.denied');
      for (const code of PROTECTED) {
        const edit = await sa.c.put(`/roles/${role.id}`, { permissions: grants('assets.read', code), reason: REASON });
        expect(edit.status).toBe(422);
        expect(edit.body).toMatchObject({ code: 'BUSINESS_RULE', details: { rule: 'BR-176' } });
        const create = await sa.c.post('/roles', { name: `Create ${code}`, permissions: grants(code), reason: REASON });
        expect(create.status).toBe(422);
        expect(create.body.details.rule).toBe('BR-176');
      }
      expect(await rolePerms(role.id)).toEqual({ 'assets.read': 'ALL' });
      await app.get(AuditService).flushDenied();
      expect(await countAudit(owner, 'role.permission.change.denied')).toBeGreaterThan(before);
      const d = await lastAudit('role.permission.change.denied');
      expect(d.outcome).toBe('DENIED');
    });

    it('refuses them on SYSTEM_ADMIN too, and on every other system role', async () => {
      const sysadmin = (await sa.c.get(`/roles/${roles.SYSTEM_ADMIN}`)).body;
      for (const code of PROTECTED) {
        const r = await sa.c.put(`/roles/${roles.SYSTEM_ADMIN}`, { permissions: [...sysadmin.permissions, { code, scope: 'ALL' }], reason: REASON });
        expect(r.status).toBe(422);
        expect(r.body.details.rule).toBe('BR-176');
      }
      const hrRole = (await sa.c.get(`/roles/${roles.HR}`)).body;
      expect((await sa.c.put(`/roles/${roles.HR}`, { permissions: [...hrRole.permissions, { code: 'approvals.override', scope: 'ALL' }], reason: REASON })).status).toBe(422);
    });

    it('refuses to remove a protected code from SUPER_ADMIN (locked), but SUPER_ADMIN may be edited otherwise', async () => {
      const su0 = (await sa.c.get(`/roles/${roles.SUPER_ADMIN}`)).body;
      const without = su0.permissions.filter((p: { code: string }) => p.code !== 'superadmin.manage');
      const r = await sa.c.put(`/roles/${roles.SUPER_ADMIN}`, { permissions: without, reason: REASON });
      expect(r.status).toBe(422);
      expect(r.body.details).toMatchObject({ rule: 'BR-176', codes: ['superadmin.manage'] });
      expect((await sa.c.put(`/roles/${roles.SUPER_ADMIN}`, { permissions: [], reason: REASON })).status).toBe(422);
      expect(await rolePerms(roles.SUPER_ADMIN)).toHaveProperty(['superadmin.manage'], 'ALL');
      // an unrelated edit of SUPER_ADMIN works and is reverted
      const plus = await sa.c.put(`/roles/${roles.SUPER_ADMIN}`, { permissions: [...su0.permissions, { code: 'stock.count', scope: 'ALL' }], reason: REASON });
      expect(plus.status).toBe(200);
      expect((await sa.c.put(`/roles/${roles.SUPER_ADMIN}`, { permissions: su0.permissions, reason: REASON })).status).toBe(200);
    });
  });

  describe('last holder guards (SRS 5.5 rule 2)', () => {
    it('settings.manage, users.manage and roles.manage cannot leave the last role that grants them to an active user', async () => {
      const sysadmin = (await sa.c.get(`/roles/${roles.SYSTEM_ADMIN}`)).body;
      for (const code of ['roles.manage', 'settings.manage']) {
        const r = await sa.c.put(`/roles/${roles.SYSTEM_ADMIN}`, { permissions: sysadmin.permissions.filter((p: { code: string }) => p.code !== code), reason: REASON });
        expect(r.status).toBe(409);
        expect(r.body.code).toBe('CONFLICT');
        expect(r.body.details.permission).toBe(code);
      }
      // users.manage is also granted by SUPER_ADMIN to an active user (the CEO): SYSTEM_ADMIN may drop it while that holds
      const lessUsers = sysadmin.permissions.filter((p: { code: string }) => p.code !== 'users.manage');
      const suRole = (await sa.c.get(`/roles/${roles.SUPER_ADMIN}`)).body;
      const suLess = suRole.permissions.filter((p: { code: string }) => p.code !== 'users.manage');
      expect((await sa.c.put(`/roles/${roles.SUPER_ADMIN}`, { permissions: suLess, reason: REASON })).status).toBe(200);
      const last = await sa.c.put(`/roles/${roles.SYSTEM_ADMIN}`, { permissions: lessUsers, reason: REASON });
      expect(last.status).toBe(409);
      expect(last.body.details.permission).toBe('users.manage');
      expect((await sa.c.put(`/roles/${roles.SUPER_ADMIN}`, { permissions: suRole.permissions, reason: REASON })).status).toBe(200);
      expect((await sa.c.put(`/roles/${roles.SYSTEM_ADMIN}`, { permissions: lessUsers, reason: REASON })).status).toBe(200);
      expect((await sa.c.get('/admin-changes')).status).toBe(403); // takes effect at once for the caller as well
      expect((await sa.c.put(`/roles/${roles.SYSTEM_ADMIN}`, { permissions: sysadmin.permissions, reason: REASON })).status).toBe(200);
      expect((await sa.c.get('/admin-changes')).status).toBe(200);
    });

    it('a custom role granting guarded codes may be deactivated while SYSTEM_ADMIN still grants them', async () => {
      const guard = await createRole('Settings Keeper', grants('settings.manage', 'roles.manage'));
      const holder = await person(app, owner, roles, ['EMPLOYEE'], 'Keeper');
      await owner.$executeRaw`INSERT INTO user_roles (user_id, role_id) VALUES (${holder.user.id}::uuid, ${guard.id}::uuid)`;
      // SYSTEM_ADMIN also grants both, so the last-holder guard does not block. A role with active holders cannot be deactivated at all (SYS-05).
      const res = await sa.c.post(`/roles/${guard.id}/deactivate`, { reason: REASON });
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('IN_USE');
      await owner.$executeRaw`DELETE FROM user_roles WHERE user_id = ${holder.user.id}::uuid AND role_id = ${guard.id}::uuid`;
      expect((await sa.c.post(`/roles/${guard.id}/deactivate`, { reason: REASON })).status).toBe(200);
    });
  });

  describe('permission cache', () => {
    it('a role edit takes effect on the very next request, without waiting for the 60 second cache', async () => {
      const role = await createRole('Cache Probe', grants('settings.read'));
      const probe = await person(app, owner, roles, ['EMPLOYEE'], 'Probe');
      await owner.$executeRaw`INSERT INTO user_roles (user_id, role_id) VALUES (${probe.user.id}::uuid, ${role.id}::uuid)`;
      // the cache entry of the probe is loaded now and would live for 60 seconds
      expect((await probe.c.get('/auth/me')).body.permissions.map((p: { code: string }) => p.code)).not.toContain('settings.read');
      await sa.c.put(`/roles/${role.id}`, { permissions: grants('settings.read'), reason: REASON }); // no change, entry may stay
      // an edit that really changes things refreshes the cache
      expect((await sa.c.put(`/roles/${role.id}`, { permissions: grants('settings.read', 'assets.read'), reason: REASON })).status).toBe(200);
      expect((await probe.c.get('/roles')).status).toBe(200);
      expect((await sa.c.put(`/roles/${role.id}`, { permissions: grants('assets.read'), reason: REASON })).status).toBe(200);
      expect((await probe.c.get('/roles')).status).toBe(403);
      expect((await probe.c.get('/auth/me')).body.permissions.map((p: { code: string }) => p.code)).toEqual(expect.arrayContaining(['assets.read', 'employees.read']));
    });

    it('PUT /users/{id}/roles with ordinary roles takes effect at once and bumps the token version', async () => {
      const role = await createRole('Settings Viewer', grants('settings.read'));
      const t = await person(app, owner, roles, ['EMPLOYEE'], 'Target');
      expect((await t.c.get('/roles')).status).toBe(403);
      const r = await sa.c.put(`/users/${t.user.id}/roles`, { roleIds: [roles.EMPLOYEE, role.id], reason: REASON });
      expect(r.status).toBe(200);
      expect(r.body.user.roles.map((x: { code: string }) => x.code).sort()).toEqual(['EMPLOYEE', 'SETTINGS_VIEWER']);
      expect(r.body.adminChanges).toEqual([]);
      const tv = await owner.$queryRaw<{ token_version: number }[]>`SELECT token_version FROM users WHERE id = ${t.user.id}::uuid`;
      expect(tv[0].token_version).toBe(1);
      const again = await (await import('./auth-helpers')).loginAs(app, t.user, '10.200.0.9');
      expect((await again.get('/roles')).status).toBe(200);
      const a = await lastAudit('user.role.change');
      expect(a.reason).toBe(REASON);
      expect(a.before.roles).toEqual(['EMPLOYEE']);
      expect(a.after.roles).toEqual(['EMPLOYEE', 'SETTINGS_VIEWER']);
    });
  });

  describe('seed', () => {
    it('is idempotent: a second run creates nothing and writes no audit rows', async () => {
      const seed = app.get(RbacSeedService);
      const before = await auditActions(owner);
      const r = await seed.seedReferenceData();
      expect(r).toMatchObject({ permissionsCreated: [], permissionsUpdated: [], rolesCreated: [], rolesReset: [] });
      expect(r.rolesExisting).toHaveLength(8);
      expect(await auditActions(owner)).toEqual(before);
    });

    it('does not overwrite edited system roles unless asked, and then writes an audit row', async () => {
      const seed = app.get(RbacSeedService);
      const emp = (await sa.c.get(`/roles/${roles.EMPLOYEE}`)).body;
      await sa.c.put(`/roles/${roles.EMPLOYEE}`, { permissions: [...emp.permissions, { code: 'stock.read', scope: 'ALL' }], reason: REASON });
      expect((await seed.seedReferenceData()).rolesReset).toEqual([]);
      expect(await rolePerms(roles.EMPLOYEE)).toHaveProperty(['stock.read']);
      const reset = await seed.seedReferenceData({ resetRolePermissions: true });
      expect(reset.rolesReset).toEqual(['EMPLOYEE']);
      expect(await rolePerms(roles.EMPLOYEE)).not.toHaveProperty(['stock.read']);
      expect((await lastAudit('role.permission.change')).reason).toMatch(/^Seed:/);
    });

    it('creates permissions and roles from nothing through the services, with audit rows by the seed actor', async () => {
      await app.get(AuditService).flushDenied(); // the reset below removes the users those rows point to
      const fresh = await createRbacApp();
      try {
        await freshRbacWorld(fresh.app); // empties the database again, then seeds
        const rows = await owner.$queryRaw<
          { action: string; actor_type: string; job_name: string | null }[]
        >`SELECT action, actor_type::text AS actor_type, job_name FROM audit_logs ORDER BY sequence`;
        expect(rows.map((r) => r.action)).toEqual(['master.create', ...Array(8).fill('role.permission.change')]);
        expect(rows.every((r) => r.actor_type === 'IMPORT' && r.job_name === 'seed')).toBe(true);
        expect(await fresh.app.get(AuditVerifier).verifyChain()).toMatchObject({ ok: true });
      } finally {
        await fresh.app.get(PrismaService).$disconnect();
        await fresh.app.close();
      }
    });
  });
});
