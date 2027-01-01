import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { AuditVerifier } from '../src/audit/audit-verifier';
import { AuditService } from '../src/audit/audit.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { AdminChangeApplierRegistry, AdminChangeToApply } from '../src/rbac/admin-change-appliers';
import { PendingAdminChangeService } from '../src/users/pending-admin-change.service';
import { client } from './auth-helpers';
import { ownerClient } from './helpers';
import { FakeMailer, Person, auditActions, countAudit, createRbacApp, freshRbacWorld, person } from './rbac-helpers';

const REASON = 'planned handover of duties';
const ADMIN_PW_RE = /\$argon2/;
const withoutDenied = (actions: string[]) => actions.filter((a) => !a.endsWith('.denied'));

describe('two-person admin changes (FR-AUD-026, FR-AUTH-023 to 025, 029, FR-CFG-032, BR-165, BR-186 to BR-188)', () => {
  let app: INestApplication;
  let mailer: FakeMailer;
  let owner: PrismaClient;
  let roles: Record<string, string>;

  beforeAll(async () => {
    ({ app, mailer } = await createRbacApp());
    owner = ownerClient();
  });
  afterAll(async () => {
    await app.get(AuditService).flushDenied();
    await app.get(PrismaService).$disconnect();
    await owner.$disconnect();
    await app.close();
  });

  const row = async (id: string) =>
    (
      await owner.$queryRaw<
        any[]
      >`SELECT status::text AS status, decided_by_id::text AS decided_by_id, requested_by_id::text AS requested_by_id, payload, change_type::text AS change_type, expires_at, created_at FROM pending_admin_changes WHERE id = ${id}::uuid`
    )[0];
  const rolesOf = async (userId: string) =>
    (await owner.$queryRaw<{ code: string }[]>`SELECT r.code FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = ${userId}::uuid ORDER BY r.code`).map((r) => r.code);
  const lastAudit = async (action: string) =>
    (
      await owner.$queryRaw<
        any[]
      >`SELECT reason, "before", "after", entity_id::text AS entity_id, actor_id::text AS actor_id, actor_type::text AS actor_type, job_name, outcome::text AS outcome FROM audit_logs WHERE action = ${action} ORDER BY sequence DESC LIMIT 1`
    )[0];
  const verifyChain = async () => {
    await app.get(AuditService).flushDenied();
    expect(await app.get(AuditVerifier).verifyChain()).toMatchObject({ ok: true, breaks: [] });
  };
  const propose = (p: Person, body: Record<string, unknown>) => p.c.post('/admin-changes', { reason: REASON, ...body });
  const grant = (p: Person, target: Person, roleCode: string) => propose(p, { targetUserId: target.user.id, roleCode, change: 'GRANT' });
  const revoke = (p: Person, target: Person, roleCode: string) => propose(p, { targetUserId: target.user.id, roleCode, change: 'REVOKE' });
  // Switching the rule off needs a second admin (SYS-06): the first admin proposes, another one confirms.
  const setTwoPerson = async (p: Person, value: boolean, confirmer?: Person) => {
    const res = await p.c.put('/settings/security.twoPersonAdminChange', { value, reason: 'switching the rule for the test' });
    if (!value) {
      expect(res.status).toBe(202);
      const conf = await confirmer!.c.post(`/admin-changes/${res.body.pendingChangeId}/confirm`);
      if (conf.status !== 200) throw new Error(JSON.stringify([res.body, conf.body]));
    } else expect(res.status).toBe(200);
  };

  // ---------------------------------------------------------------------------------------------------------------
  describe('with two or more eligible admins', () => {
    let sa1: Person, sa2: Person, su1: Person, hr: Person, clerk: Person;

    beforeAll(async () => {
      roles = await freshRbacWorld(app);
      sa1 = await person(app, owner, roles, ['SYSTEM_ADMIN'], 'Sam One');
      sa2 = await person(app, owner, roles, ['SYSTEM_ADMIN'], 'Sam Two');
      su1 = await person(app, owner, roles, ['SUPER_ADMIN', 'MANAGER'], 'Cee Ceo');
      hr = await person(app, owner, roles, ['HR'], 'Hina HR');
      clerk = await person(app, owner, roles, ['EMPLOYEE'], 'Clerk With Users Manage');
      const role = await sa1.c.post('/roles', { name: 'Account Clerk', permissions: [{ code: 'users.manage', scope: 'ALL' }], reason: REASON });
      await owner.$executeRaw`INSERT INTO user_roles (user_id, role_id) VALUES (${clerk.user.id}::uuid, ${role.body.id}::uuid)`;
    });
    afterAll(async () => {
      await app.get(AuditService).flushDenied();
    });

    it('propose, list, duplicate, self-confirm, non-admin confirm, confirm: the whole life of a SYSTEM_ADMIN grant', async () => {
      const t = await person(app, owner, roles, ['EMPLOYEE'], 'Tara Target');
      const p = await grant(su1, t, 'SYSTEM_ADMIN');
      expect(p.status).toBe(201);
      expect(p.body).toMatchObject({
        status: 'PENDING',
        changeType: 'ROLE',
        roleCode: 'SYSTEM_ADMIN',
        change: 'GRANT',
        targetUserId: t.user.id,
        requestedById: su1.user.id,
        twoPerson: { skipped: false },
      });
      const hours = (new Date(p.body.expiresAt).getTime() - new Date(p.body.createdAt).getTime()) / 3_600_000;
      expect(hours).toBeCloseTo(48, 1);
      const id = p.body.id as string;
      expect(await rolesOf(t.user.id)).toEqual(['EMPLOYEE']); // nothing applied yet

      // eligible confirmers (not the proposer) are notified
      const n = await owner.$queryRaw<{ user_id: string }[]>`SELECT user_id::text FROM notifications WHERE type = 'ADMIN_CHANGE_PENDING' AND entity_id IS NOT NULL`;
      expect(n.map((x) => x.user_id).sort()).toEqual([sa1.user.id, sa2.user.id].sort());

      // listing and filters
      const list = await sa1.c.get('/admin-changes?status=PENDING&roleCode=SYSTEM_ADMIN&changeType=ROLE');
      expect(list.status).toBe(200);
      expect(list.body.items.map((x: { id: string }) => x.id)).toContain(id);
      expect((await sa1.c.get('/admin-changes?status=REJECTED')).body.items.map((x: { id: string }) => x.id)).not.toContain(id);
      expect((await sa1.c.get('/admin-changes?status=bogus')).status).toBe(400);
      expect((await sa1.c.get(`/admin-changes/${id}`)).body.id).toBe(id);

      // the same change cannot be proposed twice
      expect((await grant(su1, t, 'SYSTEM_ADMIN')).status).toBe(409);

      // the proposer cannot confirm (self approval), and the refusal is audited
      const self = await su1.c.post(`/admin-changes/${id}/confirm`);
      expect(self.status).toBe(403);
      expect(self.body.code).toBe('SELF_APPROVAL');
      expect(self.body.details.rule).toBe('BR-188');
      // somebody with users.manage who is not an admin holder cannot confirm either
      const clerkTry = await clerk.c.post(`/admin-changes/${id}/confirm`);
      expect(clerkTry.status).toBe(403);
      expect(clerkTry.body.details.reason).toBe('CONFIRMER_NOT_ELIGIBLE');
      expect((await hr.c.post(`/admin-changes/${id}/confirm`)).status).toBe(403);
      await app.get(AuditService).flushDenied();
      expect((await lastAudit('admin.change.confirm.denied')).outcome).toBe('DENIED');
      expect((await row(id)).status).toBe('PENDING');

      const ok = await sa1.c.post(`/admin-changes/${id}/confirm`);
      expect(ok.status).toBe(200);
      expect(ok.body).toMatchObject({ status: 'CONFIRMED', decidedById: sa1.user.id });
      expect(await rolesOf(t.user.id)).toEqual(['EMPLOYEE', 'SYSTEM_ADMIN']);
      const dec = await row(id);
      expect(dec.decided_by_id).toBe(sa1.user.id);
      expect(dec.requested_by_id).toBe(su1.user.id);
      expect(withoutDenied(await auditActions(owner, id))).toEqual(['admin.change.request', 'admin.change.confirm']);
      expect((await auditActions(owner, id)).filter((a) => a === 'admin.change.confirm.denied')).toHaveLength(2); // self confirm, non-admin confirm
      const roleRow = await lastAudit('user.role.change');
      expect(roleRow).toMatchObject({ entity_id: t.user.id, actor_id: sa1.user.id, reason: REASON });
      expect(roleRow.before.roles).toEqual(['EMPLOYEE']);
      expect(roleRow.after).toMatchObject({ roles: ['EMPLOYEE', 'SYSTEM_ADMIN'], proposerId: su1.user.id, confirmerId: sa1.user.id });
      // decided changes stay decided
      expect((await sa2.c.post(`/admin-changes/${id}/confirm`)).status).toBe(409);
      expect((await sa2.c.post(`/admin-changes/${id}/reject`, { reason: REASON })).status).toBe(409);
      // and the new admin has the full set at once: a new login, no 60 second wait
      const again = await (await import('./auth-helpers')).loginAs(app, t.user, '10.201.0.7');
      expect((await again.get('/auth/me')).body.permissions).toHaveLength(50);
    });

    it('a SUPER_ADMIN change can be proposed only by a holder of superadmin.manage, and is confirmed by another admin', async () => {
      const t = await person(app, owner, roles, ['EMPLOYEE'], 'Sue Super');
      const denied = await grant(sa1, t, 'SUPER_ADMIN');
      expect(denied.status).toBe(403);
      expect(denied.body.details.required).toBeUndefined();
      const viaPut = await sa1.c.put(`/users/${t.user.id}/roles`, { roleIds: [roles.EMPLOYEE, roles.SUPER_ADMIN], reason: REASON });
      expect(viaPut.status).toBe(403);
      const p = await grant(su1, t, 'SUPER_ADMIN');
      expect(p.status).toBe(201);
      expect(await rolesOf(t.user.id)).toEqual(['EMPLOYEE']);
      const ok = await sa2.c.post(`/admin-changes/${p.body.id}/confirm`);
      expect(ok.status).toBe(200);
      expect(await rolesOf(t.user.id)).toEqual(['EMPLOYEE', 'SUPER_ADMIN']);
      const g = await lastAudit('superadmin.role.grant');
      expect(g).toMatchObject({ entity_id: t.user.id, reason: REASON, actor_id: sa2.user.id });
      expect(g.after).toMatchObject({ roleCode: 'SUPER_ADMIN', proposerId: su1.user.id, confirmerId: sa2.user.id });
      // revoking it again is a change of its own and writes superadmin.role.revoke
      const rev = await revoke(su1, t, 'SUPER_ADMIN');
      expect(rev.status).toBe(201);
      expect((await sa1.c.post(`/admin-changes/${rev.body.id}/confirm`)).status).toBe(200);
      expect(await rolesOf(t.user.id)).toEqual(['EMPLOYEE']);
      expect((await lastAudit('superadmin.role.revoke')).entity_id).toBe(t.user.id);
    });

    it('self-grant is refused with 422 BR-188 on both entry points and leaves a denied row', async () => {
      const a = await grant(su1, su1, 'SYSTEM_ADMIN');
      expect(a.status).toBe(422);
      expect(a.body.details.rule).toBe('BR-188');
      const b = await su1.c.put(`/users/${su1.user.id}/roles`, { roleIds: [roles.SUPER_ADMIN, roles.MANAGER, roles.SYSTEM_ADMIN], reason: REASON });
      expect(b.status).toBe(422);
      expect(b.body.details.rule).toBe('BR-188');
      const c = await grant(sa1, sa1, 'SUPER_ADMIN'); // lacks superadmin.manage: refused before the self check, still refused
      expect(c.status).toBe(403);
      await app.get(AuditService).flushDenied();
      expect((await lastAudit('user.role.change.denied')).outcome).toBe('DENIED');
      expect(await rolesOf(su1.user.id)).toEqual(['MANAGER', 'SUPER_ADMIN']);
    });

    it('nobody confirms a grant of an admin role to themselves, even as a different person from the proposer', async () => {
      const x = await person(app, owner, roles, ['SYSTEM_ADMIN'], 'Xavier Admin');
      const p = await grant(su1, x, 'SUPER_ADMIN');
      expect(p.status).toBe(201);
      const r = await x.c.post(`/admin-changes/${p.body.id}/confirm`);
      expect(r.status).toBe(422);
      expect(r.body.details.rule).toBe('BR-188');
      expect(await rolesOf(x.user.id)).toEqual(['SYSTEM_ADMIN']);
      expect((await sa1.c.post(`/admin-changes/${p.body.id}/reject`, { reason: 'not needed after all' })).status).toBe(200);
    });

    it('reject needs a reason and another admin; the proposer cancels; every outcome is audited', async () => {
      const t = await person(app, owner, roles, ['EMPLOYEE'], 'Rita Reject');
      const p = await grant(sa1, t, 'SYSTEM_ADMIN');
      expect(p.status).toBe(201);
      const id = p.body.id as string;
      expect((await sa2.c.post(`/admin-changes/${id}/reject`, {})).status).toBe(400);
      expect((await sa2.c.post(`/admin-changes/${id}/reject`, { reason: 'short' })).status).toBe(400);
      expect((await hr.c.post(`/admin-changes/${id}/reject`, { reason: REASON })).status).toBe(403);
      expect((await clerk.c.post(`/admin-changes/${id}/reject`, { reason: REASON })).status).toBe(403);
      const own = await sa1.c.post(`/admin-changes/${id}/reject`, { reason: REASON });
      expect(own.status).toBe(422);
      expect(own.body.details.rule).toBe('USE_CANCEL');
      expect((await sa2.c.post(`/admin-changes/${id}/cancel`, { reason: REASON })).status).toBe(403);
      const rej = await sa2.c.post(`/admin-changes/${id}/reject`, { reason: 'not the right person' });
      expect(rej.status).toBe(200);
      expect(rej.body).toMatchObject({ status: 'REJECTED', decidedById: sa2.user.id, decisionReason: 'not the right person' });
      expect((await lastAudit('admin.change.reject')).reason).toBe('not the right person');
      expect(await rolesOf(t.user.id)).toEqual(['EMPLOYEE']);

      const p2 = await grant(sa1, t, 'SYSTEM_ADMIN');
      expect(p2.status).toBe(201); // the rejected one no longer blocks a new proposal
      const cancel = await sa1.c.post(`/admin-changes/${p2.body.id}/cancel`, { reason: 'I proposed the wrong person' });
      expect(cancel.status).toBe(200);
      expect(cancel.body).toMatchObject({ status: 'REJECTED', decidedById: null });
      expect((await lastAudit('admin.change.reject')).after).toMatchObject({ cancelled: true });
      expect((await sa2.c.post(`/admin-changes/${p2.body.id}/confirm`)).status).toBe(409);
    });

    it('a change that is not confirmed within 48 hours expires, is audited by the system, and cannot be confirmed', async () => {
      const t = await person(app, owner, roles, ['EMPLOYEE'], 'Eli Expiry');
      const p = await grant(su1, t, 'SYSTEM_ADMIN');
      const id = p.body.id as string;
      await owner.$executeRaw`UPDATE pending_admin_changes SET expires_at = now() - interval '1 minute' WHERE id = ${id}::uuid`;
      // shown as expired even before anything wrote it
      expect((await sa1.c.get('/admin-changes?status=EXPIRED')).body.items.map((x: { id: string }) => x.id)).toContain(id);
      expect((await sa1.c.get('/admin-changes?status=PENDING')).body.items.map((x: { id: string }) => x.id)).not.toContain(id);
      const late = await sa1.c.post(`/admin-changes/${id}/confirm`);
      expect(late.status).toBe(409);
      expect((await row(id)).status).toBe('EXPIRED');
      expect(await rolesOf(t.user.id)).toEqual(['EMPLOYEE']);
      const a = await lastAudit('admin.change.reject');
      expect(a).toMatchObject({ entity_id: id, actor_type: 'SYSTEM_JOB', job_name: 'admin-change-expiry' });
      expect(a.after).toMatchObject({ status: 'EXPIRED', expired: true });
      expect((await sa1.c.post(`/admin-changes/${id}/reject`, { reason: REASON })).status).toBe(409);
      expect(await owner.notification.count({ where: { userId: su1.user.id, dedupeKey: `ACCOUNT_SECURITY:admin-change-expired:${id}` } })).toBe(1);
      // a fresh proposal is possible again
      expect((await grant(su1, t, 'SYSTEM_ADMIN')).status).toBe(201);
    });

    it('PUT /users/{id}/roles: ordinary roles at once (200), admin roles pending (202), both in one call', async () => {
      const t = await person(app, owner, roles, ['EMPLOYEE'], 'Mia Mixed');
      const mixed = await sa1.c.put(`/users/${t.user.id}/roles`, { roleIds: [roles.EMPLOYEE, roles.HR, roles.SYSTEM_ADMIN], reason: REASON });
      expect(mixed.status).toBe(202);
      expect(mixed.body.user.roles.map((r: { code: string }) => r.code)).toEqual(['EMPLOYEE', 'HR']);
      expect(mixed.body.adminChanges).toHaveLength(1);
      expect(mixed.body.adminChanges[0]).toMatchObject({ status: 'PENDING', roleCode: 'SYSTEM_ADMIN', change: 'GRANT' });
      expect(await rolesOf(t.user.id)).toEqual(['EMPLOYEE', 'HR']);
      expect((await sa2.c.post(`/admin-changes/${mixed.body.adminChanges[0].id}/confirm`)).status).toBe(200);
      expect(await rolesOf(t.user.id)).toEqual(['EMPLOYEE', 'HR', 'SYSTEM_ADMIN']);
      // removing an admin role is a pending REVOKE, removing an ordinary one is direct
      const rev = await sa1.c.put(`/users/${t.user.id}/roles`, { roleIds: [roles.EMPLOYEE], reason: REASON });
      expect(rev.status).toBe(202);
      expect(rev.body.adminChanges[0]).toMatchObject({ status: 'PENDING', roleCode: 'SYSTEM_ADMIN', change: 'REVOKE' });
      expect(await rolesOf(t.user.id)).toEqual(['EMPLOYEE', 'SYSTEM_ADMIN']);
      expect((await sa2.c.post(`/admin-changes/${rev.body.adminChanges[0].id}/confirm`)).status).toBe(200);
      expect(await rolesOf(t.user.id)).toEqual(['EMPLOYEE']);
    });

    it('PUT /users/{id}/roles validates input, archived roles and permissions', async () => {
      const t = await person(app, owner, roles, ['EMPLOYEE'], 'Val Idate');
      const url = `/users/${t.user.id}/roles`;
      expect((await sa1.c.put(url, { roleIds: [roles.EMPLOYEE] })).status).toBe(400);
      expect((await sa1.c.put(url, { roleIds: [], reason: REASON })).status).toBe(400);
      expect((await sa1.c.put(url, { roleIds: ['nope'], reason: REASON })).status).toBe(400);
      expect((await sa1.c.put(url, { roleIds: ['3f2b8f0e-0000-4000-8000-000000000000'], reason: REASON })).status).toBe(400);
      expect((await sa1.c.put('/users/3f2b8f0e-0000-4000-8000-000000000000/roles', { roleIds: [roles.EMPLOYEE], reason: REASON })).status).toBe(404);
      expect((await hr.c.put(url, { roleIds: [roles.EMPLOYEE], reason: REASON })).status).toBe(403);
      const arch = await sa1.c.post('/roles', { name: 'Archived Soon', permissions: [{ code: 'assets.read', scope: 'ALL' }], reason: REASON });
      await sa1.c.post(`/roles/${arch.body.id}/deactivate`, { reason: REASON });
      const r = await sa1.c.put(url, { roleIds: [roles.EMPLOYEE, arch.body.id], reason: REASON });
      expect(r.status).toBe(422);
      expect(r.body.details.rule).toBe('BR-188');
      // unchanged set: nothing written
      const n = await countAudit(owner, 'user.role.change');
      expect((await sa1.c.put(url, { roleIds: [roles.EMPLOYEE], reason: REASON })).status).toBe(200);
      expect(await countAudit(owner, 'user.role.change')).toBe(n);
    });

    it('the reset of an admin account is a pending change, never shown on screen, delivered by email only (FR-AUTH-029, BR-199)', async () => {
      const out: string[] = [];
      const realOut = process.stdout.write.bind(process.stdout);
      const realErr = process.stderr.write.bind(process.stderr);
      process.stdout.write = ((s: string | Uint8Array) => (out.push(String(s)), true)) as typeof process.stdout.write;
      process.stderr.write = ((s: string | Uint8Array) => (out.push(String(s)), true)) as typeof process.stderr.write;
      try {
        const target = await person(app, owner, roles, ['SYSTEM_ADMIN'], 'Tess Target Admin');
        const beforeHash = (await owner.$queryRaw<{ password_hash: string }[]>`SELECT password_hash FROM users WHERE id = ${target.user.id}::uuid`)[0].password_hash;
        const req = await su1.c.post(`/users/${target.user.id}/reset-password`, { reason: 'admin lost the device' });
        expect(req.status).toBe(202);
        expect(req.body).toMatchObject({ status: 'PENDING_CONFIRMATION' });
        expect(JSON.stringify(req.body)).not.toMatch(/temporaryPassword/);
        const id = req.body.pendingChangeId as string;
        // the second route to the same change is refused as a duplicate, and a non-admin account cannot use it
        expect((await propose(su1, { changeType: 'PASSWORD_RESET', targetUserId: target.user.id })).status).toBe(409);
        const plain = await person(app, owner, roles, ['EMPLOYEE'], 'Plain User');
        expect((await propose(su1, { changeType: 'PASSWORD_RESET', targetUserId: plain.user.id })).status).toBe(422);
        // the requester cannot confirm; another admin can, but not while mail is off
        expect((await su1.c.post(`/admin-changes/${id}/confirm`)).status).toBe(403);
        const noMail = await sa1.c.post(`/admin-changes/${id}/confirm`);
        expect(noMail.status).toBe(422);
        expect(noMail.body.details.rule).toBe('BR-199');
        expect((await row(id)).status).toBe('PENDING');
        expect((await target.c.get('/auth/me')).status).toBe(200); // untouched
        expect((await owner.$queryRaw<{ password_hash: string }[]>`SELECT password_hash FROM users WHERE id = ${target.user.id}::uuid`)[0].password_hash).toBe(beforeHash);

        mailer.deliver = true;
        const ok = await sa1.c.post(`/admin-changes/${id}/confirm`);
        mailer.deliver = false;
        expect(ok.status).toBe(200);
        expect(ok.body).toMatchObject({ status: 'CONFIRMED', changeType: 'PASSWORD_RESET' });
        expect(mailer.sent).toHaveLength(1);
        const { email, password } = mailer.sent[0];
        expect(email).toBe(target.user.email);
        expect(password.length).toBeGreaterThanOrEqual(14);
        // the password is nowhere on screen, in a log, in an audit row, or in the database in clear
        expect(JSON.stringify(ok.body)).not.toContain(password);
        const dump = await owner.$queryRaw<{ t: string }[]>`SELECT COALESCE(string_agg(row_to_json(a)::text, ' '), '') AS t FROM audit_logs a`;
        expect(dump[0].t).not.toContain(password);
        expect(dump[0].t).not.toMatch(ADMIN_PW_RE);
        const notif = await owner.$queryRaw<{ t: string }[]>`SELECT COALESCE(string_agg(row_to_json(n)::text, ' '), '') AS t FROM notifications n`;
        expect(notif[0].t).not.toContain(password);
        expect(out.join('')).not.toContain(password);
        expect(Number((await owner.$queryRaw<{ n: bigint }[]>`SELECT COUNT(*)::bigint AS n FROM users WHERE password_hash = ${password}`)[0].n)).toBe(0);
        // effects: sessions revoked, forced change, notification, audit row with the reason
        expect((await target.c.get('/auth/me')).status).toBe(401);
        const login = await client(app, '10.202.0.1').post('/auth/login', { email: target.user.email, password });
        expect(login.status).toBe(200);
        expect(login.body.mustChangePassword).toBe(true);
        expect((await owner.$queryRaw<{ type: string }[]>`SELECT type::text AS type FROM notifications WHERE user_id = ${target.user.id}::uuid`).map((n) => n.type)).toContain(
          'PASSWORD_RESET_BY_ADMIN',
        );
        const a = await lastAudit('auth.password.reset.admin');
        expect(a).toMatchObject({ entity_id: target.user.id, reason: 'admin lost the device', actor_id: sa1.user.id });
        expect(a.after).toMatchObject({ deliveredBy: 'EMAIL', proposerId: su1.user.id, confirmerId: sa1.user.id });
        expect(withoutDenied(await auditActions(owner, id))).toEqual(['admin.change.request', 'admin.change.confirm']);
      } finally {
        process.stdout.write = realOut;
        process.stderr.write = realErr;
        mailer.deliver = false;
        mailer.sent = [];
      }
    });

    it('approver.* settings become SETTING changes, applied only on confirmation by another admin (FR-CFG-032)', async () => {
      const cto = await person(app, owner, roles, ['MANAGER'], 'Carl CTO');
      const get = async (key: string) => (await sa1.c.get('/settings')).body.items.find((s: { key: string }) => s.key === key);
      const put = (p: Person, v: unknown) => p.c.put('/settings/approver.cto', { value: v, reason: 'the CTO changed this quarter' });

      expect((await put(su1, cto.user.id)).status).toBe(403); // no settings.manage
      const inactive = await person(app, owner, roles, ['EMPLOYEE'], 'Gone Gary');
      await owner.$executeRaw`UPDATE users SET status = 'INACTIVE' WHERE id = ${inactive.user.id}::uuid`;
      expect((await put(sa1, inactive.user.id)).status).toBe(400); // validated before anything is stored
      expect((await put(sa1, 'not-a-uuid')).status).toBe(400);

      const settingRowsBefore = await countAudit(owner, 'setting.update');
      const r = await put(sa1, cto.user.id);
      expect(r.status).toBe(202);
      expect(r.body.status).toBe('PENDING_CONFIRMATION');
      const id = r.body.pendingChangeId as string;
      expect((await get('approver.cto')).value).toBeNull(); // not applied
      expect(await countAudit(owner, 'setting.update')).toBe(settingRowsBefore); // nothing written to the setting yet
      const list = await su1.c.get('/admin-changes?changeType=SETTING');
      expect(list.body.items[0]).toMatchObject({ id, changeType: 'SETTING', status: 'PENDING', detail: { key: 'approver.cto', value: cto.user.id }, targetUserId: cto.user.id });
      expect((await sa1.c.post(`/admin-changes/${id}/confirm`)).status).toBe(403); // the proposer cannot confirm
      expect((await put(sa1, cto.user.id)).status).toBe(409); // duplicate
      const ok = await su1.c.post(`/admin-changes/${id}/confirm`);
      expect(ok.status).toBe(200);
      expect((await get('approver.cto')).value).toBe(cto.user.id);
      const s = await lastAudit('setting.update');
      expect(s).toMatchObject({ actor_id: su1.user.id, reason: 'the CTO changed this quarter' });
      expect(s.after).toMatchObject({ key: 'approver.cto', value: cto.user.id });
      expect(withoutDenied(await auditActions(owner, id))).toEqual(['admin.change.request', 'admin.change.confirm']);

      // the CEO position: the CEO proposes, so the CEO cannot confirm (never both)
      const ceo = await sa1.c.put('/settings/approver.ceo', { value: su1.user.id, reason: 'the CEO is the Super Admin' });
      expect(ceo.status).toBe(202);
      expect((await sa2.c.post(`/admin-changes/${ceo.body.pendingChangeId}/confirm`)).status).toBe(200);
      const ceoChange = await grant(su1, await person(app, owner, roles, ['EMPLOYEE'], 'Ceo Subject'), 'SYSTEM_ADMIN');
      expect(ceoChange.status).toBe(201);
      const both = await su1.c.post(`/admin-changes/${ceoChange.body.id}/confirm`);
      expect(both.status).toBe(403);
      expect(both.body.code).toBe('SELF_APPROVAL');
      expect((await sa1.c.post(`/admin-changes/${ceoChange.body.id}/confirm`)).status).toBe(200); // another admin may

      // ordinary settings are not affected: direct, 200
      expect((await sa1.c.put('/settings/asset.threshold', { value: 12000, reason: 'raising the asset threshold' })).status).toBe(200);
    });

    it('APPROVAL_RULE changes confirm through the applier hook; a malformed proposal cannot be applied', async () => {
      const pending = app.get(PendingAdminChangeService);
      const prisma = app.get(PrismaService);
      const p = await prisma.runInTx(() =>
        pending.propose({
          type: 'APPROVAL_RULE',
          targetUserId: sa1.user.id,
          payload: { operation: 'create', rule: { name: 'Laptops over limit' } },
          reason: 'rule for expensive laptops',
          requestedById: sa1.user.id,
        }),
      );
      expect(p).toMatchObject({ status: 'PENDING', type: 'APPROVAL_RULE', twoPersonSkipped: false });
      const none = await su1.c.post(`/admin-changes/${p.id}/confirm`);
      expect(none.status).toBe(400); // validation error: the approvals module's applier refuses a rule without steps
      expect((await row(p.id)).status).toBe('PENDING');
      const seen: AdminChangeToApply[] = [];
      app.get(AdminChangeApplierRegistry).register('APPROVAL_RULE', { apply: async (c) => void seen.push(c) });
      expect((await sa1.c.post(`/admin-changes/${p.id}/confirm`)).status).toBe(403); // proposer
      expect((await su1.c.post(`/admin-changes/${p.id}/confirm`)).status).toBe(200);
      expect(seen).toHaveLength(1);
      expect(seen[0]).toMatchObject({ id: p.id, requestedById: sa1.user.id, confirmedById: su1.user.id, reason: 'rule for expensive laptops', payload: { operation: 'create' } });
    });

    it('the rule can be switched off by Setting security.twoPersonAdminChange; the row says so and the change is applied at once', async () => {
      await setTwoPerson(sa1, false, su1);
      try {
        const t = await person(app, owner, roles, ['EMPLOYEE'], 'Off Switch');
        const r = await grant(sa1, t, 'SYSTEM_ADMIN');
        expect(r.status).toBe(201);
        expect(r.body).toMatchObject({ status: 'CONFIRMED', twoPerson: { skipped: true, skipReason: 'DISABLED_BY_SETTING' } });
        expect(await rolesOf(t.user.id)).toEqual(['EMPLOYEE', 'SYSTEM_ADMIN']);
        expect((await row(r.body.id)).payload.twoPerson.skipped).toBe(true);
      } finally {
        await setTwoPerson(sa1, true);
      }
    });

    it('every write left a verified audit chain', verifyChain);
  });

  // ---------------------------------------------------------------------------------------------------------------
  describe('last SYSTEM_ADMIN and last SUPER_ADMIN (BR-187, FR-AUTH-018, FR-AUTH-024)', () => {
    let sa1: Person, su1: Person;

    beforeAll(async () => {
      await app.get(AuditService).flushDenied();
      roles = await freshRbacWorld(app);
      sa1 = await person(app, owner, roles, ['SYSTEM_ADMIN'], 'Only Sam');
      su1 = await person(app, owner, roles, ['SUPER_ADMIN'], 'Only Cee');
    });

    it('refuses to remove the last SYSTEM_ADMIN or the last SUPER_ADMIN through either entry point, with a denied row', async () => {
      const a = await revoke(su1, sa1, 'SYSTEM_ADMIN');
      expect(a.status).toBe(409);
      expect(a.body.code).toBe('CONFLICT');
      expect(a.body.details.rule).toBe('BR-187');
      const b = await revoke(su1, su1, 'SUPER_ADMIN');
      expect(b.status).toBe(409);
      const c = await su1.c.put(`/users/${su1.user.id}/roles`, { roleIds: [roles.EMPLOYEE], reason: REASON });
      expect(c.status).toBe(409);
      const d = await sa1.c.put(`/users/${sa1.user.id}/roles`, { roleIds: [roles.EMPLOYEE], reason: REASON });
      expect(d.status).toBe(409);
      expect((await sa1.c.post(`/users/${sa1.user.id}/deactivate`, { reason: 'trying to remove the last admin' })).status).toBe(409);
      await app.get(AuditService).flushDenied();
      expect((await lastAudit('user.role.change.denied')).outcome).toBe('DENIED');
      expect(await rolesOf(sa1.user.id)).toEqual(['SYSTEM_ADMIN']);
      expect(await rolesOf(su1.user.id)).toEqual(['SUPER_ADMIN']);
    });

    it('a second holder lifts the guard, and the change then goes through confirmation', async () => {
      const second = await person(app, owner, roles, ['SYSTEM_ADMIN'], 'Second Sam');
      const p = await revoke(su1, sa1, 'SYSTEM_ADMIN');
      expect(p.status).toBe(201);
      expect((await second.c.post(`/admin-changes/${p.body.id}/confirm`)).status).toBe(200);
      expect(await rolesOf(sa1.user.id)).toEqual([]);
      // second is now the last SYSTEM_ADMIN again
      expect((await revoke(su1, second, 'SYSTEM_ADMIN')).status).toBe(409);
    });

    it('a change that became unsafe while pending is refused at confirmation', async () => {
      const a = await person(app, owner, roles, ['SYSTEM_ADMIN'], 'Pending A');
      const b = await person(app, owner, roles, ['SYSTEM_ADMIN'], 'Pending B');
      // only a and b (and the earlier second) hold the role; demote down to exactly a and b via the database, then queue two revokes
      await owner.$executeRaw`DELETE FROM user_roles WHERE role_id = ${roles.SYSTEM_ADMIN}::uuid AND user_id NOT IN (${a.user.id}::uuid, ${b.user.id}::uuid)`;
      await app.get((await import('../src/auth/permission-cache.service')).PermissionCacheService).invalidate('all');
      const su2 = await person(app, owner, roles, ['SUPER_ADMIN'], 'Second Cee');
      const first = await revoke(su1, a, 'SYSTEM_ADMIN');
      const second = await revoke(su1, b, 'SYSTEM_ADMIN');
      expect(first.status).toBe(201);
      expect(second.status).toBe(201);
      expect((await b.c.post(`/admin-changes/${first.body.id}/confirm`)).status).toBe(200); // a is gone, b is the last
      // b is now the only SYSTEM_ADMIN: confirming the second revoke would strand the system
      const r = await su2.c.post(`/admin-changes/${second.body.id}/confirm`);
      expect(r.status).toBe(409);
      expect(r.body.details.rule).toBe('BR-187');
      expect((await row(second.body.id)).status).toBe('PENDING');
      expect(await rolesOf(b.user.id)).toEqual(['SYSTEM_ADMIN']);
    });

    it('every write left a verified audit chain', verifyChain);
  });

  // ---------------------------------------------------------------------------------------------------------------
  describe('fewer than two eligible people: the rule is skipped and the row says so (FR-AUD-026)', () => {
    let sa1: Person;

    beforeAll(async () => {
      await app.get(AuditService).flushDenied();
      roles = await freshRbacWorld(app);
      sa1 = await person(app, owner, roles, ['SYSTEM_ADMIN'], 'Lone Sam');
    });

    it('the single admin grants SYSTEM_ADMIN at once; the stored row is CONFIRMED and flagged', async () => {
      const t = await person(app, owner, roles, ['EMPLOYEE'], 'Second Admin To Be');
      const r = await grant(sa1, t, 'SYSTEM_ADMIN');
      expect(r.status).toBe(201);
      expect(r.body).toMatchObject({ status: 'CONFIRMED', twoPerson: { skipped: true, skipReason: 'FEWER_THAN_TWO_ELIGIBLE', eligibleCount: 1 }, decidedById: null });
      expect(await rolesOf(t.user.id)).toEqual(['EMPLOYEE', 'SYSTEM_ADMIN']);
      expect(withoutDenied(await auditActions(owner, r.body.id))).toEqual(['admin.change.request', 'admin.change.confirm']);
      expect((await lastAudit('admin.change.confirm')).after).toMatchObject({ twoPersonSkipped: true, confirmerId: null });
      // two eligible people now: the rule applies from here on
      const t2 = await person(app, owner, roles, ['EMPLOYEE'], 'Third Admin To Be');
      const next = await grant(sa1, t2, 'SYSTEM_ADMIN');
      expect(next.body).toMatchObject({ status: 'PENDING', twoPerson: { skipped: false } });
    });

    it('a lone admin cannot take SUPER_ADMIN for themselves, skipped rule or not', async () => {
      const lone = await person(app, owner, roles, ['EMPLOYEE'], 'Self Granter');
      await owner.$executeRaw`UPDATE users SET status = 'INACTIVE' WHERE id IN (SELECT user_id FROM user_roles WHERE role_id = ${roles.SYSTEM_ADMIN}::uuid AND user_id <> ${sa1.user.id}::uuid)`;
      const own = await grant(sa1, sa1, 'SUPER_ADMIN');
      expect([403, 422]).toContain(own.status); // no superadmin.manage here
      expect(await rolesOf(lone.user.id)).toEqual(['EMPLOYEE']);
    });

    it('PUT /users/{id}/roles applies an admin role at once with 200 when skipped', async () => {
      // exactly one active eligible admin: sa1 (the others were deactivated above)
      const t = await person(app, owner, roles, ['EMPLOYEE'], 'Put Target');
      const r = await sa1.c.put(`/users/${t.user.id}/roles`, { roleIds: [roles.EMPLOYEE, roles.SYSTEM_ADMIN], reason: REASON });
      expect(r.status).toBe(200);
      expect(r.body.adminChanges[0]).toMatchObject({ status: 'CONFIRMED', twoPerson: { skipped: true } });
      expect(r.body.user.roles.map((x: { code: string }) => x.code)).toEqual(['EMPLOYEE', 'SYSTEM_ADMIN']);
    });

    it('a skipped approver.* setting is applied at once with 200', async () => {
      await owner.$executeRaw`UPDATE users SET status = 'INACTIVE' WHERE id IN (SELECT user_id FROM user_roles WHERE role_id = ${roles.SYSTEM_ADMIN}::uuid AND user_id <> ${sa1.user.id}::uuid)`;
      const cto = await person(app, owner, roles, ['EMPLOYEE'], 'Solo CTO');
      const r = await sa1.c.put('/settings/approver.cto', { value: cto.user.id, reason: 'only one admin exists' });
      expect(r.status).toBe(200);
      expect(r.body).toMatchObject({ key: 'approver.cto', value: cto.user.id });
      const rows = await owner.$queryRaw<{ status: string; payload: any }[]>`SELECT status::text AS status, payload FROM pending_admin_changes WHERE change_type = 'SETTING'`;
      expect(rows).toHaveLength(1);
      expect(rows[0].status).toBe('CONFIRMED');
      expect(rows[0].payload.twoPerson.skipped).toBe(true);
    });

    it('every write left a verified audit chain', verifyChain);
  });
});
