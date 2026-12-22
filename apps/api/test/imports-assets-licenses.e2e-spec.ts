import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AuditService } from '../src/audit/audit.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { ORIGIN, ownerClient } from './helpers';
import { Person, createRbacApp, freshRbacWorld, person } from './rbac-helpers';

process.env.ATTACHMENT_DIR = mkdtempSync(join(tmpdir(), 'import-assets-e2e-'));

describe('asset and license CSV imports are reachable through the shared import service (FR-AST-024, FR-MDS-023)', () => {
  let app: INestApplication;
  let owner: PrismaClient;
  let prisma: PrismaService;
  let sa: Person;
  let itm: Person;
  let emp: Person;

  beforeAll(async () => {
    ({ app } = await createRbacApp());
    owner = ownerClient();
    const roles = await freshRbacWorld(app);
    prisma = app.get(PrismaService);
    sa = await person(app, owner, roles, ['SYSTEM_ADMIN'], 'Sam Sysadmin');
    itm = await person(app, owner, roles, ['IT_ASSET_MANAGER'], 'Ivy IT');
    emp = await person(app, owner, roles, ['EMPLOYEE'], 'Eli Employee');
    const cat = (await sa.c.post('/categories', { name: 'Import Laptops', kind: 'ASSET', tagPrefix: 'IML', usefulLifeMonths: 36 })).body.id;
    expect((await sa.c.post('/categories', { name: 'Import Subscriptions', kind: 'LICENSE' })).status).toBe(201);
    expect((await itm.c.post('/item-models', { categoryId: cat, name: 'Import ThinkPad', isSerialised: true, defaultUnitCost: '150000.00' })).status).toBe(201);
    const site = (await sa.c.post('/locations', { name: 'Import Site', type: 'SITE' })).body.id;
    const building = (await sa.c.post('/locations', { name: 'Import Building', type: 'BUILDING', parentId: site })).body.id;
    const floor = (await sa.c.post('/locations', { name: 'Import Floor', type: 'FLOOR', parentId: building, floorNumber: 1 })).body.id;
    expect((await sa.c.post('/locations', { name: 'Import Room', type: 'ROOM', parentId: floor })).status).toBe(201);
    expect((await itm.c.post('/vendors', { name: 'Import Vendor' })).status).toBe(201);
  });
  afterAll(async () => {
    await app.get(AuditService).flushDenied();
    await prisma.$disconnect();
    await owner.$disconnect();
    await app.close();
  });

  const csv = (...lines: string[]) => Buffer.from(lines.join('\r\n') + '\r\n', 'utf8');
  const post = (p: Person, entity: string, file: Buffer, dryRun: boolean) =>
    p.c.agent
      .post(`/api/v1/imports/${entity}`)
      .set('Origin', ORIGIN)
      .set('X-Forwarded-For', '10.8.8.9')
      .field('dryRun', String(dryRun))
      .attach('file', file, { filename: 'data.csv', contentType: 'text/csv' });

  describe('assets', () => {
    const header = 'item_model,serial,condition,location,purchase_date,purchase_cost,currency,vendor';
    const good = csv(header, 'Import ThinkPad,IMP-A1,new,Import Room,2026-02-01,150000,PKR,Import Vendor', 'Import ThinkPad,IMP-A2,good,Import Room,,,,');

    it('is an offered entity with a template, and the permission is enforced', async () => {
      const t = await itm.c.agent.get('/api/v1/imports/assets/template');
      expect(t.status).toBe(200);
      expect((await post(emp, 'assets', good, true)).status).toBe(403);
    });

    it('dry run lists row errors and writes nothing', async () => {
      const bad = csv(header, 'Import ThinkPad,IMP-B1,new,Import Room,,,,', 'Nothing Like It,IMP-B2,new,Import Room,,,,', 'Import ThinkPad,IMP-B3,new,Nowhere,,,,');
      const r = await post(itm, 'assets', bad, true);
      expect(r.status).toBe(200);
      expect(r.body).toMatchObject({ entity: 'assets', dryRun: true, totalRows: 3, rejected: 2 });
      expect(await owner.asset.count({ where: { serial: { startsWith: 'IMP-B' } } })).toBe(0);
    });

    it('creates the assets in one batch after the same file passed a dry run', async () => {
      const dry = await post(itm, 'assets', good, true);
      expect(dry.body).toMatchObject({ status: 'VALIDATED', toCreate: 2, rejected: 0 });
      const real = await post(itm, 'assets', good, false);
      expect(real.status).toBe(201);
      expect(real.body).toMatchObject({ dryRun: false, status: 'APPLIED', created: 2, sourceBatchId: dry.body.id });
      const note = await owner.notification.findFirst({ where: { userId: itm.user.id, type: 'IMPORT_FINISHED', entityId: real.body.id } });
      expect(note?.message).toBe('Import assets: 2 created, 0 updated, 0 rejected.');
      const rows = await owner.asset.findMany({ where: { serial: { startsWith: 'IMP-A' } }, orderBy: { serial: 'asc' } });
      expect(rows).toHaveLength(2);
      expect(rows[0].tag).toMatch(/^OFT-IML-/);
      const audit = await owner.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM audit_logs WHERE entity_id = ${rows[0].id}::uuid AND action = 'asset.create'`;
      expect(Number(audit[0].n)).toBe(1);
      // A second file with a serial that now exists is rejected on its dry run.
      const dup = await post(itm, 'assets', csv(header, 'Import ThinkPad,IMP-A1,new,Import Room,,,,'), true);
      expect(dup.body.rejected).toBe(1);
    });
  });

  describe('licenses', () => {
    const header = 'name,category,vendor,license_type,seats_bought,cost_per_seat,currency,billing_cycle,start_date,renewal_date,auto_renew,owner_email';
    const owned = () => `${itm.user.email}`;

    it('is an offered entity with a template and a permission', async () => {
      expect((await itm.c.agent.get('/api/v1/imports/licenses/template')).status).toBe(200);
      expect((await post(emp, 'licenses', csv(header, 'X,Import Subscriptions,,PER_SEAT,1,1,PKR,MONTHLY,2026-01-01,2027-01-01,true,'), true)).status).toBe(403);
    });

    it('reports bad rows by column and writes nothing', async () => {
      const bad = csv(
        header,
        'Bad One,No Such Category,,PER_SEAT,5,10.00,PKR,YEARLY,2026-01-01,2027-01-01,true,',
        'Bad Two,Import Subscriptions,,PER_SEAT,5,10.00,PKR,YEARLY,2026-01-01,,true,',
        'Bad Three,Import Subscriptions,Missing Vendor,PER_SEAT,five,10.00,PKR,YEARLY,2026-01-01,2027-01-01,true,',
        '=cmd|calc,Import Subscriptions,,PER_SEAT,5,10.00,PKR,YEARLY,2026-01-01,2027-01-01,true,',
      );
      const r = await post(itm, 'licenses', bad, true);
      expect(r.status).toBe(200);
      expect(r.body).toMatchObject({ totalRows: 4, rejected: 4 });
      expect(await owner.softwareLicense.count({ where: { name: { startsWith: 'Bad ' } } })).toBe(0);
    });

    it('creates new licenses and updates an existing one by name, but never below the seats assigned', async () => {
      const first = csv(
        header,
        `Import Jira,Import Subscriptions,Import Vendor,PER_SEAT,10,1500.00,PKR,YEARLY,2026-01-01,2027-01-01,true,${owned()}`,
        'Import Server,Import Subscriptions,,SERVER,1,5000.00,PKR,ONE_TIME,2026-01-01,,false,',
      );
      expect((await post(itm, 'licenses', first, true)).body).toMatchObject({ toCreate: 2, toUpdate: 0, rejected: 0 });
      const real = await post(itm, 'licenses', first, false);
      expect(real.body).toMatchObject({ status: 'APPLIED', created: 2, updated: 0 });
      const jira = await owner.softwareLicense.findFirstOrThrow({ where: { name: 'Import Jira' } });
      expect(jira).toMatchObject({ seatsBought: 10, seatsAssigned: 0, currency: 'PKR' });
      expect(jira.ownerId).toBe(itm.user.id);

      const seat = await itm.c.post(`/licenses/${jira.id}/seats`, { userId: emp.user.id });
      expect(seat.status).toBe(201);
      const lower = csv(header, `Import Jira,Import Subscriptions,Import Vendor,PER_SEAT,0,1500.00,PKR,YEARLY,2026-01-01,2027-01-01,true,${owned()}`);
      const blocked = await post(itm, 'licenses', lower, true);
      expect(blocked.body.rejected).toBe(1);

      const more = csv(header, `Import Jira,Import Subscriptions,Import Vendor,PER_SEAT,25,1600.00,PKR,YEARLY,2026-01-01,2027-01-01,true,${owned()}`);
      expect((await post(itm, 'licenses', more, true)).body).toMatchObject({ toCreate: 0, toUpdate: 1 });
      expect((await post(itm, 'licenses', more, false)).body).toMatchObject({ status: 'APPLIED', created: 0, updated: 1 });
      expect(await owner.softwareLicense.findFirstOrThrow({ where: { name: 'Import Jira' } })).toMatchObject({ seatsBought: 25, seatsAssigned: 1 });
    });
  });
});
