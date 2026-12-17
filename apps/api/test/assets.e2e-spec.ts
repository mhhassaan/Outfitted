import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { AuditVerifier } from '../src/audit/audit-verifier';
import { AuditService } from '../src/audit/audit.service';
import { AssetCsvImporter } from '../src/assets';
import { PrismaService } from '../src/prisma/prisma.service';
import { ADMIN_PASSWORD, FixtureUser, loginAs, makeUser } from './auth-helpers';
import { ownerClient } from './helpers';
import { Person, createRbacApp, freshRbacWorld, person } from './rbac-helpers';

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

describe('assets and assignments (integration, SRS 3.4 and 3.5)', () => {
  let app: INestApplication;
  let owner: PrismaClient;
  let roles: Record<string, string>;
  let itm: Person, store: Person, sa: Person, hr: Person, fin: Person, emp: Person;
  let mgr: FixtureUser, mgrC: Person['c'], report: Person;
  let other: FixtureUser, notice: FixtureUser, inactive: FixtureUser;
  const loc: Record<string, string> = {};
  const model: Record<string, string> = {};
  let serialN = 0;

  const q = async <T = Json>(sql: string): Promise<T[]> => owner.$queryRawUnsafe<T[]>(sql);
  const n = async (sql: string) => Number((await q<{ n: bigint }>(sql))[0].n);
  const auditCount = (action: string, entityId?: string) => n(`SELECT COUNT(*)::bigint AS n FROM audit_logs WHERE action = '${action}'${entityId ? ` AND entity_id = '${entityId}'` : ''}`);
  const historyCount = (assetId: string) => n(`SELECT COUNT(*)::bigint AS n FROM asset_history WHERE asset_id = '${assetId}'`);
  const today = () => new Date().toISOString().slice(0, 10);

  const newAsset = async (c: Person['c'], over: Json = {}) => {
    const r = await c.post('/assets', {
      itemModelId: model.laptop,
      serial: `SN-${Date.now()}-${++serialN}`,
      locationId: loc.roomA1,
      purchaseDate: '2026-01-05',
      purchaseCost: '120000.00',
      condition: 'NEW',
      ...over,
    });
    expect(r.status).toBe(201);
    return r.body as Json;
  };

  beforeAll(async () => {
    ({ app } = await createRbacApp());
    owner = ownerClient();
    roles = await freshRbacWorld(app);
    itm = await person(app, owner, roles, ['IT_ASSET_MANAGER'], 'Ivy IT');
    store = await person(app, owner, roles, ['ADMIN_STORE'], 'Sam Store');
    sa = await person(app, owner, roles, ['SYSTEM_ADMIN'], 'Sysadmin');
    hr = await person(app, owner, roles, ['HR'], 'Hina HR');
    fin = await person(app, owner, roles, ['FINANCE'], 'Fatima Fin');
    mgr = await makeUser(owner, roles, { roles: ['MANAGER'], name: 'Mona Manager', password: ADMIN_PASSWORD });
    mgrC = await loginAs(app, mgr, '10.77.0.1');
    const empUser = await makeUser(owner, roles, { roles: ['EMPLOYEE'], name: 'Eli Employee', password: ADMIN_PASSWORD, managerId: mgr.id });
    emp = { user: empUser, c: await loginAs(app, empUser, '10.77.0.2') };
    const repUser = await makeUser(owner, roles, { roles: ['EMPLOYEE'], name: 'Rita Report', password: ADMIN_PASSWORD, managerId: mgr.id });
    report = { user: repUser, c: await loginAs(app, repUser, '10.77.0.3') };
    other = await makeUser(owner, roles, { roles: ['EMPLOYEE'], name: 'Omar Other', password: ADMIN_PASSWORD });
    notice = await makeUser(owner, roles, { roles: ['EMPLOYEE'], name: 'Nadia Notice', status: 'NOTICE' });
    inactive = await makeUser(owner, roles, { roles: ['EMPLOYEE'], name: 'Ines Inactive', status: 'INACTIVE' });

    const ins = async (sql: string) => (await q<{ id: string }>(sql))[0].id;
    const itRole = roles.IT_ASSET_MANAGER;
    const adRole = roles.ADMIN_STORE;
    const catLaptop = await ins(
      `INSERT INTO categories (name, kind, tag_prefix, useful_life_months, salvage_percent, requires_data_wipe, is_loan_pool_eligible, managed_by_role_id) VALUES ('Laptop','ASSET','LAP',36,5,true,true,'${itRole}') RETURNING id::text AS id`,
    );
    const catChair = await ins(`INSERT INTO categories (name, kind, tag_prefix, useful_life_months, managed_by_role_id) VALUES ('Chair','ASSET','CHR',84,'${adRole}') RETURNING id::text AS id`);
    const catSupplies = await ins(`INSERT INTO categories (name, kind) VALUES ('Supplies','CONSUMABLE') RETURNING id::text AS id`);
    model.laptop = await ins(
      `INSERT INTO item_models (category_id, manufacturer, name, model_number, is_serialised) VALUES ('${catLaptop}','Lenovo','ThinkPad T14','T14',true) RETURNING id::text AS id`,
    );
    model.chair = await ins(`INSERT INTO item_models (category_id, manufacturer, name, is_serialised) VALUES ('${catChair}','Local','Mesh chair',false) RETURNING id::text AS id`);
    model.paper = await ins(`INSERT INTO item_models (category_id, name) VALUES ('${catSupplies}','A4 paper') RETURNING id::text AS id`);
    loc.floorA = await ins(`INSERT INTO locations (type, name, path, floor_number) VALUES ('FLOOR','Floor A','/hq/floor-a',1) RETURNING id::text AS id`);
    loc.roomA1 = await ins(`INSERT INTO locations (type, name, path, parent_id, floor_number) VALUES ('ROOM','Room A1','/hq/floor-a/room-a1','${loc.floorA}',1) RETURNING id::text AS id`);
    loc.roomA2 = await ins(`INSERT INTO locations (type, name, path, parent_id, floor_number) VALUES ('ROOM','Room A2','/hq/floor-a/room-a2','${loc.floorA}',1) RETURNING id::text AS id`);
    loc.roomB = await ins(`INSERT INTO locations (type, name, path, floor_number) VALUES ('ROOM','Room B','/hq/floor-b',2) RETURNING id::text AS id`);
    loc.old = await ins(`INSERT INTO locations (type, name, path, archived_at) VALUES ('ROOM','Closed room','/hq/closed', now()) RETURNING id::text AS id`);
  });
  afterAll(async () => {
    await app.get(AuditService).flushDenied();
    await app.get(PrismaService).$disconnect();
    await owner.$disconnect();
    await app.close();
  });

  // ---- create, tags, duplicates, permissions -------------------------------------------------------------------

  describe('create', () => {
    it('refuses an employee and HR with 403, and an unknown route id with 404', async () => {
      expect((await emp.c.post('/assets', { itemModelId: model.laptop, locationId: loc.roomA1 })).status).toBe(403);
      expect((await hr.c.post('/assets', { itemModelId: model.laptop, locationId: loc.roomA1 })).status).toBe(403);
      expect((await itm.c.get('/assets/3f2b8f0e-0000-4000-8000-000000000000')).status).toBe(404);
    });

    it('registers an asset with a tag, defaulted salvage, history and audit row', async () => {
      const a = await newAsset(itm.c, { serial: 'SN-CREATE-1', purchaseCost: '200000.00', warrantyEnd: '2029-01-05', customFields: {} });
      expect(a.tag).toMatch(/^OFT-LAP-\d{5}$/);
      expect(a).toMatchObject({
        status: 'IN_STOCK',
        condition: 'NEW',
        costMasked: false,
        purchaseCost: '200000.00',
        salvageValue: '10000.00',
        currency: 'PKR',
        needsLabel: true,
        version: 1,
        usefulLifeMonths: 36,
      });
      expect(a.inServiceDate).toBe('2026-01-05');
      expect(await historyCount(a.id)).toBe(1);
      expect(await auditCount('asset.create', a.id)).toBe(1);
    });

    it('issues different tags to parallel creates (no gaps, no repeats)', async () => {
      const rs = await Promise.all([1, 2, 3, 4, 5].map((i) => itm.c.post('/assets', { itemModelId: model.laptop, serial: `SN-PAR-${i}`, locationId: loc.roomA1 })));
      expect(rs.map((r) => r.status)).toEqual([201, 201, 201, 201, 201]);
      const tags = rs.map((r) => r.body.tag as string);
      expect(new Set(tags).size).toBe(5);
      const nums = tags.map((t) => Number(t.slice(-5))).sort((a, b) => a - b);
      expect(nums[4] - nums[0]).toBe(4);
    });

    it('409 for a duplicate serial of the same model and shows the existing tag; the counter does not skip', async () => {
      const first = await newAsset(itm.c, { serial: 'SN-DUP-1' });
      const r = await itm.c.post('/assets', { itemModelId: model.laptop, serial: 'SN-DUP-1', locationId: loc.roomA1 });
      expect(r.status).toBe(409);
      expect(r.body.code).toBe('CONFLICT');
      expect(r.body.message).toContain(first.tag);
      expect(r.body.details).toMatchObject({ field: 'serial', existingTag: first.tag });
      const next = await newAsset(itm.c, { serial: 'SN-DUP-2' });
      expect(Number(next.tag.slice(-5))).toBe(Number(first.tag.slice(-5)) + 1);
    });

    it('validates: serial required, future purchase date, salvage above cost, archived location, consumable model', async () => {
      const bad = (body: Json) => itm.c.post('/assets', { itemModelId: model.laptop, locationId: loc.roomA1, serial: `SN-V-${++serialN}`, ...body });
      const noSerial = await itm.c.post('/assets', { itemModelId: model.laptop, locationId: loc.roomA1 });
      expect(noSerial.status).toBe(400);
      expect(noSerial.body.details.fields.map((f: Json) => f.field)).toContain('serial');
      expect((await bad({ purchaseDate: '2999-01-01' })).status).toBe(400);
      expect((await bad({ purchaseCost: '100.00', salvageValue: '200.00' })).status).toBe(400);
      expect((await bad({ locationId: loc.old })).status).toBe(400);
      expect((await bad({ itemModelId: model.paper })).status).toBe(400);
      expect((await bad({ purchaseCost: 12 })).status).toBe(201); // a JSON number is accepted and stored as a 2 place string
      expect((await bad({ warrantyEnd: '2025-01-01', purchaseDate: '2026-01-01' })).status).toBe(400);
    });

    it('limits create to the categories of the caller role (managedByRole, FR-AST-004)', async () => {
      const denied = await store.c.post('/assets', { itemModelId: model.laptop, serial: 'SN-X-1', locationId: loc.roomA1 });
      expect(denied.status).toBe(403);
      expect((await itm.c.post('/assets', { itemModelId: model.chair, locationId: loc.roomA1 })).status).toBe(403);
      expect((await store.c.post('/assets', { itemModelId: model.chair, locationId: loc.roomA1 })).status).toBe(201);
      expect((await sa.c.post('/assets', { itemModelId: model.laptop, serial: 'SN-X-2', locationId: loc.roomA1 })).status).toBe(201);
    });
  });

  // ---- read: scope, masking, filters -----------------------------------------------------------------------------

  describe('read, scope and cost masking', () => {
    let held: Json, spare: Json;
    beforeAll(async () => {
      held = await newAsset(itm.c, { serial: 'SN-SCOPE-1', purchaseCost: '150000.00' });
      spare = await newAsset(itm.c, { serial: 'SN-SCOPE-2' });
      const a = await itm.c.post(`/assets/${held.id}/assign`, { userId: report.user.id, conditionOut: 'GOOD' });
      expect(a.status).toBe(201);
    });

    it('masks cost, tax, salvage and book value for HR and for the holder, shows them to IT and Finance (T-60)', async () => {
      for (const c of [hr.c, report.c]) {
        const r = await c.get(`/assets/${held.id}`);
        expect(r.status).toBe(200);
        expect(r.body).toMatchObject({ costMasked: true, purchaseCost: null, taxAmount: null, salvageValue: null, bookValue: null, accumulatedDepreciation: null });
        expect(JSON.stringify(r.body)).not.toContain('150000');
      }
      const list = await hr.c.get('/assets?pageSize=100');
      expect(list.status).toBe(200);
      expect(list.body.items.length).toBeGreaterThan(5);
      for (const i of list.body.items) expect(i).toMatchObject({ costMasked: true, purchaseCost: null, bookValue: null });
      for (const c of [itm.c, fin.c]) {
        const r = await c.get(`/assets/${held.id}`);
        expect(r.body).toMatchObject({ costMasked: false, purchaseCost: '150000.00' });
        expect(r.body.bookValue).toMatch(/^\d+\.\d{2}$/);
      }
      expect((await hr.c.get('/assets?sort=purchaseCost:desc')).status).toBe(400);
      expect((await itm.c.get('/assets?sort=purchaseCost:desc')).status).toBe(200);
      expect((await hr.c.get(`/assets/${held.id}/depreciation`)).status).toBe(403);
    });

    it('OWN sees only the items it holds, 404 for the rest; TEAM sees the reports items; by-tag follows the same scope', async () => {
      const own = await report.c.get('/assets');
      expect(own.body.items.map((i: Json) => i.id)).toEqual([held.id]);
      expect((await report.c.get(`/assets/${spare.id}`)).status).toBe(404);
      expect((await report.c.get(`/assets/by-tag/${spare.tag}`)).status).toBe(404);
      expect((await report.c.get(`/assets/by-tag/${held.tag.toLowerCase()}`)).status).toBe(200);
      expect((await emp.c.get(`/assets/${held.id}`)).status).toBe(404);
      const team = await mgrC.get('/assets');
      expect(team.body.items.map((i: Json) => i.id)).toEqual([held.id]);
      expect((await mgrC.get(`/assets/${spare.id}`)).status).toBe(404);
      expect((await itm.c.get(`/assets/${spare.id}`)).status).toBe(200);
    });

    it('searches and filters, sorts, and answers 400 for unknown filters or sorts', async () => {
      const bySerial = await itm.c.get('/assets?q=SN-SCOPE-2');
      expect(bySerial.body.items.map((i: Json) => i.id)).toEqual([spare.id]);
      expect((await itm.c.get('/assets?q=thinkpad&pageSize=3')).body.items).toHaveLength(3);
      const byStatus = await itm.c.get('/assets?filter[status]=ASSIGNED&filter[holderId]=' + report.user.id);
      expect(byStatus.body.total).toBe(1);
      expect((await itm.c.get(`/assets?filter[locationId]=${loc.floorA}&pageSize=1`)).body.total).toBeGreaterThan(5);
      expect((await itm.c.get(`/assets?filter[locationId]=${loc.roomB}`)).body.total).toBe(0);
      expect((await itm.c.get('/assets?filter[floor]=2')).body.total).toBe(0);
      expect((await itm.c.get('/assets?filter[needsLabel]=true&pageSize=1')).body.total).toBeGreaterThan(0);
      expect((await itm.c.get('/assets?filter[warrantyEndingWithinDays]=30')).status).toBe(200);
      const sorted = await itm.c.get('/assets?sort=tag:desc&pageSize=3');
      const tags = sorted.body.items.map((i: Json) => i.tag);
      expect(tags).toEqual([...tags].sort().reverse());
      expect((await itm.c.get('/assets?filter[nonsense]=1')).status).toBe(400);
      expect((await itm.c.get('/assets?sort=nonsense:asc')).status).toBe(400);
      expect((await itm.c.get('/assets?pageSize=101')).status).toBe(400);
      expect((await itm.c.get('/assets?filter[status]=BOGUS')).status).toBe(400);
    });

    it('detail carries the repair-or-replace indicator and the live book value', async () => {
      const r = await itm.c.get(`/assets/${held.id}`);
      expect(r.body.repairOrReplace).toMatchObject({ recommend: false, reasons: [] });
      const dep = await itm.c.get(`/assets/${held.id}/depreciation?schedule=true`);
      expect(dep.status).toBe(200);
      expect(dep.body).toMatchObject({ method: 'STRAIGHT_LINE', usefulLifeMonths: 36, purchaseCost: '150000.00', salvageValue: '7500.00', monthlyCharge: '3958.33' });
      expect(dep.body.schedule).toHaveLength(36);
      const past = await itm.c.get(`/assets/${held.id}/depreciation?asOf=2040-01-01`);
      expect(past.body.bookValue).toBe('7500.00');
      await owner.$executeRawUnsafe(
        `INSERT INTO maintenance_tickets (asset_id, title, issue, reported_by_id, asset_status_before, parts_cost, labour_cost) VALUES ('${held.id}','Screen','cracked','${itm.user.id}','ASSIGNED',200000,5000)`,
      );
      const again = await itm.c.get(`/assets/${held.id}`);
      expect(again.body.repairOrReplace.recommend).toBe(true);
      expect(again.body.repairOrReplace.reasons).toContain('REPAIR_COST_OVER_RATIO');
      const masked = await hr.c.get(`/assets/${held.id}`);
      expect(masked.body.repairOrReplace).toEqual({ recommend: true, reasons: ['REPAIR_COST_OVER_RATIO'] });
    });

    it('combined timeline lists history, assignments and tickets, newest first, and filters by type', async () => {
      const t = await itm.c.get(`/assets/${held.id}/history`);
      expect(t.status).toBe(200);
      const types = new Set(t.body.items.map((i: Json) => i.type));
      expect(types).toEqual(new Set(['history', 'assignment', 'ticket']));
      const ats = t.body.items.map((i: Json) => i.at);
      expect(ats).toEqual([...ats].sort().reverse());
      const only = await itm.c.get(`/assets/${held.id}/history?filter[type]=ticket`);
      expect(only.body.items.every((i: Json) => i.type === 'ticket')).toBe(true);
      expect(only.body.items[0].data.partsCost).toBe('200000.00');
      const masked = await hr.c.get(`/assets/${held.id}/history?filter[type]=ticket`);
      expect(masked.body.items[0].data.partsCost).toBeUndefined();
      expect((await itm.c.get(`/assets/${held.id}/history?filter[type]=bogus`)).status).toBe(400);
      expect((await report.c.get(`/assets/${spare.id}/history`)).status).toBe(404);
    });
  });

  // ---- update ------------------------------------------------------------------------------------------------------

  describe('update with If-Match and before/after audit', () => {
    it('applies a partial update, bumps the version and writes before and after', async () => {
      const a = await newAsset(itm.c, { serial: 'SN-UPD-1', notes: 'old note' });
      const r = await itm.c.patch(`/assets/${a.id}`, { notes: 'new note', invoiceRef: 'INV-9' }).set('If-Match', '1');
      expect(r.status).toBe(200);
      expect(r.body).toMatchObject({ notes: 'new note', invoiceRef: 'INV-9', version: 2 });
      const rows = await q<{ before: Json; after: Json }>(`SELECT "before", "after" FROM audit_logs WHERE action = 'asset.update' AND entity_id = '${a.id}'`);
      expect(rows).toHaveLength(1);
      expect(rows[0].before).toMatchObject({ notes: 'old note', invoiceRef: null });
      expect(rows[0].after).toMatchObject({ notes: 'new note', invoiceRef: 'INV-9' });
    });

    it('409 for a stale If-Match and for a duplicate serial', async () => {
      const a = await newAsset(itm.c, { serial: 'SN-UPD-2' });
      const b = await newAsset(itm.c, { serial: 'SN-UPD-3' });
      const stale = await itm.c.patch(`/assets/${a.id}`, { notes: 'x' }).set('If-Match', '7');
      expect(stale.status).toBe(409);
      expect(stale.body.details).toMatchObject({ currentVersion: 1, ifMatch: 7 });
      const dup = await itm.c.patch(`/assets/${a.id}`, { serial: 'SN-UPD-3' });
      expect(dup.status).toBe(409);
      expect(dup.body.message).toContain(b.tag);
      expect((await itm.c.patch(`/assets/${a.id}`, { notes: 'x' }).set('If-Match', 'abc')).status).toBe(400);
    });

    it('needs a reason for a condition correction, cost rights for money fields, and uses the catalogue actions', async () => {
      const a = await newAsset(itm.c, { serial: 'SN-UPD-4' });
      expect((await itm.c.patch(`/assets/${a.id}`, { condition: 'FAIR' })).status).toBe(400);
      const ok = await itm.c.patch(`/assets/${a.id}`, { condition: 'FAIR', reason: 'Scratches found at inspection' });
      expect(ok.status).toBe(200);
      expect(await auditCount('asset.correction', a.id)).toBe(1);
      expect(await historyCount(a.id)).toBe(2);
      const cost = await itm.c.patch(`/assets/${a.id}`, { taxAmount: '500.00' });
      expect(cost.status).toBe(400); // money fields are asset.cost.update, a reason-required action
    });

    it('a PATCH of a money field is audited as asset.cost.update with its reason', async () => {
      const a = await newAsset(itm.c, { serial: 'SN-UPD-5', purchaseDate: today(), inServiceDate: today() });
      const r = await itm.c.patch(`/assets/${a.id}`, { taxAmount: '500.00', reason: 'Tax invoice received later' });
      expect(r.status).toBe(200);
      expect(r.body.taxAmount).toBe('500.00');
      expect(await auditCount('asset.cost.update', a.id)).toBe(1);
      expect((await store.c.patch(`/assets/${a.id}`, { notes: 'not mine' })).status).toBe(403); // laptop belongs to IT
    });

    it('locks purchase cost after a month of depreciation to Finance (BR-126)', async () => {
      const a = await newAsset(itm.c, { serial: 'SN-UPD-6', purchaseDate: '2025-01-01', inServiceDate: '2025-01-05' });
      const r = await itm.c.patch(`/assets/${a.id}`, { purchaseCost: '99000.00', reason: 'Correcting the invoice' });
      expect(r.status).toBe(403);
      expect((await hr.c.patch(`/assets/${a.id}`, { notes: 'x' })).status).toBe(403);
    });
  });

  // ---- status ------------------------------------------------------------------------------------------------------

  describe('status changes and the transition map', () => {
    it('409 INVALID_TRANSITION lists the allowed targets and leaves asset and history unchanged', async () => {
      const a = await newAsset(itm.c, { serial: 'SN-ST-1' });
      const before = await historyCount(a.id);
      const r = await itm.c.post(`/assets/${a.id}/status`, { toStatus: 'RETIRED', reason: 'Trying to retire by hand' });
      expect(r.status).toBe(409);
      expect(r.body.code).toBe('INVALID_TRANSITION');
      expect(r.body.details).toMatchObject({ from: 'IN_STOCK', to: 'RETIRED', allowed: ['LOST'] });
      expect(await historyCount(a.id)).toBe(before);
      expect((await itm.c.get(`/assets/${a.id}`)).body).toMatchObject({ status: 'IN_STOCK', version: 1 });
      const back = await itm.c.post(`/assets/${a.id}/status`, { toStatus: 'ORDERED', reason: 'Back to ordered by hand' });
      expect(back.status).toBe(409);
    });

    it('marks lost with a reason (theft needs a police ref) and found again', async () => {
      const a = await newAsset(itm.c, { serial: 'SN-ST-2' });
      expect((await itm.c.post(`/assets/${a.id}/status`, { toStatus: 'LOST', reason: 'short' })).status).toBe(400);
      expect((await itm.c.post(`/assets/${a.id}/status`, { toStatus: 'LOST', reason: 'Stolen from the car park', theft: true })).status).toBe(400);
      const lost = await itm.c.post(`/assets/${a.id}/status`, { toStatus: 'LOST', reason: 'Stolen from the car park', theft: true, ref: 'FIR-2026-77' });
      expect(lost.status).toBe(200);
      expect(lost.body.status).toBe('LOST');
      const rows = await q<{ reason: string }>(`SELECT reason FROM asset_history WHERE asset_id = '${a.id}' AND to_status = 'LOST'`);
      expect(rows[0].reason).toContain('FIR-2026-77');
      const found = await itm.c.post(`/assets/${a.id}/status`, { toStatus: 'IN_STOCK', reason: 'Found behind the shelf' });
      expect(found.body.status).toBe('IN_STOCK');
      expect(await auditCount('asset.status.change', a.id)).toBe(2);
    });

    it('lost from ASSIGNED closes the assignment as LOST and clears the holder; found rejects a pending write-off', async () => {
      const a = await newAsset(itm.c, { serial: 'SN-ST-3' });
      await itm.c.post(`/assets/${a.id}/assign`, { userId: other.id, conditionOut: 'GOOD' });
      const lost = await itm.c.post(`/assets/${a.id}/status`, { toStatus: 'LOST', reason: 'Holder cannot find it' });
      expect(lost.status).toBe(200);
      expect(lost.body.currentHolder).toBeNull();
      expect((await q<{ close_reason: string }>(`SELECT close_reason FROM assignments WHERE asset_id = '${a.id}'`))[0].close_reason).toBe('LOST');
      const d = (await q<{ id: string }>(`INSERT INTO disposals (asset_id, method, reason, proposed_by_id) VALUES ('${a.id}','WRITE_OFF','Lost','${itm.user.id}') RETURNING id::text AS id`))[0].id;
      await owner.$executeRawUnsafe(`UPDATE assets SET disposal_pending = true, pending_disposal_id = '${d}' WHERE id = '${a.id}'`);
      const found = await itm.c.post(`/assets/${a.id}/status`, { toStatus: 'IN_STOCK', reason: 'Found in the other office' });
      expect(found.body).toMatchObject({ status: 'IN_STOCK', disposalPending: false, pendingDisposalId: null });
      expect((await q<{ status: string }>(`SELECT status FROM disposals WHERE id = '${d}'`))[0].status).toBe('REJECTED');
    });

    it('receives an ORDERED asset into stock with who and when', async () => {
      const a = await newAsset(itm.c, { serial: 'SN-ST-4', status: 'ORDERED' });
      expect(a.status).toBe('ORDERED');
      expect(a.inServiceDate).toBeNull();
      const r = await itm.c.post(`/assets/${a.id}/receive`, { locationId: loc.roomA2 });
      expect(r.status).toBe(200);
      expect(r.body).toMatchObject({ status: 'IN_STOCK', inServiceDate: today() });
      expect(r.body.location.id).toBe(loc.roomA2);
      expect((await itm.c.post(`/assets/${a.id}/receive`, {})).status).toBe(409);
    });

    it('bulk status is all or nothing and lists the failures', async () => {
      const x = await newAsset(itm.c, { serial: 'SN-BS-1' });
      const y = await newAsset(itm.c, { serial: 'SN-BS-2' });
      const z = await newAsset(itm.c, { serial: 'SN-BS-3' });
      await itm.c.post(`/assets/${z.id}/assign`, { userId: other.id, conditionOut: 'GOOD' });
      await itm.c.post(`/assets/${z.id}/return`, { conditionIn: 'GOOD', dataWipeMethod: 'CLEAR' });
      const bad = await itm.c.post('/assets/bulk-status', { ids: [x.id, y.id, '3f2b8f0e-0000-4000-8000-000000000000'], toStatus: 'LOST', reason: 'Warehouse flooded overnight' });
      expect(bad.status).toBe(422);
      expect(bad.body.details.failures).toHaveLength(1);
      expect((await itm.c.get(`/assets/${x.id}`)).body.status).toBe('IN_STOCK');
      const ok = await itm.c.post('/assets/bulk-status', { ids: [x.id, y.id], toStatus: 'LOST', reason: 'Warehouse flooded overnight' });
      expect(ok.status).toBe(200);
      expect(ok.body.count).toBe(2);
      expect((await itm.c.get(`/assets/${y.id}`)).body.status).toBe('LOST');
      expect(await auditCount('asset.status.change', y.id)).toBe(1);
      const wrong = await itm.c.post('/assets/bulk-status', { ids: [x.id, z.id], toStatus: 'IN_STOCK', reason: 'Trying an invalid mix' });
      expect(wrong.status).toBe(409);
      expect(wrong.body.code).toBe('INVALID_TRANSITION');
      expect((await itm.c.post('/assets/bulk-status', { ids: Array.from({ length: 201 }, () => z.id), toStatus: 'LOST', reason: 'Too many assets' })).status).toBe(400);
      expect((await hr.c.post('/assets/bulk-status', { ids: [x.id], toStatus: 'IN_STOCK', reason: 'Not allowed for HR' })).status).toBe(403);
    });
  });

  // ---- assignment ----------------------------------------------------------------------------------------------------

  describe('assign, acknowledge, transfer, void, return', () => {
    it('assigns to a user in one transaction: status, holder, condition out, history, audit, notification', async () => {
      const a = await newAsset(itm.c, { serial: 'SN-AS-1' });
      const r = await itm.c.post(`/assets/${a.id}/assign`, { userId: emp.user.id, conditionOut: 'GOOD', note: 'New joiner kit', expectedReturnAt: '2999-01-01' });
      expect(r.status).toBe(201);
      expect(r.body).toMatchObject({ state: 'OPEN', conditionOut: 'GOOD', acknowledgedAt: null, assetTag: a.tag });
      expect(r.body.user.name).toBe('Eli Employee');
      const now = (await itm.c.get(`/assets/${a.id}`)).body;
      expect(now).toMatchObject({ status: 'ASSIGNED', condition: 'GOOD' });
      expect(now.currentHolder.id).toBe(emp.user.id);
      expect(await auditCount('assignment.create', r.body.id)).toBe(1);
      expect(await n(`SELECT COUNT(*)::bigint AS n FROM notifications WHERE user_id = '${emp.user.id}' AND type = 'ASSET_ASSIGNED'`)).toBeGreaterThan(0);
      expect(await n(`SELECT COUNT(*)::bigint AS n FROM asset_history WHERE asset_id = '${a.id}' AND event_type IN ('STATUS_CHANGE','HOLDER_CHANGE')`)).toBe(2);
    });

    it('assigns to a location, refuses an INACTIVE user, warns for a NOTICE user, validates the target', async () => {
      const a = await newAsset(itm.c, { serial: 'SN-AS-2' });
      expect((await itm.c.post(`/assets/${a.id}/assign`, { userId: inactive.id, conditionOut: 'GOOD' })).status).toBe(409);
      expect((await itm.c.post(`/assets/${a.id}/assign`, { conditionOut: 'GOOD' })).status).toBe(400);
      expect((await itm.c.post(`/assets/${a.id}/assign`, { userId: emp.user.id, locationId: loc.roomB, conditionOut: 'GOOD' })).status).toBe(400);
      expect((await itm.c.post(`/assets/${a.id}/assign`, { userId: emp.user.id, conditionOut: 'GOOD', expectedReturnAt: '2000-01-01' })).status).toBe(400);
      expect((await itm.c.get(`/assets/${a.id}`)).body.status).toBe('IN_STOCK');
      const warn = await itm.c.post(`/assets/${a.id}/assign`, { userId: notice.id, conditionOut: 'GOOD' });
      expect(warn.status).toBe(201);
      expect(warn.body.warnings).toEqual(['RECIPIENT_ON_NOTICE']);
      const b = await newAsset(itm.c, { serial: 'SN-AS-3' });
      const room = await itm.c.post(`/assets/${b.id}/assign`, { locationId: loc.roomB, conditionOut: 'GOOD' });
      expect(room.status).toBe(201);
      expect(room.body.location.id).toBe(loc.roomB);
      const view = (await itm.c.get(`/assets/${b.id}`)).body;
      expect(view).toMatchObject({ status: 'ASSIGNED', currentHolder: null });
      expect(view.location.id).toBe(loc.roomB);
    });

    it('409 CONFLICT with the holder name for a second assignment; 409 INVALID_TRANSITION for a non IN_STOCK asset', async () => {
      const a = await newAsset(itm.c, { serial: 'SN-AS-4' });
      await itm.c.post(`/assets/${a.id}/assign`, { userId: emp.user.id, conditionOut: 'GOOD' });
      const second = await itm.c.post(`/assets/${a.id}/assign`, { userId: other.id, conditionOut: 'GOOD' });
      expect(second.status).toBe(409);
      expect(second.body.code).toBe('CONFLICT');
      expect(second.body.message).toContain('Eli Employee');
      expect(second.body.details.holder).toBe('Eli Employee');
      expect(await n(`SELECT COUNT(*)::bigint AS n FROM assignments WHERE asset_id = '${a.id}' AND returned_at IS NULL`)).toBe(1);
      expect(await auditCount('assignment.create.denied')).toBeGreaterThan(0);
      const lost = await newAsset(itm.c, { serial: 'SN-AS-5' });
      await itm.c.post(`/assets/${lost.id}/status`, { toStatus: 'LOST', reason: 'Lost in transit to site' });
      const r = await itm.c.post(`/assets/${lost.id}/assign`, { userId: emp.user.id, conditionOut: 'GOOD' });
      expect(r.status).toBe(409);
      expect(r.body.code).toBe('INVALID_TRANSITION');
      expect(r.body.details).toMatchObject({ from: 'LOST', to: 'ASSIGNED', allowed: ['IN_STOCK', 'DISPOSED'] });
    });

    it('parallel assignments: exactly one wins, the other gets 409 with the winner as holder', async () => {
      for (let round = 0; round < 3; round++) {
        const a = await newAsset(itm.c, { serial: `SN-RACE-${round}` });
        const [r1, r2] = await Promise.all([
          itm.c.post(`/assets/${a.id}/assign`, { userId: emp.user.id, conditionOut: 'GOOD' }),
          sa.c.post(`/assets/${a.id}/assign`, { userId: other.id, conditionOut: 'GOOD' }),
        ]);
        const statuses = [r1.status, r2.status].sort();
        expect(statuses).toEqual([201, 409]);
        const loser = r1.status === 409 ? r1 : r2;
        const winner = r1.status === 201 ? r1 : r2;
        expect(loser.body.code).toBe('CONFLICT');
        expect(loser.body.message).toContain(winner.body.user.name);
        expect(await n(`SELECT COUNT(*)::bigint AS n FROM assignments WHERE asset_id = '${a.id}' AND returned_at IS NULL`)).toBe(1);
        const view = (await itm.c.get(`/assets/${a.id}`)).body;
        expect(view.status).toBe('ASSIGNED');
        expect(view.currentHolder.id).toBe(winner.body.user.id);
        expect(await historyCount(a.id)).toBe(4); // created, status, holder, condition
      }
    });

    it('409 DISPOSAL_PENDING blocks assign, transfer and move, with a denied audit row (BR-161)', async () => {
      const a = await newAsset(itm.c, { serial: 'SN-DP-1' });
      const d = (await q<{ id: string }>(`INSERT INTO disposals (asset_id, method, reason, proposed_by_id) VALUES ('${a.id}','SCRAP','End of life','${itm.user.id}') RETURNING id::text AS id`))[0].id;
      await owner.$executeRawUnsafe(`UPDATE assets SET disposal_pending = true, pending_disposal_id = '${d}' WHERE id = '${a.id}'`);
      const r = await itm.c.post(`/assets/${a.id}/assign`, { userId: emp.user.id, conditionOut: 'GOOD' });
      expect(r.status).toBe(409);
      expect(r.body.code).toBe('DISPOSAL_PENDING');
      expect(r.body.details.disposalId).toBe(d);
      const mv = await itm.c.post(`/assets/${a.id}/move`, { locationId: loc.roomA2, reason: 'Moving the pending item' });
      expect(mv.body.code).toBe('DISPOSAL_PENDING');
      expect((await itm.c.get(`/assets/${a.id}`)).body.disposalPending).toBe(true);
      expect(await auditCount('assignment.create.denied', a.id)).toBeGreaterThan(0);
    });

    it('the holder acknowledges with the condition seen; others get 403; repeating is safe; my items lists it', async () => {
      const a = await newAsset(itm.c, { serial: 'SN-ACK-1' });
      await itm.c.post(`/assets/${a.id}/assign`, { userId: report.user.id, conditionOut: 'GOOD' });
      const mine = await report.c.get('/my/items');
      expect(mine.status).toBe(200);
      const item = mine.body.hardware.find((h: Json) => h.assetId === a.id);
      expect(item).toMatchObject({ tag: a.tag, needsAcknowledgement: true });
      expect(mine.body).toMatchObject({ loans: [], licenseSeats: [] });
      expect((await emp.c.post(`/assets/${a.id}/acknowledge`, {})).status).toBe(403);
      expect((await hr.c.post(`/assets/${a.id}/acknowledge`, {})).status).toBe(403);
      const ok = await report.c.post(`/assets/${a.id}/acknowledge`, { condition: 'GOOD', note: 'All fine' });
      expect(ok.status).toBe(200);
      expect(ok.body.acknowledgedAt).not.toBeNull();
      const again = await report.c.post(`/assets/${a.id}/acknowledge`, {});
      expect(again.body.acknowledgedAt).toBe(ok.body.acknowledgedAt);
      expect((await report.c.get('/my/items')).body.hardware.find((h: Json) => h.assetId === a.id).needsAcknowledgement).toBe(false);
      const free = await newAsset(itm.c, { serial: 'SN-ACK-2' });
      expect((await report.c.post(`/assets/${free.id}/acknowledge`, {})).status).toBe(409);
      expect((await itm.c.get('/my/items')).body.hardware).toEqual([]);
    });

    it('transfers person to person in one transaction and refuses the bad cases', async () => {
      const a = await newAsset(itm.c, { serial: 'SN-TR-1' });
      const first = await itm.c.post(`/assets/${a.id}/assign`, { userId: emp.user.id, conditionOut: 'GOOD' });
      expect((await itm.c.post(`/assets/${a.id}/transfer`, { toUserId: emp.user.id, reason: 'Same person again' })).status).toBe(409);
      expect((await itm.c.post(`/assets/${a.id}/transfer`, { toUserId: inactive.id, reason: 'Give it to a leaver' })).status).toBe(409);
      expect((await itm.c.post(`/assets/${a.id}/transfer`, { toUserId: other.id, reason: 'short' })).status).toBe(400);
      expect((await hr.c.post(`/assets/${a.id}/transfer`, { toUserId: other.id, reason: 'HR may not transfer' })).status).toBe(403);
      const r = await itm.c.post(`/assets/${a.id}/transfer`, { toUserId: other.id, reason: 'Eli moved to another team', conditionOut: 'FAIR' });
      expect(r.status).toBe(201);
      expect(r.body.user.name).toBe('Omar Other');
      expect(r.body.conditionOut).toBe('FAIR');
      const rows = await q<{ close_reason: string; condition_in: string; closed_by_transfer_id: string }>(
        `SELECT close_reason, condition_in, closed_by_transfer_id::text FROM assignments WHERE id = '${first.body.id}'`,
      );
      expect(rows[0]).toMatchObject({ close_reason: 'TRANSFERRED', condition_in: 'FAIR' });
      expect(rows[0].closed_by_transfer_id).not.toBeNull();
      expect(await n(`SELECT COUNT(*)::bigint AS n FROM assignments WHERE asset_id = '${a.id}' AND returned_at IS NULL`)).toBe(1);
      expect(await n(`SELECT COUNT(*)::bigint AS n FROM asset_transfers WHERE asset_id = '${a.id}' AND kind = 'HOLDER_TRANSFER'`)).toBe(1);
      expect(await auditCount('assignment.transfer', r.body.id)).toBe(1);
      expect((await itm.c.get(`/assets/${a.id}`)).body).toMatchObject({ status: 'ASSIGNED', condition: 'FAIR' });
      expect(await n(`SELECT COUNT(*)::bigint AS n FROM notifications WHERE user_id = '${other.id}' AND type = 'TRANSFER_RECEIVED'`)).toBe(1);
      const toRoom = await itm.c.post(`/assets/${a.id}/transfer`, { toLocationId: loc.roomB, reason: 'Parked in the meeting room' });
      expect(toRoom.status).toBe(201);
      expect((await itm.c.get(`/assets/${a.id}`)).body.currentHolder).toBeNull();
      const stock = await newAsset(itm.c, { serial: 'SN-TR-2' });
      const nope = await itm.c.post(`/assets/${stock.id}/transfer`, { toUserId: other.id, reason: 'Nothing to transfer here' });
      expect(nope.status).toBe(409);
      expect(nope.body.code).toBe('INVALID_TRANSITION');
    });

    it('voids a wrong assignment before acknowledgement and refuses it after the window', async () => {
      const a = await newAsset(itm.c, { serial: 'SN-VO-1' });
      const asg = await itm.c.post(`/assets/${a.id}/assign`, { userId: emp.user.id, conditionOut: 'GOOD' });
      expect((await itm.c.post(`/assignments/${asg.body.id}/void`, { reason: 'short' })).status).toBe(400);
      expect((await hr.c.post(`/assignments/${asg.body.id}/void`, { reason: 'HR may not void anything' })).status).toBe(403);
      const v = await itm.c.post(`/assignments/${asg.body.id}/void`, { reason: 'Assigned to the wrong person' });
      expect(v.status).toBe(200);
      expect(v.body).toMatchObject({ state: 'VOIDED', closeReason: 'VOIDED' });
      expect((await itm.c.get(`/assets/${a.id}`)).body).toMatchObject({ status: 'IN_STOCK', currentHolder: null });
      expect(await auditCount('assignment.void', asg.body.id)).toBe(1);
      expect((await itm.c.post(`/assignments/${asg.body.id}/void`, { reason: 'Voiding it a second time' })).body.code).toBe('VOID_NOT_ALLOWED');
      const b = await newAsset(itm.c, { serial: 'SN-VO-2' });
      const asg2 = await itm.c.post(`/assets/${b.id}/assign`, { userId: emp.user.id, conditionOut: 'GOOD' });
      expect((await emp.c.post(`/assets/${b.id}/acknowledge`, {})).status).toBe(200);
      const early = await itm.c.post(`/assignments/${asg2.body.id}/void`, { reason: 'Inside the window still' });
      expect(early.status).toBe(200);
      const c = await newAsset(itm.c, { serial: 'SN-VO-3' });
      const asg3 = await itm.c.post(`/assets/${c.id}/assign`, { userId: emp.user.id, conditionOut: 'GOOD' });
      await emp.c.post(`/assets/${c.id}/acknowledge`, {});
      await owner.$executeRawUnsafe(`UPDATE assignments SET assigned_at = now() - interval '3 days' WHERE id = '${asg3.body.id}'`);
      const late = await itm.c.post(`/assignments/${asg3.body.id}/void`, { reason: 'Far too late for this' });
      expect(late.status).toBe(409);
      expect(late.body.code).toBe('VOID_NOT_ALLOWED');
    });

    it('return: wipe gate, condition, receipt, damaged to repair with a corrective ticket, line statuses', async () => {
      const a = await newAsset(itm.c, { serial: 'SN-RT-1' });
      const asg = await itm.c.post(`/assets/${a.id}/assign`, { userId: emp.user.id, conditionOut: 'GOOD' });
      const noWipe = await itm.c.post(`/assets/${a.id}/return`, { conditionIn: 'GOOD' });
      expect(noWipe.status).toBe(422);
      expect(noWipe.body.details.rule).toBe('BR-216');
      expect((await itm.c.post(`/assets/${a.id}/return`, { conditionIn: 'GOOD', dataWipeMethod: 'NOT_APPLICABLE' })).status).toBe(422);
      expect((await itm.c.get(`/assets/${a.id}`)).body.status).toBe('ASSIGNED');
      const ok = await itm.c.post(`/assets/${a.id}/return`, { conditionIn: 'FAIR', dataWipeMethod: 'PURGE', note: 'Returned at the desk' });
      expect(ok.status).toBe(200);
      expect(ok.body).toMatchObject({ state: 'RETURNED', conditionIn: 'FAIR', dataWipeMethod: 'PURGE', assetStatus: 'IN_STOCK', needsWipe: false });
      expect(ok.body.receipt).toMatchObject({ tag: a.tag, receivedBy: 'Ivy IT', returnedBy: 'Eli Employee', conditionIn: 'FAIR' });
      expect((await itm.c.get(`/assets/${a.id}`)).body).toMatchObject({ status: 'IN_STOCK', condition: 'FAIR', currentHolder: null });
      expect(await auditCount('assignment.return', asg.body.id)).toBe(1);
      expect(await n(`SELECT COUNT(*)::bigint AS n FROM notifications WHERE user_id = '${emp.user.id}' AND type = 'ASSET_RETURNED'`)).toBeGreaterThan(0);
      const again = await itm.c.post(`/assets/${a.id}/return`, { conditionIn: 'GOOD', dataWipeMethod: 'CLEAR' });
      expect(again.status).toBe(409);
      expect(again.body.code).toBe('CONFLICT');

      const d = await newAsset(itm.c, { serial: 'SN-RT-2' });
      const dAsg = await itm.c.post(`/assets/${d.id}/assign`, { userId: emp.user.id, conditionOut: 'GOOD' });
      expect((await itm.c.post(`/assets/${d.id}/return`, { conditionIn: 'MISSING_PARTS' })).status).toBe(400);
      const dmg = await itm.c.post(`/assets/${d.id}/return`, { conditionIn: 'DAMAGED', note: 'Screen is cracked' });
      expect(dmg.status).toBe(200);
      expect(dmg.body).toMatchObject({ assetStatus: 'IN_REPAIR', needsWipe: true });
      expect(dmg.body.maintenanceTicket.number).toBeGreaterThan(0);
      const tickets = await q<{ type: string; status: string; reported_by_id: string }>(`SELECT type, status, reported_by_id::text FROM maintenance_tickets WHERE asset_id = '${d.id}'`);
      expect(tickets).toEqual([{ type: 'CORRECTIVE', status: 'OPEN', reported_by_id: itm.user.id }]);
      expect(await auditCount('ticket.create')).toBeGreaterThan(0);
      // repaired and back in stock without a wipe record: no re-assignment until it is recorded
      await owner.$executeRawUnsafe(`UPDATE assets SET status = 'IN_STOCK' WHERE id = '${d.id}'`);
      const blocked = await itm.c.post(`/assets/${d.id}/assign`, { userId: other.id, conditionOut: 'GOOD' });
      expect(blocked.status).toBe(422);
      expect(blocked.body.details).toMatchObject({ rule: 'BR-216', needsWipe: true });
      expect((await itm.c.post(`/assignments/${dAsg.body.id}/wipe`, { dataWipeMethod: 'DESTROY' })).status).toBe(200);
      expect((await itm.c.post(`/assignments/${dAsg.body.id}/wipe`, { dataWipeMethod: 'CLEAR' })).status).toBe(409);
      expect((await itm.c.post(`/assets/${d.id}/assign`, { userId: other.id, conditionOut: 'GOOD' })).status).toBe(201);

      const m = await newAsset(itm.c, { serial: 'SN-RT-3' });
      await itm.c.post(`/assets/${m.id}/assign`, { userId: emp.user.id, conditionOut: 'GOOD' });
      expect((await itm.c.post(`/assets/${m.id}/return`, { conditionIn: 'GOOD', lineStatus: 'MISSING' })).status).toBe(400);
      const missing = await itm.c.post(`/assets/${m.id}/return`, { conditionIn: 'GOOD', lineStatus: 'MISSING', note: 'Employee cannot find the laptop' });
      expect(missing.status).toBe(200);
      expect(missing.body).toMatchObject({ state: 'LOST', assetStatus: 'LOST' });
      expect((await itm.c.get(`/assets/${m.id}`)).body).toMatchObject({ status: 'LOST', lossReviewPending: true });
    });

    it('lists the assignments of an asset inside the scope and 404 outside it', async () => {
      const a = await newAsset(itm.c, { serial: 'SN-LIST-1' });
      await itm.c.post(`/assets/${a.id}/assign`, { userId: emp.user.id, conditionOut: 'GOOD' });
      const r = await emp.c.get(`/assets/${a.id}/assignments`);
      expect(r.status).toBe(200);
      expect(r.body.total).toBe(1);
      expect((await report.c.get(`/assets/${a.id}/assignments`)).status).toBe(404);
    });
  });

  // ---- move ------------------------------------------------------------------------------------------------------------

  describe('move, bulk move and scan-to-move', () => {
    it('moves an unassigned asset with a reason and history; names the holder when it is held', async () => {
      const a = await newAsset(itm.c, { serial: 'SN-MV-1' });
      expect((await itm.c.post(`/assets/${a.id}/move`, { locationId: loc.roomB, reason: 'short' })).status).toBe(400);
      expect((await itm.c.post(`/assets/${a.id}/move`, { locationId: loc.old, reason: 'Into a closed room' })).status).toBe(400);
      const r = await itm.c.post(`/assets/${a.id}/move`, { locationId: loc.roomB, reason: 'Floor B needs spares' });
      expect(r.status).toBe(200);
      expect(r.body.location.id).toBe(loc.roomB);
      expect(await n(`SELECT COUNT(*)::bigint AS n FROM asset_history WHERE asset_id = '${a.id}' AND event_type = 'LOCATION_CHANGE'`)).toBe(1);
      expect(await auditCount('asset.move', a.id)).toBe(1);
      expect((await itm.c.post(`/assets/${a.id}/move`, { locationId: loc.roomB, reason: 'Already moved there' })).status).toBe(409);
      const held = await newAsset(itm.c, { serial: 'SN-MV-2' });
      await itm.c.post(`/assets/${held.id}/assign`, { userId: emp.user.id, conditionOut: 'GOOD' });
      const refused = await itm.c.post(`/assets/${held.id}/move`, { locationId: loc.roomB, reason: 'Trying to move a held asset' });
      expect(refused.status).toBe(409);
      expect(refused.body.message).toContain('Eli Employee');
      const disposed = await newAsset(itm.c, { serial: 'SN-MV-3' });
      await owner.$executeRawUnsafe(`UPDATE assets SET status = 'DISPOSED' WHERE id = '${disposed.id}'`);
      expect((await itm.c.post(`/assets/${disposed.id}/move`, { locationId: loc.roomB, reason: 'Moving a disposed asset' })).body.code).toBe('INVALID_TRANSITION');
      expect((await hr.c.post(`/assets/${a.id}/move`, { locationId: loc.roomA1, reason: 'HR has no right to move' })).status).toBe(403);
    });

    it('bulk move is all or nothing, lists failures, and shares one correlation id (scan-to-move)', async () => {
      const a = await newAsset(itm.c, { serial: 'SN-BM-1' });
      const b = await newAsset(itm.c, { serial: 'SN-BM-2' });
      const held = await newAsset(itm.c, { serial: 'SN-BM-3' });
      await itm.c.post(`/assets/${held.id}/assign`, { userId: emp.user.id, conditionOut: 'GOOD' });
      const bad = await itm.c.post('/assets/bulk-move', { ids: [a.id, held.id, b.id], locationId: loc.roomB, reason: 'Scanning the whole shelf' });
      expect(bad.status).toBe(422);
      expect(bad.body.details.failures).toEqual([expect.objectContaining({ id: held.id, tag: held.tag, code: 'CONFLICT' })]);
      expect((await itm.c.get(`/assets/${a.id}`)).body.location.id).toBe(loc.roomA1);
      const correlationId = '5b1c8f0e-1111-4222-8333-444455556666';
      const ok = await itm.c.post('/assets/bulk-move', { ids: [a.id, b.id], locationId: loc.roomB, reason: 'Scanning the whole shelf', correlationId });
      expect(ok.status).toBe(200);
      expect(ok.body).toMatchObject({ count: 2, correlationId });
      const rows = await q<{ correlation_id: string }>(`SELECT correlation_id::text FROM audit_logs WHERE action = 'asset.move.bulk' AND entity_id IN ('${a.id}','${b.id}')`);
      expect(rows).toHaveLength(2);
      expect(rows.every((r) => r.correlation_id === correlationId)).toBe(true);
      expect(await n(`SELECT COUNT(DISTINCT bulk_batch_id)::bigint AS n FROM asset_transfers WHERE asset_id IN ('${a.id}','${b.id}')`)).toBe(1);
      const scan = await itm.c.post('/assets/bulk-move', { ids: [a.id], locationId: loc.roomA2, reason: 'Scanning the whole shelf', correlationId });
      expect(scan.status).toBe(200);
      expect((await itm.c.post('/assets/bulk-move', { ids: Array.from({ length: 201 }, () => a.id), locationId: loc.roomB, reason: 'Way too many assets' })).status).toBe(400);
      expect((await itm.c.post('/assets/bulk-move', { ids: [], locationId: loc.roomB, reason: 'Nothing selected at all' })).status).toBe(400);
    });
  });

  // ---- labels ------------------------------------------------------------------------------------------------------------

  describe('labels', () => {
    it('prints an A4 3x8 sheet and a 50x25 roll, counts the print, and demands a reason for a reprint', async () => {
      const ids: string[] = [];
      for (let i = 0; i < 10; i++) ids.push((await newAsset(itm.c, { serial: `SN-LB-${i}` })).id);
      const sheet = await itm.c
        .post('/assets/labels', { ids, layout: 'A4-3x8' })
        .buffer(true)
        .parse((res, cb) => {
          const chunks: Buffer[] = [];
          res.on('data', (c: Buffer) => chunks.push(c));
          res.on('end', () => cb(null, Buffer.concat(chunks)));
        });
      expect(sheet.status).toBe(200);
      expect(sheet.headers['content-type']).toContain('application/pdf');
      const pdf = sheet.body as Buffer;
      expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
      expect((pdf.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length).toBe(1); // 10 labels fit on one A4 sheet of 24
      const a = (await itm.c.get(`/assets/${ids[0]}`)).body;
      expect(a).toMatchObject({ labelPrintCount: 1, needsLabel: false });
      expect(a.labelPrintedAt).not.toBeNull();
      expect(await auditCount('asset.label.print', ids[0])).toBe(1);
      const reprint = await itm.c.post('/assets/labels', { ids: [ids[0]], layout: 'ROLL-50x25' });
      expect(reprint.status).toBe(400);
      expect(reprint.body.details.fields[0].field).toBe('reprintReason');
      const again = await itm.c.post('/assets/labels', { ids: [ids[0], ids[1]], layout: 'ROLL-50x25', reprintReason: 'Label was torn off the lid' });
      expect(again.status).toBe(200);
      expect((await itm.c.get(`/assets/${ids[0]}`)).body.labelPrintCount).toBe(2);
      expect((await itm.c.get(`/assets/${ids[1]}`)).body.labelPrintCount).toBe(2);
      expect((await itm.c.get(`/assets/${ids[5]}`)).body.labelPrintCount).toBe(1);
      expect((await itm.c.post('/assets/labels', { ids: ['3f2b8f0e-0000-4000-8000-000000000000'], layout: 'A4-3x8' })).status).toBe(404);
      expect((await itm.c.post('/assets/labels', { ids: Array.from({ length: 201 }, () => ids[0]), layout: 'A4-3x8' })).status).toBe(400);
      expect((await emp.c.post('/assets/labels', { ids: [ids[0]], layout: 'A4-3x8' })).status).toBe(403);
    });

    it('returns label data with a QR data URL, a PNG and a single PDF; needs assets.label', async () => {
      const a = await newAsset(itm.c, { serial: 'SN-LB-X' });
      const json = await itm.c.get(`/assets/${a.id}/label?format=json`);
      expect(json.status).toBe(200);
      expect(json.body).toMatchObject({ tag: a.tag, url: `/scan?tag=${a.tag}`, modelName: 'ThinkPad T14', labelPrintCount: 0 });
      expect(json.body.qrDataUrl).toMatch(/^data:image\/png;base64,/);
      const png = await itm.c
        .get(`/assets/${a.id}/label?format=png`)
        .buffer(true)
        .parse((res, cb) => {
          const chunks: Buffer[] = [];
          res.on('data', (c: Buffer) => chunks.push(c));
          res.on('end', () => cb(null, Buffer.concat(chunks)));
        });
      expect((png.body as Buffer).subarray(1, 4).toString()).toBe('PNG');
      expect((await itm.c.get(`/assets/${a.id}/label?size=70x35`)).headers['content-type']).toContain('application/pdf');
      expect((await itm.c.get(`/assets/${a.id}/label?format=json`)).body.labelPrintCount).toBe(0);
      expect((await emp.c.get(`/assets/${a.id}/label?format=json`)).status).toBe(403);
    });
  });

  // ---- physical audits ---------------------------------------------------------------------------------------------------

  describe('physical audit sessions', () => {
    it('opens, scans (found, wrong place, unregistered, repeat), closes with accuracy and the missing list', async () => {
      const room = await ins2('Audit room', '/hq/audit-room');
      const mk = async (serial: string, locationId: string) => newAsset(itm.c, { serial, locationId });
      const a1 = await mk('SN-AU-1', room);
      const a2 = await mk('SN-AU-2', room);
      const a3 = await mk('SN-AU-3', room);
      const elsewhere = await mk('SN-AU-4', loc.roomB);
      expect((await emp.c.get('/asset-audits')).status).toBe(403);
      expect((await itm.c.post('/asset-audits', { locationId: loc.old })).status).toBe(400);
      const open = await itm.c.post('/asset-audits', { locationId: room, note: 'Quarterly count' });
      expect(open.status).toBe(201);
      expect(open.body).toMatchObject({ status: 'OPEN', expectedCount: 3, countedCount: 0 });
      expect((await itm.c.post('/asset-audits', { locationId: room })).status).toBe(409);
      const id = open.body.id as string;
      const s1 = await itm.c.post(`/asset-audits/${id}/scans`, { tag: a1.tag, clientScanId: 'c-1' });
      expect(s1.status).toBe(201);
      expect(s1.body.result).toBe('FOUND_OK');
      const rep = await itm.c.post(`/asset-audits/${id}/scans`, { tag: a1.tag.toLowerCase(), clientScanId: 'c-1' });
      expect(rep.body).toMatchObject({ result: 'FOUND_OK', duplicate: true, id: s1.body.id });
      expect((await itm.c.post(`/asset-audits/${id}/scans`, { tag: a2.tag })).body.result).toBe('FOUND_OK');
      expect((await itm.c.post(`/asset-audits/${id}/scans`, { tag: elsewhere.tag })).body.result).toBe('WRONG_PLACE');
      expect((await itm.c.post(`/asset-audits/${id}/scans`, { tag: 'OFT-ZZZ-99999' })).body.result).toBe('UNREGISTERED');
      const mid = await itm.c.get(`/asset-audits/${id}`);
      expect(mid.body).toMatchObject({ countedCount: 4, foundCount: 2 });
      expect(mid.body.missing.map((m: Json) => m.tag)).toEqual([a3.tag]);
      const closed = await itm.c.post(`/asset-audits/${id}/close`);
      expect(closed.status).toBe(200);
      expect(closed.body).toMatchObject({ status: 'CLOSED', accuracyPercent: '50.00', countedCount: 4, foundCount: 2 });
      expect(closed.body.wrongPlace).toHaveLength(1);
      expect(closed.body.unregistered).toHaveLength(1);
      expect((await itm.c.post(`/asset-audits/${id}/scans`, { tag: a3.tag })).status).toBe(409);
      expect((await itm.c.post(`/asset-audits/${id}/close`)).status).toBe(409);
      expect(await auditCount('assetaudit.open', id)).toBe(1);
      expect(await auditCount('assetaudit.close', id)).toBe(1);
      expect((await itm.c.get('/asset-audits?filter[status]=CLOSED')).body.total).toBe(1);
      expect((await itm.c.get('/asset-audits?filter[status]=NOPE')).status).toBe(400);
      expect((await itm.c.post('/asset-audits', { locationId: room })).status).toBe(201); // a new session once the old one is closed
      const tl = await itm.c.get(`/assets/${a1.id}/history?filter[type]=audit`);
      expect(tl.body.items).toHaveLength(1);
    });
    const ins2 = async (name: string, path: string) =>
      (await q<{ id: string }>(`INSERT INTO locations (type, name, path, floor_number) VALUES ('ROOM','${name}','${path}',1) RETURNING id::text AS id`))[0].id;
  });

  // ---- csv importer ----------------------------------------------------------------------------------------------------

  describe('asset CSV importer', () => {
    it('dry run reports per row errors and apply creates everything in one batch', async () => {
      const importer = app.get(AssetCsvImporter);
      const rows: Record<string, string>[] = [
        { itemModel: 'ThinkPad T14', serial: 'IMP-1', condition: 'new', location: 'Room A1', purchaseDate: '2026-02-01', purchaseCost: '90000', currency: 'pkr' },
        { itemModel: 'ThinkPad T14', serial: 'IMP-1', location: 'Room A1' },
        { itemModel: 'Nothing Like It', serial: 'IMP-3', location: 'Room A1' },
        { itemModel: 'ThinkPad T14', serial: '=cmd|calc', location: 'Room A1' },
        { itemModel: 'ThinkPad T14', serial: 'IMP-5', location: 'Nowhere' },
        { itemModel: 'ThinkPad T14', serial: 'IMP-6', location: 'Room A2', purchaseDate: '2999-01-01' },
        { itemModel: 'Mesh chair', location: 'Room A2', purchaseCost: '1.00' },
      ];
      const dry = await importer.validate(rows);
      expect(dry).toMatchObject({ total: 7, valid: 2, errorCount: 5 });
      expect(dry.rows[1].errors[0].message).toContain('duplicate serial');
      expect(dry.rows[3].errors[0].field).toBe('serial');
      const before = await n('SELECT COUNT(*)::bigint AS n FROM assets');
      await expect(importer.apply(rows, { batchId: '5b1c8f0e-1111-4222-8333-444455559999' })).rejects.toMatchObject({ code: 'IMPORT_HAS_ERRORS' });
      expect(await n('SELECT COUNT(*)::bigint AS n FROM assets')).toBe(before);
      const good = [rows[0], rows[6]];
      const res = await importer.apply(good, { batchId: '5b1c8f0e-1111-4222-8333-444455559999', actorId: itm.user.id });
      expect(res.created).toBe(2);
      expect(await n('SELECT COUNT(*)::bigint AS n FROM assets')).toBe(before + 2);
      const au = await q<{ after: Json }>(`SELECT "after" FROM audit_logs WHERE action = 'asset.create' AND "after"->>'importBatchId' = '5b1c8f0e-1111-4222-8333-444455559999'`);
      expect(au).toHaveLength(2);
      expect((await importer.validate([rows[0]])).rows[0].errors[0].message).toContain('already exists');
    });
  });

  it('the audit chain of everything written verifies', async () => {
    await app.get(AuditService).flushDenied();
    expect(await app.get(AuditVerifier).verifyChain()).toMatchObject({ ok: true, breaks: [] });
  });
});
