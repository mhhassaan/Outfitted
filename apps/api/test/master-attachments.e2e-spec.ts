import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { mkdtempSync, readdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { AuditService } from '../src/audit/audit.service';
import { AttachmentOwnerRegistry } from '../src/master/attachments/attachment-owner.registry';
import { AttachmentScanner } from '../src/master/attachments/attachment-scanner';
import { PrismaService } from '../src/prisma/prisma.service';
import { ORIGIN, ownerClient } from './helpers';
import { Person, auditActions, countAudit, createRbacApp, freshRbacWorld, person } from './rbac-helpers';

const dir = mkdtempSync(join(tmpdir(), 'attach-e2e-'));
process.env.ATTACHMENT_DIR = dir;

const PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n');
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c6300010000050001', 'hex');
const REASON = 'uploaded the wrong scan';

describe('attachments (FR-MDS-018, FR-MDS-019)', () => {
  let app: INestApplication;
  let owner: PrismaClient;
  let roles: Record<string, string>;
  let itm: Person;
  let fin: Person;
  let emp: Person;
  let sa: Person;
  let vendorId: string;
  let assetOwnerId: string;
  const readable = new Set<string>();
  const writers = new Set<string>();

  beforeAll(async () => {
    ({ app } = await createRbacApp());
    owner = ownerClient();
    roles = await freshRbacWorld(app);
    sa = await person(app, owner, roles, ['SYSTEM_ADMIN'], 'Sam Sysadmin');
    itm = await person(app, owner, roles, ['IT_ASSET_MANAGER'], 'Ivy IT');
    fin = await person(app, owner, roles, ['FINANCE'], 'Fay Finance');
    emp = await person(app, owner, roles, ['EMPLOYEE'], 'Eli Employee');
    vendorId = (await itm.c.post('/vendors', { name: 'Doc Vendor' })).body.id;
    assetOwnerId = '11111111-1111-4111-8111-111111111111';
    // The assets slice registers its own handler like this (parent scope check on every route).
    app.get(AttachmentOwnerRegistry).register({
      ownerType: 'ASSET',
      canRead: async (_p, id) => readable.has(id),
      canWrite: async (p, id) => p.permissions.has('assets.assign') || writers.has(`${p.userId}:${id}`),
    });
    readable.add(assetOwnerId);
  });
  afterAll(async () => {
    await app.get(AuditService).flushDenied();
    await app.get(PrismaService).$disconnect();
    await owner.$disconnect();
    await app.close();
  });

  const upload = (p: Person, file: Buffer | null, name: string, fields: Record<string, string>, type?: string) => {
    let r = p.c.agent.post('/api/v1/attachments').set('Origin', ORIGIN).set('X-Forwarded-For', '10.9.9.9');
    for (const [k, v] of Object.entries(fields)) r = r.field(k, v);
    if (file) r = r.attach('file', file, { filename: name, contentType: type });
    return r;
  };
  const down = (p: Person, id: string) =>
    p.c.agent
      .get(`/api/v1/attachments/${id}/download`)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (d: Buffer) => chunks.push(d));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
  const files = (): string[] => readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((f) => /\.(pdf|png)$/.test(f) && !f.includes('.removed'));

  it('uploads a PDF to a vendor: sniffed, stored under a random name, audited', async () => {
    const r = await upload(itm, PDF, 'Certificate 2026.pdf', { ownerType: 'VENDOR', ownerId: vendorId, kind: 'CERTIFICATE' }, 'application/pdf');
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ name: 'Certificate 2026.pdf', size: PDF.length, contentType: 'application/pdf', ownerType: 'VENDOR', kind: 'CERTIFICATE' });
    const row = await owner.$queryRaw<{ storage_key: string; sha256: string }[]>`SELECT storage_key, sha256 FROM attachments WHERE id = ${r.body.id}::uuid`;
    expect(row[0].storage_key).toMatch(/^[0-9a-f]{2}\/[0-9a-f]{32}\.pdf$/);
    expect(row[0].storage_key).not.toContain('Certificate');
    expect(existsSync(join(dir, row[0].storage_key))).toBe(true);
    expect(await auditActions(owner, r.body.id)).toEqual(['attachment.upload']);
    const d = await down(emp, r.body.id);
    expect(d.status).toBe(200);
    expect(d.headers['content-disposition']).toContain('Certificate 2026.pdf');
    expect(d.headers['content-disposition']).toMatch(/^attachment;/);
    expect(d.headers['x-content-type-options']).toBe('nosniff');
    expect((d.body as Buffer).equals(PDF)).toBe(true);
    const list = await emp.c.get(`/attachments?filter[ownerType]=VENDOR&filter[ownerId]=${vendorId}`);
    expect(list.status).toBe(200);
    expect(list.body).toHaveLength(1);
  });

  it('refuses wrong content, mismatched names, spreadsheets, oversize files and missing files', async () => {
    const pngAsPdf = await upload(itm, PNG, 'photo.pdf', { ownerType: 'VENDOR', ownerId: vendorId }, 'application/pdf');
    expect(pngAsPdf.status).toBe(400);
    expect(pngAsPdf.body.code).toBe('VALIDATION_FAILED');
    const csv = await upload(itm, Buffer.from('a,b\n1,2\n'), 'list.csv', { ownerType: 'VENDOR', ownerId: vendorId }, 'text/csv');
    expect(csv.status).toBe(400);
    const exe = await upload(itm, Buffer.from('MZ\x90\x00\x03not a document'), 'tool.pdf', { ownerType: 'VENDOR', ownerId: vendorId }, 'application/pdf');
    expect(exe.status).toBe(415);
    expect(exe.body.code).toBe('FILE_TYPE_NOT_ALLOWED');
    const big = await upload(itm, Buffer.concat([PDF, Buffer.alloc(10 * 1024 * 1024)]), 'big.pdf', { ownerType: 'VENDOR', ownerId: vendorId }, 'application/pdf');
    expect(big.status).toBe(413);
    expect(big.body.code).toBe('FILE_TOO_LARGE');
    const none = await upload(itm, null, 'x', { ownerType: 'VENDOR', ownerId: vendorId });
    expect(none.status).toBe(400);
    expect(files()).toHaveLength(1); // nothing from the refused uploads was kept
  });

  it('answers 404 for unknown owner types, missing records and records the parent hides; 403 without write rights', async () => {
    expect((await upload(itm, PDF, 'a.pdf', { ownerType: 'WIDGET', ownerId: vendorId }, 'application/pdf')).status).toBe(400); // not in the fixed registry list
    expect((await upload(itm, PDF, 'a.pdf', { ownerType: 'VENDOR', ownerId: '22222222-2222-4222-8222-222222222222' }, 'application/pdf')).status).toBe(404);
    expect((await upload(itm, PDF, 'a.pdf', { ownerType: 'TICKET', ownerId: vendorId }, 'application/pdf')).status).toBe(404); // registered type, no handler yet
    readable.delete(assetOwnerId);
    expect((await upload(itm, PDF, 'a.pdf', { ownerType: 'ASSET', ownerId: assetOwnerId }, 'application/pdf')).status).toBe(404);
    expect((await itm.c.get(`/attachments?filter[ownerType]=ASSET&filter[ownerId]=${assetOwnerId}`)).status).toBe(404);
    readable.add(assetOwnerId);
    expect((await upload(emp, PDF, 'a.pdf', { ownerType: 'VENDOR', ownerId: vendorId }, 'application/pdf')).status).toBe(403);
    expect((await emp.c.get('/attachments?filter[ownerType]=VENDOR')).status).toBe(400);
    expect((await emp.c.get('/attachments/00000000-0000-4000-8000-000000000000/download')).status).toBe(404);
  });

  it('runs the parent scope hook: write on the parent (or being its creator), or attachments.manage, decides', async () => {
    expect((await upload(emp, PDF, 'a.pdf', { ownerType: 'ASSET', ownerId: assetOwnerId }, 'application/pdf')).status).toBe(403);
    writers.add(`${emp.user.id}:${assetOwnerId}`);
    expect((await upload(emp, PDF, 'a.pdf', { ownerType: 'ASSET', ownerId: assetOwnerId }, 'application/pdf')).status).toBe(201);
    writers.clear();
    const viaManage = await upload(fin, PDF, 'b.pdf', { ownerType: 'ASSET', ownerId: assetOwnerId }, 'application/pdf');
    expect(viaManage.status).toBe(201);
    expect((await emp.c.agent.delete(`/api/v1/attachments/${viaManage.body.id}`).set('Origin', ORIGIN).send({ reason: REASON })).status).toBe(403);
    expect((await fin.c.agent.delete(`/api/v1/attachments/${viaManage.body.id}`).set('Origin', ORIGIN).send({ reason: REASON })).status).toBe(204);
  });

  it('gates INVOICE and QUOTE files behind assets.cost.read or reports.finance and audits invoice views', async () => {
    const inv = (await upload(itm, PDF, 'inv.pdf', { ownerType: 'VENDOR', ownerId: vendorId, kind: 'INVOICE' }, 'application/pdf')).body;
    const quote = (await upload(itm, PNG, 'q.png', { ownerType: 'VENDOR', ownerId: vendorId, kind: 'QUOTE' }, 'image/png')).body;
    expect(inv.id).toBeDefined();
    const listEmp = await emp.c.get(`/attachments?filter[ownerType]=VENDOR&filter[ownerId]=${vendorId}`);
    expect(listEmp.body.map((a: { kind: string }) => a.kind)).toEqual(['CERTIFICATE']);
    expect((await emp.c.get(`/attachments?filter[ownerType]=VENDOR&filter[ownerId]=${vendorId}`)).body).toHaveLength(1);
    const listIt = await itm.c.get(`/attachments?filter[ownerType]=VENDOR&filter[ownerId]=${vendorId}`);
    expect(listIt.body.map((a: { kind: string }) => a.kind).sort()).toEqual(['CERTIFICATE', 'INVOICE', 'QUOTE']);
    expect((await down(emp, inv.id)).status).toBe(403);
    expect((await down(emp, quote.id)).status).toBe(403);
    const before = await countAudit(owner, 'attachment.view.invoice');
    expect((await down(fin, inv.id)).status).toBe(200);
    expect((await down(itm, inv.id)).status).toBe(200);
    expect(await countAudit(owner, 'attachment.view.invoice')).toBe(before + 2);
    expect((await down(fin, quote.id)).status).toBe(200);
    expect(await countAudit(owner, 'attachment.view.invoice')).toBe(before + 2); // only INVOICE is audited
    expect((await down(fin, inv.id)).headers['content-type']).toBe('application/pdf');
  });

  it('limits a record to Setting attach.maxPerOwner (422 FILE_REJECTED)', async () => {
    const v = (await itm.c.post('/vendors', { name: 'Limit Vendor' })).body.id;
    expect((await sa.c.put('/settings/attach.maxPerOwner', { value: 2, reason: REASON })).status).toBe(200);
    for (let i = 0; i < 2; i++) expect((await upload(itm, PDF, `${i}.pdf`, { ownerType: 'VENDOR', ownerId: v }, 'application/pdf')).status).toBe(201);
    const third = await upload(itm, PDF, '3.pdf', { ownerType: 'VENDOR', ownerId: v }, 'application/pdf');
    expect(third.status).toBe(422);
    expect(third.body.code).toBe('FILE_REJECTED');
    expect(third.body.details).toMatchObject({ limit: 2, count: 2 });
    expect((await sa.c.put('/settings/attach.maxPerOwner', { value: 20, reason: REASON })).status).toBe(200);
  });

  it('removes with a reason: row gone, file retired, audit row kept; 403 and 404 paths', async () => {
    const a = (await upload(itm, PDF, 'gone.pdf', { ownerType: 'VENDOR', ownerId: vendorId }, 'application/pdf')).body;
    const key = (await owner.$queryRaw<{ storage_key: string }[]>`SELECT storage_key FROM attachments WHERE id = ${a.id}::uuid`)[0].storage_key;
    expect((await emp.c.agent.delete(`/api/v1/attachments/${a.id}`).set('Origin', ORIGIN).send({ reason: REASON })).status).toBe(403);
    expect((await itm.c.del(`/attachments/${a.id}`)).status).toBe(400); // reason required
    const del = await itm.c.agent.delete(`/api/v1/attachments/${a.id}`).set('Origin', ORIGIN).send({ reason: REASON });
    expect(del.status).toBe(204);
    expect(await owner.$queryRaw`SELECT 1 FROM attachments WHERE id = ${a.id}::uuid`).toHaveLength(0);
    expect(existsSync(join(dir, key))).toBe(false);
    expect(await auditActions(owner, a.id)).toEqual(['attachment.upload', 'attachment.remove']);
    expect((await down(itm, a.id)).status).toBe(404);
    expect((await itm.c.agent.delete('/api/v1/attachments/00000000-0000-4000-8000-000000000000').set('Origin', ORIGIN).send({ reason: REASON })).status).toBe(404);
  });

  it('rejects a file the antivirus hook flags (422 FILE_REJECTED) when ATTACH_SCAN is on', async () => {
    const { app: scanApp } = await (async () => {
      const { Test } = await import('@nestjs/testing');
      const { AppModule } = await import('../src/app.module');
      const { APP_CONFIG } = await import('../src/config');
      const { setupApp } = await import('../src/setup');
      const { testConfig } = await import('./helpers');
      const { HeaderPermissionChecker } = await import('./helpers');
      const { PermissionChecker } = await import('../src/common/permissions');
      const mod = await Test.createTestingModule({ imports: [AppModule] })
        .overrideProvider(APP_CONFIG)
        .useValue(testConfig({ ATTACH_SCAN: 'true', ATTACHMENT_DIR: dir }))
        .overrideProvider(AttachmentScanner)
        .useValue({ scan: async (b: Buffer) => (b.includes(Buffer.from('EICAR')) ? { clean: false, signature: 'Eicar-Test' } : { clean: true }) })
        .overrideProvider(PermissionChecker)
        .useClass(HeaderPermissionChecker)
        .compile();
      const a = mod.createNestApplication();
      setupApp(a);
      await a.init();
      return { app: a };
    })();
    const header = JSON.stringify({ userId: sa.user.id, name: 'x', permissions: ['attachments.manage'] });
    const infected = Buffer.concat([PDF, Buffer.from('EICAR')]);
    const bad = await request(scanApp.getHttpServer())
      .post('/api/v1/attachments')
      .set('Origin', ORIGIN)
      .set('x-test-principal', header)
      .field('ownerType', 'VENDOR')
      .field('ownerId', vendorId)
      .attach('file', infected, { filename: 'v.pdf', contentType: 'application/pdf' });
    expect(bad.status).toBe(422);
    expect(bad.body.code).toBe('FILE_REJECTED');
    const good = await request(scanApp.getHttpServer())
      .post('/api/v1/attachments')
      .set('Origin', ORIGIN)
      .set('x-test-principal', header)
      .field('ownerType', 'VENDOR')
      .field('ownerId', vendorId)
      .attach('file', PDF, { filename: 'ok.pdf', contentType: 'application/pdf' });
    expect(good.status).toBe(201);
    await scanApp.get(PrismaService).$disconnect();
    await scanApp.close();
  });
});
