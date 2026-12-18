import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { AuditAction } from '../src/audit/audit-actions';
import { AuditService } from '../src/audit/audit.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { ORIGIN, createTestApp, insertUser, ownerClient, principalHeader, resetDatabase } from './helpers';

/** HTTP conventions: envelope, Origin check, permissions, audit endpoints, bigint strings (SRS 5.2.1, 3.14). */
describe('API conventions (e2e)', () => {
  let app: INestApplication;
  let owner: PrismaClient;
  let userId: string;
  const as = (permissions: string[]) => principalHeader({ userId, name: 'Test User', permissions, sessionId: 'fam-9' });
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await createTestApp();
    owner = ownerClient();
  });
  afterAll(async () => {
    await owner.$disconnect();
    await app.close();
  });
  beforeEach(async () => {
    resetDatabase();
    userId = await insertUser(owner, 1);
  });

  const auditRows = () =>
    owner.$queryRaw<{ sequence: bigint; action: string; outcome: string; actor_id: string | null; session_id: string | null; after: any }[]>`
      SELECT sequence, action, outcome::text AS outcome, actor_id::text AS actor_id, session_id, "after" FROM audit_logs ORDER BY sequence`;

  describe('error envelope', () => {
    it('401 UNAUTHENTICATED for a protected route without a session', async () => {
      const r = await http().get('/api/v1/audit/logs').expect(401);
      expect(r.body).toMatchObject({ statusCode: 401, code: 'UNAUTHENTICATED', message: expect.any(String) });
      expect(r.body.details.requestId).toBe(r.headers['x-request-id']);
    });

    it('404 NOT_FOUND for an unknown route', async () => {
      const r = await http().get('/api/v1/nope').expect(404);
      expect(r.body).toMatchObject({ statusCode: 404, code: 'NOT_FOUND' });
    });

    it('400 VALIDATION_FAILED lists fields, rejects unknown properties and malformed JSON', async () => {
      const r = await http()
        .get('/api/v1/audit/logs?actorId=nope&pageSize=500')
        .set('x-test-principal', as(['audit.read']))
        .expect(400);
      expect(r.body.code).toBe('VALIDATION_FAILED');
      expect(r.body.details.fields).toEqual(expect.arrayContaining([expect.objectContaining({ field: 'actorId' }), expect.objectContaining({ field: 'pageSize' })]));
      const extra = await http()
        .get('/api/v1/audit/logs?bogus=1')
        .set('x-test-principal', as(['audit.read']))
        .expect(400);
      expect(extra.body.details.fields[0].field).toBe('bogus');
      const bad = await http()
        .post('/api/v1/audit/verify')
        .set('Origin', ORIGIN)
        .set('x-test-principal', as(['jobs.run']))
        .set('Content-Type', 'application/json')
        .send('{oops')
        .expect(400);
      expect(bad.body).toMatchObject({ code: 'VALIDATION_FAILED', message: 'Malformed JSON body' });
    });

    it('never leaks internals on a 500', async () => {
      const audit = app.get(AuditService);
      const spy = jest.spyOn(audit, 'record').mockRejectedValueOnce(new Error('password=hunter2 host=10.9.8.7'));
      const r = await http()
        .get('/api/v1/audit/logs')
        .set('x-test-principal', as(['audit.read']))
        .expect(500);
      spy.mockRestore();
      expect(r.body).toMatchObject({ statusCode: 500, code: 'INTERNAL_ERROR', message: 'Unexpected error' });
      expect(JSON.stringify(r.body)).not.toMatch(/hunter2|10\.9\.8\.7/);
      expect(await auditRows()).toHaveLength(0);
    });
  });

  describe('Origin allowlist for state-changing requests (FR-AUTH-007)', () => {
    it('403 FORBIDDEN for a missing or foreign Origin, and an access.denied row survives', async () => {
      for (const origin of [undefined, 'https://evil.example']) {
        const req = http()
          .post('/api/v1/audit/verify')
          .set('x-test-principal', as(['jobs.run']));
        const r = await (origin ? req.set('Origin', origin) : req).send({}).expect(403);
        expect(r.body).toMatchObject({ statusCode: 403, code: 'FORBIDDEN' });
      }
      await app.get(AuditService).flushDenied();
      const rows = await auditRows();
      expect(rows[0]).toMatchObject({ action: 'access.denied', outcome: 'DENIED' });
      expect(rows[0].after).toMatchObject({ errorCode: 'FORBIDDEN', input: { method: 'POST', path: '/api/v1/audit/verify' } });
    });

    it('accepts the configured origin and the API own origin outside production', async () => {
      await http()
        .post('/api/v1/audit/verify')
        .set('Origin', ORIGIN)
        .set('x-test-principal', as(['jobs.run']))
        .send({})
        .expect(200);
      const r = await http()
        .post('/api/v1/audit/verify')
        .set('Origin', 'http://127.0.0.1:1')
        .set('Host', '127.0.0.1:1')
        .set('x-test-principal', as(['jobs.run']))
        .send({});
      expect(r.status).toBe(200);
    });

    it('does not require Origin for GET', async () => {
      await http()
        .get('/api/v1/audit/chain')
        .set('x-test-principal', as(['jobs.run']))
        .expect(200);
    });
  });

  describe('permissions', () => {
    it('403 without the permission, with a DENIED row naming actor, route and session', async () => {
      const r = await http()
        .get('/api/v1/audit/logs')
        .set('x-test-principal', as(['assets.read']))
        .expect(403);
      expect(r.body.code).toBe('FORBIDDEN');
      const rows = await auditRows();
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ action: 'access.denied', outcome: 'DENIED', actor_id: userId, session_id: 'fam-9' });
      expect(rows[0].after.input).toMatchObject({ method: 'GET', path: '/api/v1/audit/logs', required: ['audit.read', 'audit.read.financial'] });
    });
  });

  describe('audit endpoints', () => {
    it('lists with filters, paginates, returns sequence as a string and writes one audit.view row per search', async () => {
      const audit = app.get(AuditService);
      const prisma = app.get(PrismaService);
      for (let i = 0; i < 5; i++) await prisma.runInTx(() => audit.record({ action: AuditAction.ASSET_CREATE, entityType: 'asset', after: { i } }));
      await prisma.runInTx(() => audit.record({ action: AuditAction.ASSIGNMENT_CREATE, entityType: 'assignment' }));

      const r = await http()
        .get('/api/v1/audit/logs?action=asset.create&pageSize=2&page=2&order=asc')
        .set('x-test-principal', as(['audit.read']))
        .expect(200);
      expect(r.body).toMatchObject({ total: 5, page: 2, pageSize: 2 });
      expect(r.body.items.map((x: { sequence: string }) => x.sequence)).toEqual(['3', '4']);
      expect(typeof r.body.items[0].sequence).toBe('string');
      expect(r.body.items[0]).toMatchObject({ action: 'asset.create', entityType: 'asset', outcome: 'SUCCESS' });

      const prefix = await http()
        .get('/api/v1/audit/logs?action=assignment.')
        .set('x-test-principal', as(['audit.read']))
        .expect(200);
      expect(prefix.body.total).toBe(1);

      const views = (await auditRows()).filter((x) => x.action === 'audit.view');
      expect(views).toHaveLength(2);
      expect(views[0].after).toMatchObject({ filters: { action: 'asset.create' }, rowCount: 2, total: 5 });
      expect(views[0].actor_id).toBe(userId);
    });

    it('POST /audit/logs/export needs audit.export and a reason, returns a CSV and writes one audit.export row with the reason', async () => {
      const audit = app.get(AuditService);
      const prisma = app.get(PrismaService);
      await prisma.runInTx(() => audit.record({ action: AuditAction.ASSET_CREATE, entityType: 'asset', after: { name: '=1+1' } }));
      const post = (perms: string[], body: object) => http().post('/api/v1/audit/logs/export').set('Origin', ORIGIN).set('x-test-principal', as(perms)).send(body);
      await post(['audit.read'], { reason: 'quarterly review of asset changes' }).expect(403);
      await post(['audit.export', 'audit.read'], { reason: 'short' }).expect(400);
      const r = await post(['audit.export', 'audit.read'], { action: 'asset.create', reason: 'quarterly review of asset changes' }).expect(200);
      expect(r.headers['content-type']).toMatch(/text\/csv/);
      expect(r.text).toContain('asset.create');
      const rows = await auditRows();
      const exp = rows.filter((x) => x.action === 'audit.export');
      expect(exp).toHaveLength(1);
      expect(exp[0].after).toMatchObject({ rowCount: 1, filters: { action: 'asset.create' } });
    });

    it('audit.read.financial alone sees only financial entities and no ip or request id', async () => {
      const audit = app.get(AuditService);
      const prisma = app.get(PrismaService);
      await prisma.runInTx(() => audit.record({ action: AuditAction.ASSET_CREATE, entityType: 'asset' }));
      await prisma.runInTx(() => audit.record({ action: AuditAction.PURCHASE_APPROVE, entityType: 'purchase_order' }));
      const r = await http()
        .get('/api/v1/audit/logs')
        .set('x-test-principal', as(['audit.read.financial']))
        .expect(200);
      expect(r.body.items.map((x: { entityType: string }) => x.entityType)).toEqual(['purchase_order']);
      expect(r.body.items[0]).toMatchObject({ ip: null, requestId: null, userAgent: null });
    });

    it('POST /audit/verify needs jobs.run, returns the report and writes an audit.verify row', async () => {
      await http()
        .post('/api/v1/audit/verify')
        .set('Origin', ORIGIN)
        .set('x-test-principal', as(['audit.read']))
        .send({})
        .expect(403);
      const r = await http()
        .post('/api/v1/audit/verify')
        .set('Origin', ORIGIN)
        .set('x-test-principal', as(['jobs.run']))
        .send({})
        .expect(200);
      expect(r.body).toMatchObject({ ok: true, code: null, breaks: [] });
      const rows = await auditRows();
      const verify = rows.find((x) => x.action === 'audit.verify')!;
      expect(verify.after).toMatchObject({ ok: true });
      const status = await http()
        .get('/api/v1/audit/chain')
        .set('x-test-principal', as(['jobs.run']))
        .expect(200);
      expect(status.body.lastVerification.result).toMatchObject({ ok: true });
      expect(Number(status.body.headSequence)).toBeGreaterThanOrEqual(1);
    });

    it('reports the broken sequence through the endpoint', async () => {
      const audit = app.get(AuditService);
      const prisma = app.get(PrismaService);
      for (let i = 0; i < 4; i++) await prisma.runInTx(() => audit.record({ action: AuditAction.ASSET_CREATE, entityType: 'asset', after: { i } }));
      await owner.$transaction(async (tx) => {
        await tx.$executeRawUnsafe('ALTER TABLE audit_logs DISABLE TRIGGER USER');
        await tx.$executeRawUnsafe(`UPDATE audit_logs SET "after" = '{"i":99}'::jsonb WHERE sequence = 2`);
        await tx.$executeRawUnsafe('ALTER TABLE audit_logs ENABLE TRIGGER USER');
      });
      const r = await http()
        .post('/api/v1/audit/verify')
        .set('Origin', ORIGIN)
        .set('x-test-principal', as(['jobs.run']))
        .send({})
        .expect(200);
      expect(r.body).toMatchObject({ ok: false, code: 'AUDIT_CHAIN_BROKEN', firstBreakSequence: '2' });
      expect(r.body.breaks[0]).toMatchObject({ sequence: '2', kind: 'ROW_HASH' });
    });

    it('exposes no endpoint that edits or deletes audit rows (FR-AUD-012, FR-AUD-036)', async () => {
      for (const method of ['put', 'patch', 'delete'] as const) {
        const r = await http()
          [method]('/api/v1/audit/logs/1')
          .set('Origin', ORIGIN)
          .set('x-test-principal', as(['audit.read', 'audit.export', 'jobs.run', 'settings.manage']));
        expect(r.status).toBe(404);
      }
    });
  });

  describe('settings endpoints', () => {
    const put = (key: string, body: object, perms = ['settings.manage']) => http().put(`/api/v1/settings/${key}`).set('Origin', ORIGIN).set('x-test-principal', as(perms)).send(body);

    it('public settings need no login and fall back to the code defaults', async () => {
      const r = await http().get('/api/v1/settings/public').expect(200);
      expect(r.body).toMatchObject({ 'asset.threshold': 10000, 'loan.periodWorkingDays': 5, 'calendar.weekend': ['SAT', 'SUN'], 'company.currency': 'PKR' });
      expect(r.body['approver.cto']).toBeUndefined();
    });

    it('PUT writes the value, an audited row with before and after and the reason', async () => {
      const r = await put('asset.threshold', { value: 25000, reason: 'Board decision 2026-12' }).expect(200);
      expect(r.body).toMatchObject({ key: 'asset.threshold', value: 25000, source: 'COMPANY' });
      const pub = await http().get('/api/v1/settings/public').expect(200);
      expect(pub.body['asset.threshold']).toBe(25000);
      const rows = await owner.$queryRaw<{ action: string; reason: string; before: any; after: any; actor_id: string; entity_id: string }[]>`
        SELECT action, reason, "before", "after", actor_id::text AS actor_id, entity_id::text AS entity_id FROM audit_logs WHERE action = 'setting.update'`;
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ reason: 'Board decision 2026-12', before: { key: 'asset.threshold', value: 10000 }, after: { key: 'asset.threshold', value: 25000 }, actor_id: userId });
      const stored = await owner.$queryRaw<
        { n: bigint; updated_by_id: string; value_type: string }[]
      >`SELECT count(*) AS n, max(updated_by_id::text) AS updated_by_id, max(value_type) AS value_type FROM settings WHERE key = 'asset.threshold'`;
      expect(stored[0]).toMatchObject({ n: 1n, updated_by_id: userId, value_type: 'money' });
      // a second write updates the same row and records the previous value
      await put('asset.threshold', { value: 30000, reason: 'Second change here' }).expect(200);
      const again = await owner.$queryRaw<{ before: any }[]>`SELECT "before" FROM audit_logs WHERE action = 'setting.update' ORDER BY sequence DESC LIMIT 1`;
      expect(again[0].before.value).toBe(25000);
      expect(Number((await owner.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM settings`)[0].n)).toBe(1);
    });

    it('requires settings.manage and a reason of 10 to 1,000 characters; wrong types are 400', async () => {
      await put('asset.threshold', { value: 1, reason: 'long enough reason' }, ['settings.read']).expect(403);
      await put('asset.threshold', { value: 1 }).expect(400);
      await put('asset.threshold', { value: 1, reason: 'short' }).expect(400);
      const wrong = await put('asset.threshold', { value: 'ten', reason: 'long enough reason' }).expect(400);
      expect(wrong.body.code).toBe('VALIDATION_FAILED');
      expect(wrong.body.details.fields[0].field).toBe('value');
      await put('no.such.key', { value: 1, reason: 'long enough reason' }).expect(400);
      await put('approval.reminderDays', { value: 1.5, reason: 'long enough reason' }).expect(400);
      expect(Number((await owner.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM settings`)[0].n)).toBe(0);
    });

    it('a failed validation leaves no setting row and no setting.update audit row', async () => {
      await put('asset.threshold', { value: -5, reason: 'long enough reason' }).expect(400);
      const rows = (await auditRows()).filter((r) => r.action === 'setting.update');
      expect(rows).toHaveLength(0);
    });

    it('category overrides win, only on keys that allow them, and can be removed', async () => {
      const cat = await owner.$queryRaw<{ id: string }[]>`INSERT INTO categories (name, kind) VALUES ('Laptops', 'CONSUMABLE') RETURNING id::text AS id`;
      await put('asset.threshold', { value: 20000, reason: 'company default' }).expect(200);
      await put('asset.threshold', { value: 5000, categoryId: cat[0].id, reason: 'laptops are cheaper' }).expect(200);
      await put('urgent.maxValue', { value: 1, categoryId: cat[0].id, reason: 'not overridable' }).expect(400);
      await put('asset.threshold', { value: 1, categoryId: '11111111-1111-4111-8111-111111111111', reason: 'unknown category' }).expect(400);

      const all = await http()
        .get(`/api/v1/settings?categoryId=${cat[0].id}`)
        .set('x-test-principal', as(['settings.read']))
        .expect(200);
      const t = all.body.items.find((s: { key: string }) => s.key === 'asset.threshold');
      expect(t).toMatchObject({ value: 5000, source: 'CATEGORY', categoryId: cat[0].id });
      const company = await http()
        .get('/api/v1/settings')
        .set('x-test-principal', as(['settings.read']))
        .expect(200);
      expect(company.body.items.find((s: { key: string }) => s.key === 'asset.threshold')).toMatchObject({ value: 20000, source: 'COMPANY' });
      expect(company.body.items.find((s: { key: string }) => s.key === 'retention.auditYears')).toMatchObject({ value: 7, source: 'DEFAULT' });

      await http()
        .delete(`/api/v1/settings/asset.threshold?categoryId=${cat[0].id}&reason=drop%20the%20override`)
        .set('Origin', ORIGIN)
        .set('x-test-principal', as(['settings.manage']))
        .expect(200);
      const after = await http()
        .get(`/api/v1/settings?categoryId=${cat[0].id}`)
        .set('x-test-principal', as(['settings.read']))
        .expect(200);
      expect(after.body.items.find((s: { key: string }) => s.key === 'asset.threshold')).toMatchObject({ value: 20000, source: 'COMPANY' });
      await http()
        .delete(`/api/v1/settings/asset.threshold?categoryId=${cat[0].id}&reason=drop%20the%20override`)
        .set('Origin', ORIGIN)
        .set('x-test-principal', as(['settings.manage']))
        .expect(404);
    });

    it('approver.* must point at a user who exists and is not inactive (FR-MDS-013)', async () => {
      const inactive = await insertUser(owner, 2, 'INACTIVE');
      await put('approver.cto', { value: inactive, reason: 'long enough reason' }).expect(400);
      await put('approver.cto', { value: '22222222-2222-4222-8222-222222222222', reason: 'long enough reason' }).expect(400);
      await put('approver.cto', { value: userId, reason: 'long enough reason' }).expect(200);
    });

    it('30 parallel writes to one key use ON CONFLICT on the partial index and leave one row', async () => {
      const results = await Promise.all(Array.from({ length: 30 }, (_, i) => put('urgent.flagCount', { value: i + 1, reason: `parallel write ${i}` })));
      expect(results.map((r) => r.status)).toEqual(Array(30).fill(200));
      const rows = await owner.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM settings WHERE key = 'urgent.flagCount'`;
      expect(Number(rows[0].n)).toBe(1);
      const audits = await owner.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM audit_logs WHERE action = 'setting.update'`;
      expect(Number(audits[0].n)).toBe(30);
      const v = await http()
        .post('/api/v1/audit/verify')
        .set('Origin', ORIGIN)
        .set('x-test-principal', as(['jobs.run']))
        .send({})
        .expect(200);
      expect(v.body.ok).toBe(true);
      expect(v.body.checked).toBeGreaterThanOrEqual(30);
    });

    it('parallel creates of the same category override (partial index uq_settings_category) leave one row', async () => {
      const cat = await owner.$queryRaw<{ id: string }[]>`INSERT INTO categories (name, kind) VALUES ('Monitors', 'CONSUMABLE') RETURNING id::text AS id`;
      const results = await Promise.all(Array.from({ length: 15 }, (_, i) => put('alert.warrantyDays', { value: 10 + i, categoryId: cat[0].id, reason: `parallel override ${i}` })));
      expect(results.map((r) => r.status)).toEqual(Array(15).fill(200));
      const rows = await owner.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM settings WHERE key = 'alert.warrantyDays' AND category_id IS NOT NULL`;
      expect(Number(rows[0].n)).toBe(1);
    });
  });
});
