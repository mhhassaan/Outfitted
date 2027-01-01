import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ClsService } from 'nestjs-cls';
import { AuditVerifier } from '../src/audit/audit-verifier';
import { AuditService } from '../src/audit/audit.service';
import { ClockService } from '../src/common/clock.service';
import { RequestContext } from '../src/common/request-context.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { dayKey } from '../src/stock/stock-math';
import { StockIssueService } from '../src/stock/stock-issue.service';
import { StockJobsService } from '../src/stock/stock-jobs.service';
import { StockAdjustmentApprovalHandler } from '../src/stock/stock-adjustment-approval.handler';
import { ORIGIN, ownerClient } from './helpers';
import { Person, createRbacApp, freshRbacWorld, person } from './rbac-helpers';
import { setSetting } from './requests-helpers';

process.env.ATTACHMENT_DIR = mkdtempSync(join(tmpdir(), 'stock-attach-'));
const PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n');

type Json = Record<string, any>;

describe('consumable stock (integration, SRS 3.8)', () => {
  let app: INestApplication;
  let owner: PrismaClient;
  let roles: Record<string, string>;
  let store: Person, store2: Person, fin: Person, sa: Person, emp: Person, itm: Person;
  const loc: Record<string, string> = {};
  const sl: Record<string, string> = {};
  const item: Record<string, string> = {};

  const q = async <T = Json>(sql: string): Promise<T[]> => owner.$queryRawUnsafe<T[]>(sql);
  const n = async (sql: string) => Number((await q<{ n: bigint }>(sql))[0].n);
  const level = async (itemId: string, stockLocationId: string) => {
    const r = await q<{ quantity: string }>(`SELECT quantity::text FROM stock_levels WHERE item_model_id='${itemId}' AND stock_location_id='${stockLocationId}'`);
    return r[0] ? String(Number(r[0].quantity)) : null;
  };
  const auditCount = (action: string, entityId?: string) => n(`SELECT COUNT(*)::bigint AS n FROM audit_logs WHERE action = '${action}'${entityId ? ` AND entity_id = '${entityId}'` : ''}`);
  const asUser = <T>(userId: string, fn: () => Promise<T>): Promise<T> =>
    app.get(ClsService).run(async () => {
      app.get(RequestContext).setActor({ type: 'USER', id: userId, name: 'Test actor' });
      return fn();
    });
  const receive = async (c: Person['c'], stockLocationId: string, itemModelId: string, quantity: string, unitCost = '100', unit = 'PIECE') => {
    const r = await c.post('/stock/receive', { stockLocationId, reference: 'INV-1', lines: [{ itemModelId, quantity, unit, unitCost }] });
    expect(r.status).toBe(201);
    return r.body as Json[];
  };

  beforeAll(async () => {
    ({ app } = await createRbacApp());
    owner = ownerClient();
    roles = await freshRbacWorld(app);
    store = await person(app, owner, roles, ['ADMIN_STORE'], 'Sam Store');
    store2 = await person(app, owner, roles, ['ADMIN_STORE'], 'Sara Store');
    fin = await person(app, owner, roles, ['FINANCE'], 'Fatima Fin');
    sa = await person(app, owner, roles, ['SYSTEM_ADMIN'], 'Sysadmin');
    emp = await person(app, owner, roles, ['EMPLOYEE'], 'Eli Employee');
    itm = await person(app, owner, roles, ['IT_ASSET_MANAGER'], 'Ivy IT');

    // The shared approval engine decides adjustments over the limits: one step, the Finance person; the fallback is the same person.
    await setSetting(app, 'approver.fallback', fin.user.id);
    await owner.approvalRule.create({
      data: { name: 'Stock adjustment', subject: 'STOCK_ADJUSTMENT', priority: 100, approvalRuleStepsByRule: { create: [{ stepOrder: 1, approverType: 'USER', userId: fin.user.id }] } },
    });

    const ins = async (sql: string) => (await q<{ id: string }>(sql))[0].id;
    const cat = await ins(`INSERT INTO categories (name, kind) VALUES ('Consumables','CONSUMABLE') RETURNING id::text AS id`);
    const assetCat = await ins(`INSERT INTO categories (name, kind, tag_prefix) VALUES ('Laptop','ASSET','LAP') RETURNING id::text AS id`);
    loc.storeRoom = await ins(`INSERT INTO locations (type, name, path, floor_number) VALUES ('ROOM','Store room','/hq/f1/store',1) RETURNING id::text AS id`);
    loc.pantry1 = await ins(`INSERT INTO locations (type, name, path, floor_number) VALUES ('ROOM','Pantry 1','/hq/f1/pantry',1) RETURNING id::text AS id`);
    loc.pantry2 = await ins(`INSERT INTO locations (type, name, path, floor_number) VALUES ('ROOM','Pantry 2','/hq/f2/pantry',2) RETURNING id::text AS id`);
    const model = (name: string, unit: string, extra = '') =>
      ins(
        `INSERT INTO item_models (category_id, name, unit, is_serialised ${extra ? ', ' + extra.split('|')[0] : ''}) VALUES ('${cat}','${name}','${unit}', false ${extra ? ', ' + extra.split('|')[1] : ''}) RETURNING id::text AS id`,
      );
    item.paper = await model('A4 paper', 'ream', 'reorder_point, default_unit_cost|10, 1000');
    item.tea = await model('Tea bags', 'pack', 'pack_size, reorder_point, default_unit_cost|12, 20, 50');
    item.sugar = await model('Sugar', 'kg', 'default_unit_cost|170');
    item.pens = await model('Pens', 'box', 'default_unit_cost|500');
    item.staples = await model('Staples', 'box', 'default_unit_cost|20');
    item.stir = await model('Stirrers', 'pcs', 'default_unit_cost|10');
    item.cups = await model('Paper cups', 'sleeve', 'reorder_point, default_unit_cost|10, 100');
    item.laptop = await ins(`INSERT INTO item_models (category_id, name, is_serialised) VALUES ('${assetCat}','ThinkPad',true) RETURNING id::text AS id`);

    for (const [key, name, kind, locationId, extra] of [
      ['store', 'Central Store', 'STORE', loc.storeRoom, { responsiblePersonId: store.user.id }],
      ['p1', 'Floor 1 Pantry', 'PANTRY', loc.pantry1, { responsibleName: 'Rafiq' }],
      ['p2', 'Floor 2 Pantry', 'PANTRY', loc.pantry2, { responsibleName: 'Ilyas' }],
    ] as const) {
      const r = await sa.c.post('/stock-locations', { name, kind, locationId, ...extra });
      expect(r.status).toBe(201);
      sl[key] = r.body.id;
    }
  });
  afterAll(async () => {
    await app.get(AuditService).flushDenied();
    await app.get(PrismaService).$disconnect();
    await owner.$disconnect();
    await app.close();
  });

  // ---- locations ---------------------------------------------------------------------------------------------------

  describe('stock locations', () => {
    it('lists by kind and floor and refuses a duplicate name', async () => {
      const all = await store.c.get('/stock-locations');
      expect(all.status).toBe(200);
      expect(all.body.map((l: Json) => l.name).sort()).toEqual(['Central Store', 'Floor 1 Pantry', 'Floor 2 Pantry']);
      expect((await store.c.get('/stock-locations?filter[kind]=PANTRY')).body).toHaveLength(2);
      expect((await store.c.get('/stock-locations?filter[floor]=2')).body.map((l: Json) => l.name)).toEqual(['Floor 2 Pantry']);
      const dup = await sa.c.post('/stock-locations', { name: 'central store', kind: 'STORE', locationId: loc.storeRoom });
      expect(dup.status).toBe(409);
    });

    it('updates the responsible person and name, audited', async () => {
      const r = await sa.c.patch(`/stock-locations/${sl.p1}`, { responsibleName: 'Rafiq Ahmed' });
      expect(r.status).toBe(200);
      expect(r.body.responsibleName).toBe('Rafiq Ahmed');
      expect(await auditCount('master.update', sl.p1)).toBe(1);
    });

    it('only settings.manage creates or changes one, and the refusal is audited', async () => {
      const before = await auditCount('access.denied');
      const r = await store.c.post('/stock-locations', { name: 'Hidden', kind: 'STORE', locationId: loc.storeRoom });
      expect(r.status).toBe(403);
      await app.get(AuditService).flushDenied();
      expect(await auditCount('access.denied')).toBeGreaterThan(before);
    });
  });

  // ---- receive and costs -------------------------------------------------------------------------------------------

  describe('receive', () => {
    it('converts packs to pieces and keeps a weighted average cost', async () => {
      const r1 = await receive(store.c, sl.store, item.tea, '2', '600', 'PACK');
      expect(r1[0].quantity).toBe('24');
      expect(r1[0].unitCost).toBe('50');
      expect(r1[0].balanceAfter).toBe('24');
      const r2 = await receive(store.c, sl.store, item.tea, '24', '100', 'PIECE');
      expect(r2[0].balanceAfter).toBe('48');
      const lv = (await store.c.get(`/stock/levels?filter[itemModelId]=${item.tea}&filter[stockLocationId]=${sl.store}`)).body;
      expect(lv.items[0].quantity).toBe('48');
      expect(lv.items[0].avgUnitCost).toBe('75');
      expect(lv.items[0].value).toBe('3600');
      expect(await auditCount('stock.receive')).toBe(2);
    });

    it('refuses fractions for whole units and accepts them for kilograms', async () => {
      const bad = await store.c.post('/stock/receive', { stockLocationId: sl.store, reference: 'x', lines: [{ itemModelId: item.pens, quantity: '1.5', unit: 'PIECE', unitCost: '5' }] });
      expect(bad.status).toBe(400);
      const ok = await store.c.post('/stock/receive', { stockLocationId: sl.store, reference: 'x', lines: [{ itemModelId: item.sugar, quantity: '2.5', unit: 'PIECE', unitCost: '170' }] });
      expect(ok.status).toBe(201);
      expect(ok.body[0].quantity).toBe('2.5');
    });

    it('refuses an asset model and an unknown location', async () => {
      expect((await store.c.post('/stock/receive', { stockLocationId: sl.store, reference: 'x', lines: [{ itemModelId: item.laptop, quantity: '1', unit: 'PIECE', unitCost: '5' }] })).status).toBe(
        400,
      );
      expect(
        (
          await store.c.post('/stock/receive', {
            stockLocationId: '00000000-0000-4000-8000-000000000001',
            reference: 'x',
            lines: [{ itemModelId: item.pens, quantity: '1', unit: 'PIECE', unitCost: '5' }],
          })
        ).status,
      ).toBe(400);
    });
  });

  // ---- issue -------------------------------------------------------------------------------------------------------

  describe('issue and negative stock', () => {
    it('issues, records the recipient and refuses more than is on hand with the level unchanged', async () => {
      await receive(store.c, sl.store, item.paper, '3', '1000');
      const ok = await store.c.post('/stock/issue', { stockLocationId: sl.store, itemModelId: item.paper, quantity: '2', recipientUserId: emp.user.id, reference: 'desk' });
      expect(ok.status).toBe(201);
      expect(ok.body.type).toBe('ISSUE');
      expect(ok.body.quantity).toBe('-2');
      expect(ok.body.balanceAfter).toBe('1');
      expect(ok.body.recipient.id).toBe(emp.user.id);
      const before = await auditCount('stock.issue.denied');
      const bad = await store.c.post('/stock/issue', { stockLocationId: sl.store, itemModelId: item.paper, quantity: '5', recipientName: 'Front desk' });
      expect(bad.status).toBe(409);
      expect(bad.body.code).toBe('INSUFFICIENT_STOCK');
      expect(await level(item.paper, sl.store)).toBe('1');
      await app.get(AuditService).flushDenied();
      expect(await auditCount('stock.issue.denied')).toBe(before + 1);
      expect(await n(`SELECT COUNT(*)::bigint AS n FROM stock_movements WHERE item_model_id='${item.paper}' AND type='ISSUE'`)).toBe(1);
    });

    it('a manual issue needs a recipient: a person, a name or a floor pantry (FR-STK-007)', async () => {
      await receive(store.c, sl.store, item.paper, '1', '1000');
      const none = await store.c.post('/stock/issue', { stockLocationId: sl.store, itemModelId: item.paper, quantity: '1' });
      expect(none.status).toBe(400);
      expect(none.body.details.fields[0].field).toBe('recipientUserId');
      const notPantry = await store.c.post('/stock/issue', { stockLocationId: sl.store, itemModelId: item.paper, quantity: '1', recipientStockLocationId: sl.store });
      expect(notPantry.status).toBe(400);
      expect(notPantry.body.details.fields[0].field).toBe('recipientStockLocationId');
      const floor = await store.c.post('/stock/issue', { stockLocationId: sl.store, itemModelId: item.paper, quantity: '1', recipientStockLocationId: sl.p1 });
      expect(floor.status).toBe(201);
      const name = await owner.stockLocation.findUniqueOrThrow({ where: { id: sl.p1 } });
      expect(floor.body.recipient.name).toBe(name.name);
    });

    it('lets exactly one of two parallel issues of the last unit through', async () => {
      await receive(store.c, sl.p1, item.pens, '1', '500');
      const body = { stockLocationId: sl.p1, itemModelId: item.pens, quantity: '1', recipientName: 'Front desk' };
      const [a, b] = await Promise.all([store.c.post('/stock/issue', body), store2.c.post('/stock/issue', body)]);
      expect([a.status, b.status].sort()).toEqual([201, 409]);
      expect([a.body.code, b.body.code]).toContain('INSUFFICIENT_STOCK');
      expect(await level(item.pens, sl.p1)).toBe('0');
      expect(await n(`SELECT COUNT(*)::bigint AS n FROM stock_movements WHERE item_model_id='${item.pens}' AND stock_location_id='${sl.p1}' AND type='ISSUE'`)).toBe(1);
    });

    it('the database itself refuses a negative level (CHECK)', async () => {
      await expect(owner.$executeRawUnsafe(`UPDATE stock_levels SET quantity = -1 WHERE item_model_id='${item.pens}' AND stock_location_id='${sl.p1}'`)).rejects.toThrow(
        /ck_stock_levels_quantity_nonneg/,
      );
    });

    it('issueForRequestLine joins the caller transaction and rolls back with it', async () => {
      await receive(store.c, sl.store, item.sugar, '10', '170');
      const issue = app.get(StockIssueService);
      const prisma = app.get(PrismaService);
      await expect(
        asUser(store.user.id, () =>
          prisma.runInTx(async () => {
            await issue.issueForRequestLine({
              requestId: await anyRequestId(),
              requestLineId: '00000000-0000-4000-8000-0000000000aa',
              itemModelId: item.sugar,
              quantity: '4',
              recipientUserId: emp.user.id,
            });
            throw new Error('caller failed after the issue');
          }),
        ),
      ).rejects.toThrow('caller failed');
      expect(await level(item.sugar, sl.store)).toBe('12.5');
      const requestId = await anyRequestId();
      const r = await asUser(store.user.id, () =>
        issue.issueForRequestLine({ requestId, requestLineId: '00000000-0000-4000-8000-0000000000aa', itemModelId: item.sugar, quantity: '4', recipientUserId: emp.user.id }),
      );
      expect(r.balanceAfter).toBe('8.5');
      expect(await level(item.sugar, sl.store)).toBe('8.5');
    });

    it('POST /stock/issue with a requestId needs an approved request that has a line for the item, and defaults the recipient to the requester (FR-STK-007)', async () => {
      await receive(store.c, sl.store, item.staples, '20');
      const t = await owner.requestType.create({ data: { code: 'ADHOC-ISSUE', name: 'Ad hoc issue', kind: 'CONSUMABLE', requiresApproval: false } });
      const mk = async (status: 'SUBMITTED' | 'IN_FULFILMENT', itemModelId: string) => {
        const r = await owner.request.create({ data: { requestTypeId: t.id, kind: 'CONSUMABLE', status, requesterId: emp.user.id, createdById: emp.user.id, reason: 'Pens for the desk' } });
        await owner.requestLine.create({ data: { requestId: r.id, itemModelId, quantity: '2' } });
        return r.id;
      };
      const body = (requestId: string, itemModelId: string) => ({ stockLocationId: sl.store, itemModelId, quantity: '2', requestId });
      const notApproved = await store.c.post('/stock/issue', body(await mk('SUBMITTED', item.staples), item.staples));
      expect(notApproved.status).toBe(400);
      expect(notApproved.body.details.fields[0].field).toBe('requestId');
      const wrongItem = await store.c.post('/stock/issue', body(await mk('IN_FULFILMENT', item.sugar), item.staples));
      expect(wrongItem.status).toBe(400);
      expect(wrongItem.body.details.fields[0].field).toBe('requestId');
      const ok = await store.c.post('/stock/issue', body(await mk('IN_FULFILMENT', item.staples), item.staples));
      expect(ok.status).toBe(201);
      const mv = await owner.stockMovement.findUniqueOrThrow({ where: { id: ok.body.id } });
      expect(mv.recipientUserId).toBe(emp.user.id);
      expect(mv.recipientName).toBe('Eli Employee');
    });

    it('a manual receipt keeps the vendor on the movement, and an unknown vendor is refused (FR-STK-006)', async () => {
      const v = await owner.vendor.create({ data: { name: 'Receipt Test Vendor' } });
      const r = await store.c.post('/stock/receive', {
        stockLocationId: sl.store,
        reference: 'INV-V',
        vendorId: v.id,
        lines: [{ itemModelId: item.staples, quantity: '3', unit: 'PIECE', unitCost: '10' }],
      });
      expect(r.status).toBe(201);
      const mv = await owner.stockMovement.findUniqueOrThrow({ where: { id: r.body[0].id } });
      expect(mv.vendorId).toBe(v.id);
      const bad = await store.c.post('/stock/receive', {
        stockLocationId: sl.store,
        reference: 'INV-V',
        vendorId: '00000000-0000-4000-8000-000000000001',
        lines: [{ itemModelId: item.staples, quantity: '1', unit: 'PIECE', unitCost: '10' }],
      });
      expect(bad.status).toBe(400);
    });
  });

  let reqId: string | null = null;
  const anyRequestId = async () => {
    if (reqId) return reqId;
    const t = await owner.requestType.create({ data: { code: 'CONSUMABLE', name: 'Consumable', kind: 'CONSUMABLE', requiresApproval: false } });
    const r = await owner.request.create({
      data: { requestTypeId: t.id, kind: 'CONSUMABLE', status: 'IN_FULFILMENT', requesterId: emp.user.id, createdById: emp.user.id, reason: 'Stationery for the desk' },
    });
    reqId = r.id;
    return r.id;
  };

  // ---- bulk issue, transfer, return --------------------------------------------------------------------------------

  describe('bulk issue, transfer and return', () => {
    it('pairs BULK_ISSUE at the store with TRANSFER_IN at the pantry and names the office boy', async () => {
      await receive(store.c, sl.store, item.pens, '40', '480');
      const r = await store.c.post('/stock/bulk-issue', {
        fromStockLocationId: sl.store,
        toPantryId: sl.p2,
        recipientName: 'Ilyas',
        lines: [
          { itemModelId: item.pens, quantity: '12' },
          { itemModelId: item.tea, quantity: '10' },
        ],
      });
      expect(r.status).toBe(201);
      expect(r.body).toHaveLength(4);
      const bulk = r.body.filter((m: Json) => m.type === 'BULK_ISSUE');
      const inn = r.body.filter((m: Json) => m.type === 'TRANSFER_IN');
      expect(bulk).toHaveLength(2);
      for (const t of inn) {
        expect(bulk.map((b: Json) => b.id)).toContain(t.counterpartId);
        expect(t.recipient.name).toBe('Ilyas');
        expect(t.stockLocation.id).toBe(sl.p2);
      }
      expect(await level(item.pens, sl.store)).toBe('28');
      expect(await level(item.pens, sl.p2)).toBe('12');
      expect(await level(item.tea, sl.p2)).toBe('10');
      expect(await auditCount('stock.bulk_issue')).toBe(1);
    });

    it('refuses the whole bulk issue when one line is short, and a wrong direction', async () => {
      const before = await level(item.pens, sl.store);
      const r = await store.c.post('/stock/bulk-issue', {
        fromStockLocationId: sl.store,
        toPantryId: sl.p1,
        recipientName: 'Rafiq',
        lines: [
          { itemModelId: item.pens, quantity: '5' },
          { itemModelId: item.tea, quantity: '999' },
        ],
      });
      expect(r.status).toBe(409);
      expect(await level(item.pens, sl.store)).toBe(before);
      expect(await level(item.pens, sl.p1)).toBe('0');
      const wrong = await store.c.post('/stock/bulk-issue', { fromStockLocationId: sl.p1, toPantryId: sl.p2, recipientName: 'x', lines: [{ itemModelId: item.pens, quantity: '1' }] });
      expect(wrong.status).toBe(400);
    });

    it('transfers between stores or pantries, and a pantry to store transfer is a return', async () => {
      const t = await store.c.post('/stock/transfer', { fromStockLocationId: sl.p2, toStockLocationId: sl.p1, lines: [{ itemModelId: item.pens, quantity: '2' }], reason: 'Floor 1 ran out' });
      expect(t.status).toBe(201);
      expect(t.body.map((m: Json) => m.type)).toEqual(['TRANSFER_OUT', 'TRANSFER_IN']);
      expect(t.body[0].reference).toBe(t.body[1].reference);
      expect(t.body[1].counterpartId).toBe(t.body[0].id);
      expect(await level(item.pens, sl.p2)).toBe('10');
      expect(await level(item.pens, sl.p1)).toBe('2');
      const ret = await store.c.post('/stock/transfer', {
        fromStockLocationId: sl.p2,
        toStockLocationId: sl.store,
        lines: [{ itemModelId: item.pens, quantity: '3' }],
        reason: 'Unused, back to store',
      });
      expect(ret.body.map((m: Json) => m.type)).toEqual(['TRANSFER_OUT', 'RETURN']);
      expect(await level(item.pens, sl.store)).toBe('31');
      const short = await store.c.post('/stock/transfer', { fromStockLocationId: sl.p1, toStockLocationId: sl.store, lines: [{ itemModelId: item.pens, quantity: '50' }], reason: 'Too many' });
      expect(short.status).toBe(409);
      expect((await store.c.post('/stock/transfer', { fromStockLocationId: sl.p1, toStockLocationId: sl.p1, lines: [{ itemModelId: item.pens, quantity: '1' }], reason: 'Same place' })).status).toBe(
        400,
      );
    });

    it('opposite transfers at the same time do not deadlock and keep the totals', async () => {
      await receive(store.c, sl.p1, item.paper, '5', '1000');
      await receive(store.c, sl.p2, item.paper, '5', '1000');
      const res = await Promise.all([
        store.c.post('/stock/transfer', { fromStockLocationId: sl.p1, toStockLocationId: sl.p2, lines: [{ itemModelId: item.paper, quantity: '2' }], reason: 'Balance floors' }),
        store2.c.post('/stock/transfer', { fromStockLocationId: sl.p2, toStockLocationId: sl.p1, lines: [{ itemModelId: item.paper, quantity: '1' }], reason: 'Balance floors' }),
      ]);
      expect(res.map((r) => r.status)).toEqual([201, 201]);
      expect(await level(item.paper, sl.p1)).toBe('4');
      expect(await level(item.paper, sl.p2)).toBe('6');
    });
  });

  // ---- adjustments -------------------------------------------------------------------------------------------------

  describe('adjustments', () => {
    it('applies a small adjustment at once and writes the ADJUST movement', async () => {
      const r = await store.c.post('/stock/adjustments', { stockLocationId: sl.store, itemModelId: item.pens, delta: '-1', reasonCode: 'DAMAGED', note: 'One box got wet' });
      expect(r.status).toBe(201);
      expect(r.body.status).toBe('APPLIED');
      const m = await q<Json>(`SELECT type::text, quantity::text, reason_code::text, stock_adjustment_id::text FROM stock_movements WHERE stock_adjustment_id='${r.body.id}'`);
      expect(m).toHaveLength(1);
      expect(m[0].type).toBe('ADJUST');
      expect(m[0].quantity).toBe('-1.000');
      expect(await auditCount('stock.adjust.request', r.body.id)).toBe(1);
      expect(await auditCount('stock.adjust.apply', r.body.id)).toBe(1);
    });

    it('needs a reason, a note, and a non-zero delta', async () => {
      const base = { stockLocationId: sl.store, itemModelId: item.pens, delta: '-1', reasonCode: 'WASTAGE', note: 'Spilled in the pantry' };
      expect((await store.c.post('/stock/adjustments', { ...base, reasonCode: undefined })).status).toBe(400);
      expect((await store.c.post('/stock/adjustments', { ...base, reasonCode: 'NOPE' })).status).toBe(400);
      expect((await store.c.post('/stock/adjustments', { ...base, note: 'short' })).status).toBe(400);
      expect((await store.c.post('/stock/adjustments', { ...base, reasonCode: 'THEFT', note: undefined })).status).toBe(400);
      expect((await store.c.post('/stock/adjustments', { ...base, delta: '0' })).status).toBe(400);
    });

    it('holds an adjustment over PKR 5,000 for approval, and one over 10 percent of the level', async () => {
      // value: 12 boxes at 480 = 5,760 > 5,000, which is also 12 of 30 pens (40 percent)
      const big = await store.c.post('/stock/adjustments', { stockLocationId: sl.store, itemModelId: item.pens, delta: '-12', reasonCode: 'WASTAGE', note: 'Water damage in the store room' });
      expect(big.status).toBe(201);
      expect(big.body.status).toBe('PENDING_APPROVAL');
      expect(big.body.valueAmount).toBe('5760');
      expect(await n(`SELECT COUNT(*)::bigint AS n FROM stock_movements WHERE stock_adjustment_id='${big.body.id}'`)).toBe(0);
      expect(await level(item.pens, sl.store)).toBe('30');
      // value 3 x 50 = 150 PKR but 3 of 24 tea ... use sugar: 2 kg of 8.5 is 23 percent at 340 PKR
      const pct = await store.c.post('/stock/adjustments', { stockLocationId: sl.store, itemModelId: item.sugar, delta: '-2', reasonCode: 'WASTAGE', note: 'Bag split open on the shelf' });
      expect(pct.body.status).toBe('PENDING_APPROVAL');
      expect(Number(pct.body.valueAmount)).toBeLessThan(5000);
      expect(Number(pct.body.percentOfLevel)).toBeGreaterThan(10);
      // other approvers are told
      expect(await n(`SELECT COUNT(*)::bigint AS n FROM notifications WHERE type='STOCK_ADJUST_PENDING' AND entity_id='${big.body.id}'`)).toBeGreaterThan(0);
      expect(await n(`SELECT COUNT(*)::bigint AS n FROM notifications WHERE type='STOCK_ADJUST_PENDING' AND entity_id='${big.body.id}' AND user_id='${store.user.id}'`)).toBe(0);
    });

    it('requires a proof for EXPIRED and DAMAGED above the limits (BR-223)', async () => {
      const r = await store.c.post('/stock/adjustments', { stockLocationId: sl.store, itemModelId: item.pens, delta: '-15', reasonCode: 'EXPIRED', note: 'Past the date on the box' });
      expect(r.status).toBe(422);
      expect(r.body.code).toBe('BUSINESS_RULE');
      const bad = await store.c.post('/stock/adjustments', {
        stockLocationId: sl.store,
        itemModelId: item.pens,
        delta: '-15',
        reasonCode: 'EXPIRED',
        note: 'Past the date on the box',
        attachmentId: '00000000-0000-4000-8000-000000000009',
      });
      expect(bad.status).toBe(400);
    });

    it('the requester cannot decide, another stock.approve holder can, and the level is re-checked', async () => {
      const adj = (await store.c.post('/stock/adjustments', { stockLocationId: sl.store, itemModelId: item.pens, delta: '-20', reasonCode: 'WASTAGE', note: 'Flood damage to the shelves' })).body;
      expect(adj.status).toBe('PENDING_APPROVAL');
      const self = await store.c.post(`/stock/adjustments/${adj.id}/decision`, { decision: 'APPROVE' });
      expect(self.status).toBe(403);
      expect(self.body.code).toBe('SELF_APPROVAL');
      expect((await store.c.post(`/stock/adjustments/${adj.id}/decision`, { decision: 'REJECT', comment: 'short' })).status).toBe(400);
      // stock falls so the adjustment no longer fits: 31 - 20 is fine today, so drain first
      const drain = await store.c.post('/stock/issue', { stockLocationId: sl.store, itemModelId: item.pens, quantity: '15', recipientName: 'Front desk' });
      expect(drain.status).toBe(201);
      const refused = await fin.c.post(`/stock/adjustments/${adj.id}/decision`, { decision: 'APPROVE' });
      expect(refused.status).toBe(409);
      expect(refused.body.code).toBe('INSUFFICIENT_STOCK');
      expect((await store.c.get(`/stock/adjustments/${adj.id}`)).body.status).toBe('PENDING_APPROVAL');
      expect(await level(item.pens, sl.store)).toBe('15');
      await receive(store.c, sl.store, item.pens, '10', '480');
      const ok = await fin.c.post(`/stock/adjustments/${adj.id}/decision`, { decision: 'APPROVE', comment: 'Seen the damage, approved' });
      expect(ok.status).toBe(200);
      expect(ok.body.status).toBe('APPLIED');
      expect(ok.body.decidedBy.id).toBe(fin.user.id);
      expect(await level(item.pens, sl.store)).toBe('5');
      expect(await n(`SELECT COUNT(*)::bigint AS n FROM stock_movements WHERE stock_adjustment_id='${adj.id}'`)).toBe(1);
      const again = await fin.c.post(`/stock/adjustments/${adj.id}/decision`, { decision: 'APPROVE' });
      expect(again.status).toBe(409);
      expect(again.body.code).toBe('INVALID_TRANSITION');
    });

    it('rejects with a reason and changes nothing', async () => {
      const adj = (await store.c.post('/stock/adjustments', { stockLocationId: sl.store, itemModelId: item.tea, delta: '30', reasonCode: 'RECEIPT_ERROR', note: 'Delivery note said 30 more' })).body;
      expect(adj.status).toBe('PENDING_APPROVAL');
      const before = await level(item.tea, sl.store);
      const rej = await fin.c.post(`/stock/adjustments/${adj.id}/decision`, { decision: 'REJECT', comment: 'No delivery note was found' });
      expect(rej.status).toBe(200);
      expect(rej.body.status).toBe('REJECTED');
      expect(rej.body.rejectionReason).toBe('No delivery note was found');
      expect(await level(item.tea, sl.store)).toBe(before);
      expect(await auditCount('stock.adjust.reject', adj.id)).toBe(1);
    });

    it('lets the requester cancel and lists by status', async () => {
      const adj = (await store.c.post('/stock/adjustments', { stockLocationId: sl.store, itemModelId: item.tea, delta: '30', reasonCode: 'RECEIPT_ERROR', note: 'Second delivery note said 30 more' }))
        .body;
      expect((await store2.c.post(`/stock/adjustments/${adj.id}/cancel`, { reason: 'Not mine to cancel' })).status).toBe(403);
      const c = await store.c.post(`/stock/adjustments/${adj.id}/cancel`, { reason: 'Entered by mistake, sorry' });
      expect(c.status).toBe(200);
      expect(c.body.status).toBe('CANCELLED');
      const list = await fin.c.get('/stock/adjustments?filter[status]=CANCELLED');
      expect(list.status).toBe(200);
      expect(list.body.items.map((a: Json) => a.id)).toContain(adj.id);
      expect((await emp.c.get('/stock/adjustments')).status).toBe(403);
    });

    it('only stock.approve holders can decide', async () => {
      const adj = (await store.c.post('/stock/adjustments', { stockLocationId: sl.store, itemModelId: item.tea, delta: '30', reasonCode: 'RECEIPT_ERROR', note: 'Third delivery note said 30 more' }))
        .body;
      expect((await itm.c.post(`/stock/adjustments/${adj.id}/decision`, { decision: 'APPROVE' })).status).toBe(403);
    });
  });

  // ---- proof files and the approval seam ---------------------------------------------------------------------------

  describe('proof files and the approval engine seam', () => {
    it('accepts EXPIRED above the limits with a proof uploaded under the adjustment id (FR-STK-029)', async () => {
      await receive(store.c, sl.store, item.pens, '40', '480');
      const id = '7a1d0f0e-5b3c-4e8a-9a55-3c1f2e9d0b11';
      const up = await store.c.agent
        .post('/api/v1/attachments')
        .set('Origin', ORIGIN)
        .set('X-Forwarded-For', '10.9.9.9')
        .field('ownerType', 'STOCK_ADJUSTMENT')
        .field('ownerId', id)
        .attach('file', PDF, { filename: 'expiry-photo.pdf', contentType: 'application/pdf' });
      expect(up.status).toBe(201);
      const base = { id, stockLocationId: sl.store, itemModelId: item.pens, delta: '-20', reasonCode: 'EXPIRED', note: 'Box past the date printed on it' };
      const wrong = await store.c.post('/stock/adjustments', { ...base, id: '7a1d0f0e-5b3c-4e8a-9a55-3c1f2e9d0b99', attachmentId: up.body.id });
      expect(wrong.status).toBe(400);
      const ok = await store.c.post('/stock/adjustments', { ...base, attachmentId: up.body.id });
      expect(ok.status).toBe(201);
      expect(ok.body.id).toBe(id);
      expect(ok.body.status).toBe('PENDING_APPROVAL');
      expect(ok.body.attachments).toHaveLength(1);
      expect((await emp.c.get(`/attachments?filter[ownerType]=STOCK_ADJUSTMENT&filter[ownerId]=${id}`)).status).toBe(404);
    });

    it('saves a chain with the shared engine, decides it through the endpoint and through /approvals, and refuses the requester', async () => {
      const handler = app.get(StockAdjustmentApprovalHandler);
      const a = (await store.c.post('/stock/adjustments', { stockLocationId: sl.store, itemModelId: item.pens, delta: '-14', reasonCode: 'WASTAGE', note: 'Rain came through the window' })).body;
      const b = (await store.c.post('/stock/adjustments', { stockLocationId: sl.store, itemModelId: item.pens, delta: '-13', reasonCode: 'WASTAGE', note: 'Another leak above the shelf' })).body;
      expect([a.status, b.status]).toEqual(['PENDING_APPROVAL', 'PENDING_APPROVAL']);
      expect((await store.c.get(`/stock/adjustments/${a.id}`)).body.approvalChain).toBe(true);
      const steps = await owner.approval.findMany({ where: { subjectType: 'STOCK_ADJUSTMENT', subjectId: a.id } });
      expect(steps).toHaveLength(1);
      expect(steps[0].approverId).toBe(fin.user.id);
      // the requester cannot decide through either door
      expect((await store.c.post(`/stock/adjustments/${a.id}/decision`, { decision: 'APPROVE' })).status).toBe(403);
      const before = Number(await level(item.pens, sl.store));
      // Finance approves through the approvals inbox: the engine calls the handler and the movement carries the step id
      const ok = await fin.c.post(`/approvals/${steps[0].id}/approve`, { comment: 'Approved by the chain' });
      expect(ok.status).toBe(200);
      expect(Number(await level(item.pens, sl.store))).toBe(before - 14);
      expect(await n(`SELECT COUNT(*)::bigint AS n FROM stock_movements WHERE stock_adjustment_id='${a.id}' AND approval_id='${steps[0].id}'`)).toBe(1);
      // and rejects the other one through the stock endpoint, which decides the current step
      const rej = await fin.c.post(`/stock/adjustments/${b.id}/decision`, { decision: 'REJECT', comment: 'The chain rejected this one' });
      expect(rej.status).toBe(200);
      expect((await store.c.get(`/stock/adjustments/${b.id}`)).body.status).toBe('REJECTED');
      expect((await asUser(fin.user.id, () => handler.describe(a.id))).requesterId).toBe(store.user.id);
      await expect(asUser(fin.user.id, () => handler.onApproved(a.id, { deciderId: fin.user.id }))).rejects.toMatchObject({ code: 'INVALID_TRANSITION' });
    });
  });

  // ---- reversal ----------------------------------------------------------------------------------------------------

  describe('reversal', () => {
    it('reverses a receipt once, with an opposite linked ADJUST', async () => {
      await receive(store.c, sl.store, item.stir, '1000', '10');
      const r = await receive(store.c, sl.store, item.stir, '4', '10');
      const before = await level(item.stir, sl.store);
      const rev = await store.c.post(`/stock/movements/${r[0].id}/reverse`, { reasonCode: 'RECEIPT_ERROR', note: 'Delivered to the wrong office' });
      expect(rev.status).toBe(201);
      expect(rev.body.status).toBe('APPLIED');
      expect(rev.body.reversesMovementId).toBe(r[0].id);
      expect(rev.body.delta).toBe('-4');
      const m = await q<Json>(`SELECT type::text, quantity::text, reverses_movement_id::text FROM stock_movements WHERE reverses_movement_id='${r[0].id}'`);
      expect(m).toEqual([{ type: 'ADJUST', quantity: '-4.000', reverses_movement_id: r[0].id }]);
      expect(Number(await level(item.stir, sl.store))).toBe(Number(before) - 4);
      expect(await auditCount('stock.reverse', r[0].id)).toBe(1);
      const twice = await store.c.post(`/stock/movements/${r[0].id}/reverse`, { reasonCode: 'RECEIPT_ERROR', note: 'Trying to reverse it again' });
      expect(twice.status).toBe(409);
      expect(twice.body.code).toBe('REVERSAL_NOT_ALLOWED');
    });

    it('refuses an ADJUST movement and a reversal that would take the level below zero', async () => {
      const adj = await q<{ id: string }>(`SELECT id::text FROM stock_movements WHERE type='ADJUST' LIMIT 1`);
      const r1 = await store.c.post(`/stock/movements/${adj[0].id}/reverse`, { reasonCode: 'ISSUE_ERROR', note: 'Reverse an adjustment' });
      expect(r1.body.code).toBe('REVERSAL_NOT_ALLOWED');
      const rec = await receive(store.c, sl.p1, item.sugar, '3', '170');
      await store.c.post('/stock/issue', { stockLocationId: sl.p1, itemModelId: item.sugar, quantity: '2', recipientName: 'Front desk' });
      const r2 = await store.c.post(`/stock/movements/${rec[0].id}/reverse`, { reasonCode: 'RECEIPT_ERROR', note: 'Stock was already used' });
      expect(r2.status).toBe(409);
      expect(r2.body.code).toBe('INSUFFICIENT_STOCK');
    });

    it('refuses a movement older than stock.reverseWindowDays', async () => {
      const old = new Date(Date.now() - 45 * 86_400_000);
      const rec = await app
        .get(ClockService)
        .runAt(old, () =>
          asUser(store.user.id, () =>
            app
              .get(StockIssueService)
              .receive({ stockLocationId: sl.store, reference: 'OLD', lines: [{ itemModelId: item.paper, quantity: '1', unit: 'PIECE', unitCost: '1000' }] }, { userId: store.user.id }),
          ),
        );
      const r = await store.c.post(`/stock/movements/${rec[0].id}/reverse`, { reasonCode: 'RECEIPT_ERROR', note: 'Too old to reverse now' });
      expect(r.status).toBe(409);
      expect(r.body.code).toBe('REVERSAL_NOT_ALLOWED');
      expect(r.body.details.reason).toBe('WINDOW');
    });

    it('reversing an issue to a request line reopens the line and tells the recipient', async () => {
      const requestId = await anyRequestId();
      const line = await owner.requestLine.create({ data: { requestId, itemModelId: item.stir, quantity: '2', fulfilledQuantity: '2' } });
      await owner.request.update({ where: { id: requestId }, data: { status: 'COMPLETED' } });
      const issued = await asUser(store.user.id, () =>
        app.get(StockIssueService).issueForRequestLine({ requestId, requestLineId: line.id, itemModelId: item.stir, quantity: 2, recipientUserId: emp.user.id }),
      );
      const before = await level(item.stir, sl.store);
      const rev = await store.c.post(`/stock/movements/${issued.movementId}/reverse`, { reasonCode: 'ISSUE_ERROR', note: 'Wrong paper size was issued' });
      expect(rev.status).toBe(201);
      expect(rev.body.status).toBe('APPLIED');
      expect(Number(await level(item.stir, sl.store))).toBe(Number(before) + 2);
      const l = await owner.requestLine.findUnique({ where: { id: line.id } });
      expect(l?.fulfilledQuantity.toString()).toBe('0');
      expect((await owner.request.findUnique({ where: { id: requestId } }))?.status).toBe('IN_FULFILMENT');
      expect(await n(`SELECT COUNT(*)::bigint AS n FROM notifications WHERE user_id='${emp.user.id}' AND type='REQUEST_FULFILLED' AND title LIKE '%corrected%'`)).toBe(1);
    });

    it('holds a large reversal for approval', async () => {
      const r = await receive(store.c, sl.store, item.pens, '30', '480');
      const rev = await store.c.post(`/stock/movements/${r[0].id}/reverse`, { reasonCode: 'RECEIPT_ERROR', note: 'Whole delivery was for another site' });
      expect(rev.status).toBe(201);
      expect(rev.body.status).toBe('PENDING_APPROVAL');
      const before = await level(item.pens, sl.store);
      expect((await fin.c.post(`/stock/adjustments/${rev.body.id}/decision`, { decision: 'APPROVE' })).status).toBe(200);
      expect(Number(await level(item.pens, sl.store))).toBe(Number(before) - 30);
    });

    it('reverses both legs of a bulk issue', async () => {
      await store.c.post('/stock/bulk-issue', { fromStockLocationId: sl.store, toPantryId: sl.p2, recipientName: 'Ilyas', lines: [{ itemModelId: item.stir, quantity: '300' }] });
      const b = await store.c.post('/stock/bulk-issue', { fromStockLocationId: sl.store, toPantryId: sl.p2, recipientName: 'Ilyas', lines: [{ itemModelId: item.stir, quantity: '20' }] });
      const bulk = b.body.find((m: Json) => m.type === 'BULK_ISSUE');
      const storeBefore = await level(item.stir, sl.store);
      const p2Before = await level(item.stir, sl.p2);
      const rev = await store.c.post(`/stock/movements/${bulk.id}/reverse`, { reasonCode: 'ISSUE_ERROR', note: 'Bulk issue went to the wrong floor' });
      expect(rev.status).toBe(201);
      expect(rev.body.pairedAdjustment).toBeDefined();
      expect(rev.body.status).toBe('APPLIED');
      expect(rev.body.pairedAdjustment.status).toBe('APPLIED');
      expect(Number(await level(item.stir, sl.store))).toBe(Number(storeBefore) + 20);
      expect(Number(await level(item.stir, sl.p2))).toBe(Number(p2Before) - 20);
    });
  });

  // ---- counts ------------------------------------------------------------------------------------------------------

  describe('stock counts', () => {
    let countId: string;
    it('opens a count with expected quantities and refuses a second open count', async () => {
      await store.c.post('/stock/bulk-issue', { fromStockLocationId: sl.store, toPantryId: sl.p2, recipientName: 'Ilyas', lines: [{ itemModelId: item.stir, quantity: '300' }] });
      const r = await store.c.post('/stock/counts', { stockLocationId: sl.p2 });
      expect(r.status).toBe(201);
      countId = r.body.id;
      expect(r.body.status).toBe('OPEN');
      expect(r.body.lines.length).toBeGreaterThan(0);
      const pens = r.body.lines.find((l: Json) => l.itemModel.id === item.pens);
      expect(Number(pens.expectedQty)).toBe(Number(await level(item.pens, sl.p2)));
      const dup = await store.c.post('/stock/counts', { stockLocationId: sl.p2 });
      expect(dup.status).toBe(409);
    });

    it('freezes the expected quantity and lists movements made during the count', async () => {
      await store.c.post('/stock/issue', { stockLocationId: sl.p2, itemModelId: item.pens, quantity: '1', recipientName: 'Front desk' });
      const d = (await store.c.get(`/stock/counts/${countId}`)).body;
      const pens = d.lines.find((l: Json) => l.itemModel.id === item.pens);
      expect(pens.movedDuringCount.movements).toBe(1);
      expect(pens.movedDuringCount.quantity).toBe('-1');
      expect(Number(pens.expectedQty)).toBe(Number(await level(item.pens, sl.p2)) + 1);
    });

    it('refuses to submit before every line is counted', async () => {
      const r = await store.c.post(`/stock/counts/${countId}/submit`);
      expect(r.status).toBe(422);
    });

    it('turns each non-zero variance into a COUNT_CORRECTION and applies the count', async () => {
      const d = (await store.c.get(`/stock/counts/${countId}`)).body;
      const lines = d.lines.map((l: Json) => {
        const expected = Number(l.expectedQty);
        const counted = l.itemModel.id === item.stir ? expected - 1 : expected;
        return { lineId: l.id, countedQty: String(counted), note: l.itemModel.id === item.stir ? 'one stirrer missing' : undefined };
      });
      const put = await store.c.put(`/stock/counts/${countId}/lines`, { lines });
      expect(put.status).toBe(200);
      const before = await level(item.stir, sl.p2);
      const sub = await store.c.post(`/stock/counts/${countId}/submit`);
      expect(sub.status).toBe(200);
      const adj = await q<Json>(
        `SELECT a.id::text, a.status::text, a.reason_code::text, a.delta::text FROM stock_adjustments a JOIN stock_count_lines l ON l.id = a.stock_count_line_id WHERE l.stock_count_id='${countId}'`,
      );
      expect(adj.length).toBe(sub.body.lines.filter((l: Json) => Number(l.variance) !== 0).length);
      expect(adj.length).toBeGreaterThan(0);
      expect(adj.every((a) => a.reason_code === 'COUNT_CORRECTION')).toBe(true);
      // counted is one below the frozen expected quantity, so the correction is -1
      expect(Number(await level(item.stir, sl.p2))).toBe(Number(before) - 1);
      expect(sub.body.lines.filter((l: Json) => Number(l.variance) !== 0)).toHaveLength(1);
      expect(sub.body.status).toBe(adj.every((a) => a.status === 'APPLIED') ? 'APPLIED' : 'SUBMITTED');
      expect(await auditCount('stockcount.submit', countId)).toBe(1);
      if (sub.body.status === 'APPLIED') expect(await auditCount('stockcount.apply', countId)).toBe(1);
      expect((await store.c.put(`/stock/counts/${countId}/lines`, { lines: [lines[0]] })).status).toBe(409);
    });

    it('keeps the count SUBMITTED while an adjustment waits, then APPLIED when it is approved', async () => {
      const r = await store.c.post('/stock/counts', { stockLocationId: sl.p1, month: '2026-11' });
      expect(r.status).toBe(201);
      const id = r.body.id;
      const lines = r.body.lines.map((l: Json) => ({ lineId: l.id, countedQty: l.itemModel.id === item.paper ? '0' : l.expectedQty }));
      expect((await store.c.put(`/stock/counts/${id}/lines`, { lines })).status).toBe(200);
      const sub = await store.c.post(`/stock/counts/${id}/submit`);
      expect(sub.status).toBe(200);
      expect(sub.body.status).toBe('SUBMITTED');
      const paper = sub.body.lines.find((l: Json) => l.itemModel.id === item.paper);
      expect(paper.adjustment.status).toBe('PENDING_APPROVAL');
      const ok = await fin.c.post(`/stock/adjustments/${paper.adjustment.id}/decision`, { decision: 'APPROVE', comment: 'Count checked on site' });
      expect(ok.status).toBe(200);
      const after = (await store.c.get(`/stock/counts/${id}`)).body;
      expect(after.status).toBe('APPLIED');
      expect(await level(item.paper, sl.p1)).toBe('0');
      expect((await store.c.get('/stock/counts?filter[status]=APPLIED')).body.items.map((c: Json) => c.id)).toContain(id);
      expect(await auditCount('stockcount.apply', id)).toBe(1);
    });

    it('one count per location and month', async () => {
      expect((await store.c.post('/stock/counts', { stockLocationId: sl.p1, month: '2026-11' })).status).toBe(409);
      expect((await emp.c.get('/stock/counts')).status).toBe(403);
    });
  });

  // ---- low stock and jobs ------------------------------------------------------------------------------------------

  describe('low stock alerts', () => {
    it('alerts once on crossing the reorder point, then once a day, and clears above it', async () => {
      const lowCount = () =>
        n(`SELECT COUNT(*)::bigint AS n FROM notifications WHERE type='LOW_STOCK' AND entity_id=(SELECT id FROM stock_levels WHERE item_model_id='${item.cups}' AND stock_location_id='${sl.p1}')`);
      await receive(store.c, sl.p1, item.cups, '14', '100');
      expect(await lowCount()).toBe(0);
      expect((await store.c.post('/stock/issue', { stockLocationId: sl.p1, itemModelId: item.cups, quantity: '3', recipientName: 'Front desk' })).status).toBe(201); // 11, above the point of 10
      expect(await lowCount()).toBe(0);
      expect((await store.c.post('/stock/issue', { stockLocationId: sl.p1, itemModelId: item.cups, quantity: '1', recipientName: 'Front desk' })).status).toBe(201); // 10, at the point
      const holders = await n(`SELECT COUNT(DISTINCT u.id)::bigint AS n FROM users u JOIN user_roles ur ON ur.user_id=u.id JOIN roles r ON r.id=ur.role_id WHERE r.code='ADMIN_STORE'`);
      expect(await lowCount()).toBe(holders);
      // same day again: no new alert
      expect((await store.c.post('/stock/issue', { stockLocationId: sl.p1, itemModelId: item.cups, quantity: '1', recipientName: 'Front desk' })).status).toBe(201);
      expect(await lowCount()).toBe(holders);
      const lvl = await q<Json>(`SELECT low_stock_notified_at FROM stock_levels WHERE item_model_id='${item.cups}' AND stock_location_id='${sl.p1}'`);
      expect(lvl[0].low_stock_notified_at).not.toBeNull();
      // the job on the same day does nothing more, tomorrow it alerts again
      const jobs = app.get(StockJobsService);
      const sameDay = await jobs.runLowStock({ trigger: 'MANUAL', userId: sa.user.id });
      expect(sameDay.status).toBe('SUCCESS');
      expect(await lowCount()).toBe(holders);
      const tomorrow = new Date(Date.now() + 86_400_000);
      const next = await app.get(ClockService).runAt(tomorrow, () => jobs.runLowStock({ trigger: 'SCHEDULE', asOf: dayKey(tomorrow) }));
      expect(next.status).toBe('SUCCESS');
      expect(next.itemsCreated).toBeGreaterThan(0);
      expect(await lowCount()).toBe(holders * 2);
      const again = await app.get(ClockService).runAt(tomorrow, () => jobs.runLowStock({ trigger: 'SCHEDULE', asOf: dayKey(tomorrow) }));
      expect(again.itemsCreated).toBe(0);
      expect(await lowCount()).toBe(holders * 2);
      // above the point again: the mark is cleared
      await receive(store.c, sl.p1, item.cups, '20', '100');
      const cleared = await q<Json>(`SELECT low_stock_notified_at FROM stock_levels WHERE item_model_id='${item.cups}' AND stock_location_id='${sl.p1}'`);
      expect(cleared[0].low_stock_notified_at).toBeNull();
      const runs = await q<Json>(`SELECT job_name, status::text, triggered_by::text FROM job_runs WHERE job_name='low-stock' ORDER BY started_at`);
      expect(runs.length).toBe(3);
      expect(runs.map((r) => r.triggered_by)).toEqual(['MANUAL', 'SCHEDULE', 'SCHEDULE']);
    });

    it('the low-stock job can be run through the API by jobs.run holders only', async () => {
      expect((await store.c.post('/jobs/low-stock/run', {})).status).toBe(403);
      const r = await sa.c.post('/jobs/low-stock/run', {});
      expect(r.status).toBe(200);
      expect(r.body.jobName).toBe('low-stock');
    });

    it('the count reminder acts on the first working day only, once per location and month', async () => {
      const jobs = app.get(StockJobsService);
      const notCalled = await jobs.runCountReminder({ trigger: 'MANUAL', userId: sa.user.id, asOf: '2027-03-17' });
      expect(notCalled.status).toBe('SKIPPED');
      const day = '2027-03-01'; // a Monday
      const first = await app.get(ClockService).runAt(new Date(`${day}T05:00:00Z`), () => jobs.runCountReminder({ trigger: 'SCHEDULE', asOf: day }));
      expect(first.status).toBe('SUCCESS');
      expect(first.itemsCreated).toBeGreaterThan(0);
      const second = await app.get(ClockService).runAt(new Date(`${day}T05:00:00Z`), () => jobs.runCountReminder({ trigger: 'SCHEDULE', asOf: day }));
      expect(second.itemsCreated).toBe(0);
      expect(await n(`SELECT COUNT(*)::bigint AS n FROM notifications WHERE dedupe_key LIKE 'STOCK_COUNT_DUE:%2027-03'`)).toBe(first.itemsCreated);
    });
  });

  // ---- reads, reports, export, scope ------------------------------------------------------------------------------

  describe('levels, movements, reports and access', () => {
    it('filters levels by location, category and belowReorder', async () => {
      const below = await store.c.get('/stock/levels?filter[belowReorder]=true');
      expect(below.status).toBe(200);
      for (const l of below.body.items) expect(l.belowReorder).toBe(true);
      const store1 = await store.c.get(`/stock/levels?filter[stockLocationId]=${sl.store}&pageSize=5&page=1&sort=quantity:desc`);
      expect(store1.body.items.length).toBeLessThanOrEqual(5);
      expect(store1.body.total).toBeGreaterThan(0);
      expect((await store.c.get('/stock/levels?filter[bogus]=1')).status).toBe(400);
      expect((await store.c.get('/stock/levels?filter[belowReorder]=maybe')).status).toBe(400);
    });

    it('filters movements by type, floor, actor and date and exports CSV', async () => {
      const bulk = await store.c.get('/stock/movements?filter[type]=BULK_ISSUE');
      expect(bulk.body.items.every((m: Json) => m.type === 'BULK_ISSUE')).toBe(true);
      const floor2 = await store.c.get('/stock/movements?filter[floor]=2');
      expect(floor2.body.items.every((m: Json) => m.stockLocation.floor === 2)).toBe(true);
      const mine = await store.c.get(`/stock/movements?filter[actorId]=${store2.user.id}`);
      expect(mine.body.items.every((m: Json) => m.performedBy.id === store2.user.id)).toBe(true);
      const today = dayKey(new Date());
      expect((await store.c.get(`/stock/movements?filter[from]=${today}&filter[to]=${today}`)).body.total).toBeGreaterThan(0);
      expect((await store.c.get('/stock/movements?filter[from]=2020-01-01&filter[to]=2020-01-02')).body.total).toBe(0);
      expect((await store.c.get('/stock/movements?filter[from]=yesterday')).status).toBe(400);
      expect((await store.c.get('/stock/movements?filter[type]=SELL')).status).toBe(400);
      const csv = await store.c.post('/stock/movements/export', { filter: { type: 'RECEIVE' } });
      expect(csv.status).toBe(200);
      expect(csv.headers['content-type']).toContain('text/csv');
      expect(csv.text).toContain('Balance after');
      expect(await auditCount('export.csv')).toBeGreaterThan(0);
    });

    it('serves the three stock reports to holders of reports.view and stock.read', async () => {
      const lv = await fin.c.get('/reports/stock-levels?filter[belowReorder]=false');
      expect(lv.status).toBe(200);
      expect(lv.body.summary.totalValue).toBeDefined();
      const usage = await fin.c.get('/reports/stock-usage-by-floor');
      expect(usage.status).toBe(200);
      const floor2 = usage.body.items.find((i: Json) => i.floor === 2);
      expect(floor2).toBeDefined();
      expect(Number(floor2.quantity)).toBeGreaterThan(0);
      const shrink = await fin.c.get('/reports/shrinkage');
      expect(shrink.status).toBe(200);
      expect(shrink.body.items.some((i: Json) => i.reasonCode === 'DAMAGED' || i.reasonCode === 'WASTAGE')).toBe(true);
      expect(shrink.body.byReason.length).toBeGreaterThan(0);
      // the item reversal corrections are not shrinkage
      expect(shrink.body.items.some((i: Json) => i.reasonCode === 'RECEIPT_ERROR')).toBe(false);
    });

    it('an employee, and an IT manager without reports.view, are refused', async () => {
      for (const path of ['/stock/levels', '/stock/movements', '/stock-locations', '/reports/stock-levels', '/reports/shrinkage']) {
        expect({ path, status: (await emp.c.get(path)).status }).toEqual({ path, status: 403 });
      }
      expect((await emp.c.post('/stock/receive', { stockLocationId: sl.store, reference: 'x', lines: [{ itemModelId: item.pens, quantity: '1', unit: 'PIECE', unitCost: '1' }] })).status).toBe(403);
      expect((await emp.c.post('/stock/issue', { stockLocationId: sl.store, itemModelId: item.pens, quantity: '1' })).status).toBe(403);
      // IT holds stock.read but not stock.issue
      expect((await itm.c.get('/stock/levels')).status).toBe(200);
      expect((await itm.c.post('/stock/issue', { stockLocationId: sl.store, itemModelId: item.pens, quantity: '1' })).status).toBe(403);
      await app.get(AuditService).flushDenied();
      expect(await n(`SELECT COUNT(*)::bigint AS n FROM audit_logs WHERE action='access.denied' AND outcome='DENIED'`)).toBeGreaterThan(2);
    });
  });

  // ---- integrity --------------------------------------------------------------------------------------------------

  describe('ledger integrity', () => {
    it('levels equal the sum of the movements and balanceAfter follows the ledger (4.6.9)', async () => {
      const bad = await q(`
        SELECT coalesce(l.id, m.stock_location_id) AS ref
          FROM stock_levels l
          FULL JOIN (SELECT item_model_id, stock_location_id, sum(quantity) q FROM stock_movements GROUP BY 1, 2) m
            ON m.item_model_id = l.item_model_id AND m.stock_location_id = l.stock_location_id
         WHERE coalesce(m.q, 0) <> coalesce(l.quantity, 0)`);
      expect(bad).toEqual([]);
      const drift = await q(`
        SELECT l.id FROM stock_levels l
         WHERE NOT EXISTS (SELECT 1 FROM stock_movements m WHERE m.item_model_id = l.item_model_id AND m.stock_location_id = l.stock_location_id AND m.balance_after = l.quantity)`);
      expect(drift).toEqual([]);
    });

    it('movements are append only for the application and for the owner', async () => {
      const id = (await q<{ id: string }>(`SELECT id::text FROM stock_movements LIMIT 1`))[0].id;
      await expect(owner.$executeRawUnsafe(`UPDATE stock_movements SET note='x' WHERE id='${id}'`)).rejects.toThrow();
      await expect(owner.$executeRawUnsafe(`DELETE FROM stock_movements WHERE id='${id}'`)).rejects.toThrow();
    });

    it('every stock write is on the audit chain, which verifies', async () => {
      const v = await app.get(AuditVerifier).verifyChain();
      expect(v.ok).toBe(true);
      for (const a of [
        'stock.receive',
        'stock.issue',
        'stock.bulk_issue',
        'stock.transfer',
        'stock.reverse',
        'stock.adjust.request',
        'stock.adjust.apply',
        'stock.adjust.reject',
        'stockcount.submit',
        'stockcount.apply',
      ]) {
        expect({ a, n: (await auditCount(a)) > 0 }).toEqual({ a, n: true });
      }
    });
  });
});
