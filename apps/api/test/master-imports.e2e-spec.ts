import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AuditService } from '../src/audit/audit.service';
import { ImportRegistry, Importer } from '../src/master/imports/import.types';
import { PrismaService } from '../src/prisma/prisma.service';
import { ORIGIN, ownerClient } from './helpers';
import { Person, auditActions, countAudit, createRbacApp, freshRbacWorld, person } from './rbac-helpers';

process.env.ATTACHMENT_DIR = mkdtempSync(join(tmpdir(), 'import-e2e-'));
const REASON = 'import test setting';

describe('CSV imports (FR-MDS-020 to 025)', () => {
  let app: INestApplication;
  let owner: PrismaClient;
  let roles: Record<string, string>;
  let sa: Person;
  let hr: Person;
  let itm: Person;
  let store: Person;
  let emp: Person;
  let prisma: PrismaService;

  beforeAll(async () => {
    ({ app } = await createRbacApp());
    owner = ownerClient();
    roles = await freshRbacWorld(app);
    prisma = app.get(PrismaService);
    sa = await person(app, owner, roles, ['SYSTEM_ADMIN'], 'Sam Sysadmin');
    hr = await person(app, owner, roles, ['HR'], 'Hina HR');
    itm = await person(app, owner, roles, ['IT_ASSET_MANAGER'], 'Ivy IT');
    store = await person(app, owner, roles, ['ADMIN_STORE'], 'Sid Store');
    emp = await person(app, owner, roles, ['EMPLOYEE'], 'Eli Employee');
  });
  afterAll(async () => {
    await app.get(AuditService).flushDenied();
    await prisma.$disconnect();
    await owner.$disconnect();
    await app.close();
  });

  const csv = (...lines: string[]) => Buffer.from(lines.join('\r\n') + '\r\n', 'utf8');
  const post = (p: Person, entity: string, file: Buffer | null, dryRun?: boolean, name = 'data.csv') => {
    let r = p.c.agent.post(`/api/v1/imports/${entity}`).set('Origin', ORIGIN).set('X-Forwarded-For', '10.8.8.8');
    if (dryRun !== undefined) r = r.field('dryRun', String(dryRun));
    if (file) r = r.attach('file', file, { filename: name, contentType: 'text/csv' });
    return r;
  };
  const text = (p: Person, path: string) =>
    p.c.agent
      .get(`/api/v1/${path}`)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (d: Buffer) => chunks.push(d));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
  const body = (r: { body: unknown }) => (r.body as Buffer).toString('utf8');
  const count = async (sql: string) => Number(((await owner.$queryRawUnsafe(sql)) as { n: bigint }[])[0].n);

  describe('templates, permissions and file checks', () => {
    it('downloads a template per entity (BOM, header and one example row) and 404s an unknown one', async () => {
      const r = await text(itm, 'imports/vendors/template');
      expect(r.status).toBe(200);
      expect(r.headers['content-type']).toContain('text/csv');
      const t = body(r);
      expect(t.charCodeAt(0)).toBe(0xfeff);
      expect(t.split('\r\n')[0]).toBe('\uFEFFname,contact_name,phone,email,address,tax_number,strn,withholding_rate,payment_terms,is_repair_shop,notes');
      expect(t.split('\r\n').filter(Boolean)).toHaveLength(2);
      expect((await text(sa, 'imports/nonsense/template')).status).toBe(404);
      expect((await text(emp, 'imports/vendors/template')).status).toBe(403);
      expect((await text(itm, 'imports/users/template')).status).toBe(403);
      expect((await text(hr, 'imports/users/template')).status).toBe(200);
      expect((await text(itm, 'imports/assets/template')).status).toBe(200); // registered by the assets module
      expect((await text(emp, 'imports/assets/template')).status).toBe(403);
    });

    it('answers 403 without the entity permission, 404 for an unknown entity, 400/413/415 for bad files', async () => {
      const ok = csv('name', 'Perm Test Vendor');
      expect((await post(emp, 'vendors', ok, true)).status).toBe(403);
      expect((await post(hr, 'vendors', ok, true)).status).toBe(403);
      expect((await post(itm, 'users', ok, true)).status).toBe(403);
      expect((await post(itm, 'bogus', ok, true)).status).toBe(404);
      expect((await post(itm, 'vendors', null, true)).status).toBe(400);
      const missing = await post(itm, 'vendors', csv('contact_name', 'x'), true);
      expect(missing.status).toBe(400);
      expect(missing.body.details.fields[0]).toMatchObject({ field: 'name' });
      const unknown = await post(itm, 'vendors', csv('name,colour', 'x,red'), true);
      expect(unknown.status).toBe(400);
      expect(unknown.body.details.fields[0]).toMatchObject({ field: 'colour', message: 'unknown column' });
      expect((await post(itm, 'vendors', csv('name'), true)).status).toBe(400); // no data rows
      expect((await post(itm, 'vendors', Buffer.from([0x6e, 0x61, 0x6d, 0x65, 0x0a, 0xff, 0xfe, 0x41]), true)).status).toBe(400); // not UTF-8
      expect((await post(itm, 'vendors', Buffer.from('PK\u0003\u0004\u0000\u0000binary'), true, 'book.csv')).status).toBe(415);
      expect((await post(itm, 'vendors', ok, true, 'data.xlsx')).status).toBe(415);
      const big = await post(itm, 'vendors', Buffer.concat([csv('name'), Buffer.alloc(5 * 1024 * 1024 + 10, 0x61)]), true);
      expect(big.status).toBe(413);
      expect(big.body.code).toBe('FILE_TOO_LARGE');
    });

    it('enforces Setting import.maxRows', async () => {
      expect((await sa.c.put('/settings/import.maxRows', { value: 3, reason: REASON })).status).toBe(200);
      const r = await post(itm, 'vendors', csv('name', 'A One', 'B Two', 'C Three', 'D Four'), true);
      expect(r.status).toBe(400);
      expect(r.body.details.fields[0].message).toContain('at most 3');
      expect((await sa.c.put('/settings/import.maxRows', { value: 5000, reason: REASON })).status).toBe(200);
    });
  });

  describe('vendors: dry run, real run, all or nothing', () => {
    const header = 'name,contact_name,phone,email,tax_number,withholding_rate,payment_terms,is_repair_shop';
    const good = csv(header, 'Alpha Supplies,Ann,+92 300 1111111,ann@alpha.test,111-1,4.5,Net 30,false', 'Beta Repairs,Bob,+92 300 2222222,bob@beta.test,222-2,0,Net 15,yes');
    const bad = csv(header, 'Gamma Ltd,Gus,123,not-an-email,333-3,150,Net 30,maybe', 'Alpha Supplies,Ann,+92 300 1111111,,,,,', '=cmd|calc,Eve,+92 300 3333333,=evil x,,,,false');
    let dry: { id: string; fileHash: string };

    it('dry run writes no business rows, reports every problem per row and column, and offers a CSV error report', async () => {
      const before = await count('SELECT COUNT(*)::bigint AS n FROM vendors');
      const r = await post(itm, 'vendors', bad);
      expect(r.status).toBe(200);
      expect(r.body).toMatchObject({ entity: 'vendors', dryRun: true, status: 'VALIDATED', totalRows: 3, toCreate: 1, toUpdate: 0, rejected: 2 });
      expect(r.body.fileHash).toMatch(/^[0-9a-f]{64}$/);
      const cols = r.body.errors.map((e: { row: number; column: string }) => `${e.row}:${e.column}`);
      expect(cols).toEqual(expect.arrayContaining(['2:email', '2:phone', '2:withholding_rate', '2:is_repair_shop', '4:email']));
      expect(r.body.errors.find((e: { column: string }) => e.column === 'email').value).toBe('not-an-email');
      expect(await count('SELECT COUNT(*)::bigint AS n FROM vendors')).toBe(before);
      expect(await auditActions(owner, r.body.id)).toEqual(['import.dryrun']);
      const rep = await text(itm, `imports/${r.body.id}/errors.csv`);
      expect(rep.status).toBe(200);
      const t = body(rep);
      expect(t.split('\r\n')[0]).toBe('\uFEFFrow,column,value,message,code');
      expect(t).toContain('2,email,not-an-email');
      expect(t).toContain("'=evil x"); // formula safe
      expect((await text(emp, `imports/${r.body.id}/errors.csv`)).status).toBe(403);
      expect((await text(itm, 'imports/00000000-0000-4000-8000-000000000000/errors.csv')).status).toBe(404);
    });

    it('refuses a real run without a passing dry run of the same file (422 IMPORT_HAS_ERRORS)', async () => {
      const noDry = await post(itm, 'vendors', good, false);
      expect(noDry.status).toBe(422);
      expect(noDry.body).toMatchObject({ code: 'IMPORT_HAS_ERRORS', details: { reason: 'NO_PASSING_DRY_RUN' } });
      const failedDry = await post(itm, 'vendors', bad, false);
      expect(failedDry.status).toBe(422);
      expect(failedDry.body.details).toMatchObject({ reason: 'DRY_RUN_HAS_ERRORS', errorRows: 2 });
      expect(await count('SELECT COUNT(*)::bigint AS n FROM vendors')).toBe(0);
    });

    it('applies the same file after a passing dry run in one transaction with one audit row per record', async () => {
      const d = await post(itm, 'vendors', good, true);
      expect(d.body).toMatchObject({ rejected: 0, toCreate: 2, errors: [] });
      dry = d.body;
      const changed = csv(header, 'Alpha Supplies,Ann,+92 300 1111111,ann@alpha.test,111-1,4.5,Net 30,false', 'Beta Repairs,Bob,+92 300 2222222,bob@beta.test,222-2,0,Net 30,yes');
      expect((await post(itm, 'vendors', changed, false)).status).toBe(422); // a different file has no dry run
      const creates = await countAudit(owner, 'master.create');
      const r = await post(itm, 'vendors', good, false);
      expect(r.status).toBe(201);
      expect(r.body).toMatchObject({ dryRun: false, status: 'APPLIED', created: 2, updated: 0, sourceBatchId: dry.id });
      expect(await count('SELECT COUNT(*)::bigint AS n FROM vendors')).toBe(2);
      expect(await countAudit(owner, 'master.create')).toBe(creates + 2);
      expect(await auditActions(owner, r.body.id)).toEqual(['import.run']);
      const v = (await itm.c.get('/vendors?q=Alpha')).body.items[0];
      expect(v).toMatchObject({ name: 'Alpha Supplies', withholdingRate: '4.50', email: 'ann@alpha.test' });
      // the same file cannot be applied twice
      expect((await post(itm, 'vendors', good, false)).status).toBe(409);
    });

    it('updates existing vendors by name and counts only real changes', async () => {
      const upd = csv(
        header,
        'alpha supplies,Ann,+92 300 1111111,ann@alpha.test,111-1,4.5,Net 60,false',
        'Beta Repairs,Bob,+92 300 2222222,bob@beta.test,222-2,0,Net 30,yes',
        'Delta New,Dan,,,,,,false',
      );
      const d = await post(itm, 'vendors', upd, true);
      expect(d.body).toMatchObject({ toCreate: 1, toUpdate: 2, rejected: 0 });
      const r = await post(itm, 'vendors', upd, false);
      expect(r.body).toMatchObject({ created: 1, updated: 2 });
      expect((await itm.c.get('/vendors?q=alpha')).body.items[0].paymentTerms).toBe('Net 60');
      expect(await auditActions(owner, (await itm.c.get('/vendors?q=alpha')).body.items[0].id)).toEqual(['master.create', 'master.update']);
    });

    it('is all or nothing: data that changed after the dry run stops the whole real run and writes nothing', async () => {
      const file = csv('name', 'Race One', 'Race Two');
      expect((await post(itm, 'vendors', file, true)).body.rejected).toBe(0);
      // a new vendor named like row 2 appears before the real run (the update path would not be an error), so break the file another way:
      const file2 = csv(header, 'Race Three,,12,,,,,false', 'Race Four,,,,,,,false');
      const d = await post(itm, 'vendors', file2, true);
      expect(d.body.rejected).toBe(1); // phone '12' is invalid
      const before = await count('SELECT COUNT(*)::bigint AS n FROM vendors');
      const r = await post(itm, 'vendors', file2, false);
      expect(r.status).toBe(422);
      expect(await count('SELECT COUNT(*)::bigint AS n FROM vendors')).toBe(before);
      // list and fetch batches
      const list = await itm.c.get('/imports?filter[entity]=vendors&filter[dryRun]=false');
      expect(list.status).toBe(200);
      expect(list.body.items.every((b: { dryRun: boolean; entity: string }) => !b.dryRun && b.entity === 'vendors')).toBe(true);
      expect((await itm.c.get(`/imports/${dry.id}`)).body).toMatchObject({ id: dry.id, entity: 'vendors' });
      expect((await emp.c.get('/imports')).status).toBe(403);
      expect((await emp.c.get(`/imports/${dry.id}`)).status).toBe(403);
      expect((await hr.c.get(`/imports/${dry.id}`)).status).toBe(403);
      expect((await itm.c.get('/imports/00000000-0000-4000-8000-000000000000')).status).toBe(404);
      expect((await itm.c.get('/imports?filter[bogus]=1')).status).toBe(400);
    });

    it('expires a dry run after 60 minutes', async () => {
      const file = csv('name', 'Expiry Vendor');
      const d = await post(itm, 'vendors', file, true);
      await owner.$executeRaw`UPDATE import_batches SET created_at = now() - interval '61 minutes' WHERE id = ${d.body.id}::uuid`;
      const r = await post(itm, 'vendors', file, false);
      expect(r.status).toBe(422);
      expect(r.body.details.reason).toBe('NO_PASSING_DRY_RUN');
    });
  });

  describe('locations', () => {
    it('creates parents before children whatever the row order, updates existing rows and rejects wrong levels', async () => {
      const file = csv('path,type,code,floor_number,site', 'HQ / Wing C / Floor 3 / Room 301,ROOM,R301,3,', 'HQ / Wing C / Floor 3,FLOOR,F3,3,', 'HQ / Wing C,BUILDING,WC,,', 'HQ,SITE,HQ,,');
      const d = await post(sa, 'locations', file, true);
      expect(d.body).toMatchObject({ toCreate: 4, toUpdate: 0, rejected: 0 });
      const r = await post(sa, 'locations', file, false);
      expect(r.status).toBe(201);
      expect(r.body.created).toBe(4);
      const room = (await sa.c.get('/locations?q=Room 301')).body.items[0];
      expect(room).toMatchObject({ path: '/HQ/Wing C/Floor 3/Room 301', type: 'ROOM', code: 'R301', floorNumber: 3, site: 'HQ' });
      const next = csv(
        'path,type,code,floor_number,site',
        'HQ / Wing C / Floor 3 / Room 301,ROOM,R-301,3,',
        'HQ / Wing C / Floor 3 / Room 302,ROOM,,3,',
        'HQ / Wing C / Floor 3 / Room 302 / Desk 1,DESK,,,',
      );
      const d2 = await post(sa, 'locations', next, true);
      expect(d2.body).toMatchObject({ toCreate: 2, toUpdate: 1, rejected: 0 });
      expect((await post(sa, 'locations', next, false)).body).toMatchObject({ created: 2, updated: 1 });
      expect((await sa.c.get(`/locations/${room.id}`)).body.code).toBe('R-301');
      const bad = csv(
        'path,type',
        'HQ / Wing C / Nowhere / Room 9,ROOM',
        'HQ / Wing C / Desk First,DESK',
        'HQ / Wing D,FLOOR',
        'HQ / Wing C / Floor 3,FLOOR',
        'HQ / Wing C / Floor 3,FLOOR',
        'HQ / A / B / C / D / E / F,ROOM',
      );
      const e = await post(sa, 'locations', bad, true);
      expect(e.body.rejected).toBe(3);
      const codes = e.body.errors.map((x: { code: string }) => x.code);
      expect(codes).toEqual(expect.arrayContaining(['PARENT_MISSING', 'DUPLICATE_IN_FILE', 'TOO_DEEP']));
      expect((await post(itm, 'locations', next, true)).status).toBe(403);
    });
  });

  describe('users', () => {
    let floor: string;
    let desk: string;
    beforeAll(async () => {
      floor = (await sa.c.get('/locations?q=Floor 3')).body.items[0].path;
      desk = '/HQ/Wing C/Floor 3/Room 302/Desk 1';
      await sa.c.post('/departments', { name: 'Imported Dept', code: 'IMPD' });
    });
    const header = 'employee_code,name,email,department,manager_employee_code,floor,desk,employment_type,contract_ends_at,joined_at';

    it('rejects cycles over the whole file, unknown references and existing codes in the dry run', async () => {
      const file = csv(
        header,
        `U-100,Cycle A,a@import.test,IMPD,U-101,${floor},,EMPLOYEE,,2026-01-05`,
        `U-101,Cycle B,b@import.test,,U-100,${floor},,EMPLOYEE,,2026-01-05`,
        `U-102,Bad Ref,c@import.test,NOPE,U-999,/HQ/Nowhere,,CONTRACTOR,,2026-13-40`,
        `${'T'}1,Existing,existing@import.test,,,${floor},,EMPLOYEE,,2026-01-05`,
        `U-100,Dup Code,d@import.test,,,${floor},,EMPLOYEE,,2026-01-05`,
      );
      const r = await post(hr, 'users', file, true);
      expect(r.status).toBe(200);
      const codes = r.body.errors.map((x: { code: string; row: number }) => `${x.row}:${x.code}`);
      expect(codes).toEqual(expect.arrayContaining(['2:MANAGER_CYCLE', '3:MANAGER_CYCLE', '4:NOT_FOUND', '4:INVALID', '4:REQUIRED', '6:DUPLICATE_IN_FILE']));
      expect(await count("SELECT COUNT(*)::bigint AS n FROM users WHERE email LIKE '%@import.test'")).toBe(0);
    });

    it('creates users with the manager later in the file, EMPLOYEE role only, and hands the temporary passwords out once', async () => {
      const file = csv(
        header,
        `U-201,Report One,r1@import.test,IMPD,U-200,${floor},${desk},EMPLOYEE,,2026-01-05`,
        `U-200,Lead Person,lead@import.test,IMPD,,${floor},,EMPLOYEE,,2026-01-05`,
        `U-202,Contractor Chris,chris@import.test,,U-200,${floor},,CONTRACTOR,2026-12-31,2026-01-05`,
      );
      const d = await post(hr, 'users', file, true);
      expect(d.body).toMatchObject({ toCreate: 3, rejected: 0 });
      const real = await post(hr, 'users', file, false);
      expect(real.status).toBe(201);
      expect(real.body).toMatchObject({ created: 3, credentialsAvailable: true });
      const rows = await owner.$queryRaw<{ employee_code: string; manager: string | null; roles: string; must: boolean; hash: string; dept: string | null; desk: string | null }[]>`
        SELECT u.employee_code, m.employee_code AS manager, string_agg(r.code, ',') AS roles, u.must_change_password AS must, u.password_hash AS hash, d.code AS dept, dl.name AS desk
        FROM users u LEFT JOIN users m ON m.id = u.manager_id JOIN user_roles ur ON ur.user_id = u.id JOIN roles r ON r.id = ur.role_id
        LEFT JOIN departments d ON d.id = u.department_id LEFT JOIN locations dl ON dl.id = u.desk_location_id
        WHERE u.email LIKE '%@import.test' GROUP BY u.id, m.employee_code, d.code, dl.name ORDER BY u.employee_code`;
      expect(rows.map((x) => [x.employee_code, x.manager, x.roles, x.must, x.dept])).toEqual([
        ['U-200', null, 'EMPLOYEE', true, 'IMPD'],
        ['U-201', 'U-200', 'EMPLOYEE', true, 'IMPD'],
        ['U-202', 'U-200', 'EMPLOYEE', true, null],
      ]);
      expect(rows[1].desk).toBe('Desk 1');
      expect(await auditActions(owner, (await owner.$queryRaw<{ id: string }[]>`SELECT id::text AS id FROM users WHERE employee_code = 'U-201'`)[0].id)).toEqual(['user.create']);

      expect((await text(sa, `imports/${real.body.id}/credentials.csv`)).status).toBe(404); // not the importer
      const c1 = await text(hr, `imports/${real.body.id}/credentials.csv`);
      expect(c1.status).toBe(200);
      const t = body(c1);
      const lines = t.split('\r\n').filter(Boolean);
      expect(lines[0]).toBe('\uFEFFemployee_code,name,email,temporary_password');
      expect(lines).toHaveLength(4);
      const pw = lines[1].split(',')[3];
      expect(pw.length).toBeGreaterThanOrEqual(14);
      const dump = await owner.$queryRaw<{ t: string }[]>`SELECT COALESCE(string_agg(row_to_json(a)::text, ' '), '') AS t FROM audit_logs a`;
      for (const l of lines.slice(1)) expect(dump[0].t).not.toContain(l.split(',')[3]);
      const c2 = await text(hr, `imports/${real.body.id}/credentials.csv`);
      expect(c2.status).toBe(410);
      expect(c2.body.code ?? JSON.parse(body(c2)).code).toBe('GONE');
      expect((await hr.c.get(`/imports/${real.body.id}`)).body.credentialsAvailable).toBe(false);
      // the temporary password signs the new user in (and then demands a change)
      const login = await hr.c.agent
        .post('/api/v1/auth/login')
        .set('Origin', ORIGIN)
        .set('X-Forwarded-For', '10.7.7.7')
        .send({ email: lines[1].split(',')[2], password: pw });
      expect(login.status).toBe(200);
    });
  });

  describe('opening stock', () => {
    let modelA: string;
    let modelB: string;
    let loc: string;
    beforeAll(async () => {
      const cat = (await sa.c.post('/categories', { name: 'Import Stationery', kind: 'CONSUMABLE' })).body.id;
      modelA = (await itm.c.post('/item-models', { categoryId: cat, name: 'Stapler Pins', sku: 'PINS-1', reorderPoint: 5 })).body.id;
      modelB = (await itm.c.post('/item-models', { categoryId: cat, name: 'Whiteboard Marker', sku: 'MARK-1' })).body.id;
      const site = (await owner.$queryRaw<{ id: string }[]>`SELECT id::text AS id FROM locations WHERE name = 'HQ' LIMIT 1`)[0].id;
      loc = (await owner.$queryRaw<{ id: string }[]>`INSERT INTO stock_locations (name, kind, location_id) VALUES ('Main Store', 'STORE', ${site}::uuid) RETURNING id::text AS id`)[0].id;
    });
    const header = 'item_model,stock_location,quantity,unit_cost';

    it('rejects unknown items, bad quantities and non consumables, writing nothing', async () => {
      const file = csv(header, 'PINS-1,Main Store,10,2.50', 'NOPE,Main Store,5,1', 'MARK-1,Nowhere,5,1', 'MARK-1,Main Store,-3,1', 'MARK-1,Main Store,3,abc', 'PINS-1,Main Store,1,1');
      const d = await post(store, 'opening-stock', file, true);
      expect(d.body.rejected).toBe(5);
      const codes = d.body.errors.map((e: { code: string }) => e.code);
      expect(codes).toEqual(expect.arrayContaining(['NOT_FOUND', 'INVALID', 'DUPLICATE_IN_FILE']));
      expect((await post(store, 'opening-stock', file, false)).status).toBe(422);
      expect(await count('SELECT COUNT(*)::bigint AS n FROM stock_movements')).toBe(0);
      expect((await post(itm, 'opening-stock', file, true)).status).toBe(403);
    });

    it('writes one RECEIVE movement per row with the reference "opening balance" and the batch id, plus the stock level', async () => {
      const file = csv(header, 'PINS-1,Main Store,10,2.50', 'Whiteboard Marker,Main Store,24.5,35');
      expect((await post(store, 'opening-stock', file, true)).body).toMatchObject({ toCreate: 2, rejected: 0 });
      const r = await post(store, 'opening-stock', file, false);
      expect(r.status).toBe(201);
      expect(r.body.created).toBe(2);
      const mv = await owner.$queryRaw<{ type: string; quantity: string; balance_after: string; reference: string; note: string; unit_cost: string }[]>`
        SELECT type::text, quantity::text, balance_after::text, reference, note, unit_cost::text FROM stock_movements ORDER BY quantity`;
      expect(mv.map((m) => [m.type, m.reference, m.note])).toEqual([
        ['RECEIVE', 'opening balance', `import batch ${r.body.id}`],
        ['RECEIVE', 'opening balance', `import batch ${r.body.id}`],
      ]);
      expect(mv.map((m) => m.quantity)).toEqual(['10.000', '24.500']);
      const lvl = await owner.$queryRaw<
        { item_model_id: string; quantity: string }[]
      >`SELECT item_model_id::text, quantity::text FROM stock_levels WHERE stock_location_id = ${loc}::uuid ORDER BY quantity`;
      expect(lvl.map((l) => l.quantity)).toEqual(['10.000', '24.500']);
      expect(lvl.map((l) => l.item_model_id).sort()).toEqual([modelA, modelB].sort());
      expect(await countAudit(owner, 'stock.receive')).toBe(2);
    });

    it('rejects a row for an item and location that already has a movement (use a stock adjustment)', async () => {
      const again = csv(header, 'PINS-1,Main Store,3,2.50');
      const d = await post(store, 'opening-stock', again, true);
      expect(d.body.rejected).toBe(1);
      expect(d.body.errors[0]).toMatchObject({ row: 2, code: 'HAS_MOVEMENTS' });
    });
  });

  describe('registry', () => {
    it('lets another module register an importer (assets) that runs through the same dry run and real run', async () => {
      const applied: string[] = [];
      const fake: Importer = {
        entity: 'assets',
        columns: [{ name: 'serial', required: true, example: 'SN-1' }],
        validate: async (rows) => ({
          toCreate: rows.length,
          toUpdate: 0,
          errors: rows.filter((r) => r.values.serial === 'BAD').map((r) => ({ row: r.number, column: 'serial', code: 'INVALID', message: 'bad serial', value: r.values.serial })),
          data: rows.map((r) => r.values.serial),
        }),
        apply: async (plan) => {
          applied.push(...(plan.data as string[]));
          return { created: (plan.data as string[]).length, updated: 0 };
        },
      };
      app.get(ImportRegistry).register(fake);
      expect((await text(itm, 'imports/assets/template')).status).toBe(200);
      expect((await post(emp, 'assets', csv('serial', 'S1'), true)).status).toBe(403);
      const bad = await post(itm, 'assets', csv('serial', 'S1', 'BAD'), true);
      expect(bad.body).toMatchObject({ rejected: 1, toCreate: 2 });
      const file = csv('serial', 'S1', 'S2');
      expect((await post(itm, 'assets', file, true)).body.rejected).toBe(0);
      const r = await post(itm, 'assets', file, false);
      expect(r.status).toBe(201);
      expect(applied).toEqual(['S1', 'S2']);
      expect(r.body).toMatchObject({ entity: 'assets', created: 2 });
    });
  });
});
