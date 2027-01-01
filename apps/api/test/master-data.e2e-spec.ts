import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { AuditService } from '../src/audit/audit.service';
import { CustomFieldValidatorService } from '../src/master/custom-fields/custom-field-validator.service';
import { TagSequenceService } from '../src/master/categories/tag-sequence.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { ownerClient } from './helpers';
import { Person, auditActions, countAudit, createRbacApp, freshRbacWorld, person } from './rbac-helpers';

const REASON = 'cleanup after reorganisation';

describe('master data (FR-MDS-001 to 017, FR-CFG-001 to 010)', () => {
  let app: INestApplication;
  let owner: PrismaClient;
  let roles: Record<string, string>;
  let sa: Person;
  let itm: Person;
  let emp: Person;
  let fin: Person;
  let hr: Person;
  let prisma: PrismaService;

  beforeAll(async () => {
    ({ app } = await createRbacApp());
    owner = ownerClient();
    roles = await freshRbacWorld(app);
    prisma = app.get(PrismaService);
    sa = await person(app, owner, roles, ['SYSTEM_ADMIN'], 'Sam Sysadmin');
    itm = await person(app, owner, roles, ['IT_ASSET_MANAGER'], 'Ivy IT');
    emp = await person(app, owner, roles, ['EMPLOYEE'], 'Eli Employee');
    fin = await person(app, owner, roles, ['FINANCE'], 'Fay Finance');
    hr = await person(app, owner, roles, ['HR'], 'Hina HR');
  });
  afterAll(async () => {
    await app.get(AuditService).flushDenied();
    await prisma.$disconnect();
    await owner.$disconnect();
    await app.close();
  });

  const count = async (sql: string) => Number(((await owner.$queryRawUnsafe(sql)) as { n: bigint }[])[0].n);

  describe('departments', () => {
    it('creates, renames and audits; an employee reads but cannot write (403)', async () => {
      const r = await sa.c.post('/departments', { name: 'Engineering Ops', headId: sa.user.id });
      expect(r.status).toBe(201);
      expect(r.body).toMatchObject({ name: 'Engineering Ops', headId: sa.user.id, headName: 'Sam Sysadmin', archivedAt: null });
      expect(r.body.code).toBe('ENGINEER');
      const id = r.body.id as string;
      expect((await sa.c.patch(`/departments/${id}`, { name: 'Engineering Operations' })).body.name).toBe('Engineering Operations');
      expect(await auditActions(owner, id)).toEqual(['master.create', 'master.update']);
      expect((await emp.c.get(`/departments/${id}`)).status).toBe(200);
      expect((await emp.c.get('/departments?filter[archived]=false')).body.total).toBeGreaterThan(0);
      expect((await emp.c.post('/departments', { name: 'Nope Dept' })).status).toBe(403);
      expect((await emp.c.patch(`/departments/${id}`, { name: 'Hacked' })).status).toBe(403);
      expect((await sa.c.get('/departments/00000000-0000-4000-8000-000000000000')).status).toBe(404);
    });

    it('refuses a duplicate active name (409) and an inactive head (400)', async () => {
      expect((await sa.c.post('/departments', { name: 'Finance Team' })).status).toBe(201);
      const dup = await sa.c.post('/departments', { name: 'finance team' });
      expect(dup.status).toBe(409);
      expect(dup.body.code).toBe('CONFLICT');
      const gone = await owner.$queryRaw<{ id: string }[]>`
        INSERT INTO users (employee_code, name, email, status, floor_location_id, joined_at)
        SELECT 'GONE-1', 'Gone User', 'gone@example.test', 'INACTIVE', id, now() FROM locations LIMIT 1 RETURNING id::text AS id`.catch(() => []);
      if (gone.length) {
        const bad = await sa.c.post('/departments', { name: 'Ghost Dept', headId: gone[0].id });
        expect(bad.status).toBe(400);
        expect(bad.body.details.fields[0].field).toBe('headId');
      }
    });

    it('archive needs a reason, is blocked by active users (IN_USE with the count), and restore brings it back', async () => {
      const d = (await sa.c.post('/departments', { name: 'Sales Desk' })).body;
      const loc = await owner.$queryRaw<{ id: string }[]>`SELECT id::text AS id FROM locations LIMIT 1`;
      await owner.$executeRaw`INSERT INTO users (employee_code, name, email, status, floor_location_id, joined_at, department_id)
        VALUES ('SD-1', 'Sales Person', 'sales.person@example.test', 'ACTIVE', ${loc[0].id}::uuid, now(), ${d.id}::uuid)`;
      expect((await sa.c.post(`/departments/${d.id}/archive`, {})).status).toBe(400);
      const blocked = await sa.c.post(`/departments/${d.id}/archive`, { reason: REASON });
      expect(blocked.status).toBe(409);
      expect(blocked.body.code).toBe('IN_USE');
      expect(blocked.body.details.activeUsers).toBe(1);
      expect((await emp.c.post(`/departments/${d.id}/archive`, { reason: REASON })).status).toBe(403);

      const empty = (await sa.c.post('/departments', { name: 'Empty Dept' })).body;
      const ok = await sa.c.post(`/departments/${empty.id}/archive`, { reason: REASON });
      expect(ok.status).toBe(200);
      expect(ok.body.archivedAt).not.toBeNull();
      expect((await sa.c.get('/departments')).body.items.some((x: { id: string }) => x.id === empty.id)).toBe(false);
      expect((await sa.c.get('/departments?filter[archived]=true')).body.items.some((x: { id: string }) => x.id === empty.id)).toBe(true);
      // the archived name can be reused (FR-MDS-008) and the old row restores only when the name is free
      expect((await sa.c.post('/departments', { name: 'Empty Dept' })).status).toBe(201);
      expect((await sa.c.post(`/departments/${empty.id}/restore`)).status).toBe(409);
      expect(await auditActions(owner, empty.id)).toEqual(['master.create', 'master.archive']);
    });

    it('bulk department change is all or nothing with one audit row per user', async () => {
      const target = (await sa.c.post('/departments', { name: 'Bulk Target' })).body;
      const loc = await owner.$queryRaw<{ id: string }[]>`SELECT id::text AS id FROM locations LIMIT 1`;
      const ids: string[] = [];
      for (let i = 0; i < 3; i++) {
        const u = await owner.$queryRaw<{ id: string }[]>`INSERT INTO users (employee_code, name, email, status, floor_location_id, joined_at)
          VALUES (${'BK-' + i}, ${'Bulk ' + i}, ${`bulk${i}@example.test`}, 'ACTIVE', ${loc[0].id}::uuid, now()) RETURNING id::text AS id`;
        ids.push(u[0].id);
      }
      const bad = await hr.c.post('/users/bulk-department', { userIds: [...ids, '00000000-0000-4000-8000-000000000001'], departmentId: target.id, reason: REASON });
      expect(bad.status).toBe(422);
      expect(bad.body.details.failures).toHaveLength(1);
      expect(await count(`SELECT COUNT(*)::bigint AS n FROM users WHERE department_id = '${target.id}'`)).toBe(0);
      const before = await countAudit(owner, 'user.bulk_department');
      const ok = await hr.c.post('/users/bulk-department', { userIds: ids, departmentId: target.id, reason: REASON });
      expect(ok.status).toBe(200);
      expect(ok.body).toMatchObject({ changed: 3 });
      expect(await countAudit(owner, 'user.bulk_department')).toBe(before + 3);
      expect((await itm.c.post('/users/bulk-department', { userIds: ids, departmentId: target.id, reason: REASON })).status).toBe(403);
      expect((await hr.c.post('/users/bulk-department', { userIds: ids, departmentId: target.id })).status).toBe(400);
    });
  });

  describe('locations', () => {
    let site: string;
    let building: string;
    let floor: string;
    let room: string;
    let desk: string;

    it('builds the tree, derives paths and sites, and rejects wrong levels', async () => {
      site = (await sa.c.post('/locations', { name: 'Karachi HQ', type: 'SITE' })).body.id;
      const b = await sa.c.post('/locations', { name: 'Tower A', type: 'BUILDING', parentId: site });
      expect(b.status).toBe(201);
      expect(b.body).toMatchObject({ path: '/Karachi HQ/Tower A', site: 'Karachi HQ' });
      building = b.body.id;
      floor = (await sa.c.post('/locations', { name: 'Level 4', type: 'FLOOR', parentId: building, floorNumber: 4 })).body.id;
      room = (await sa.c.post('/locations', { name: 'Room 401', type: 'ROOM', parentId: floor })).body.id;
      desk = (await sa.c.post('/locations', { name: 'D-401-1', type: 'DESK', parentId: room })).body.id;
      expect((await sa.c.post('/locations', { name: 'Bad Floor', type: 'FLOOR', parentId: room })).status).toBe(400);
      expect((await sa.c.post('/locations', { name: 'Loose Room', type: 'ROOM' })).status).toBe(400);
      expect((await sa.c.post('/locations', { name: 'Room 401', type: 'ROOM', parentId: floor })).status).toBe(409);
      expect((await emp.c.post('/locations', { name: 'X Site', type: 'SITE' })).status).toBe(403);
      const tree = await emp.c.get('/locations?tree=true');
      expect(tree.status).toBe(200);
      const root = (tree.body as { name: string; children: unknown[] }[]).find((n) => n.name === 'Karachi HQ');
      expect(root?.children).toHaveLength(1);
      expect((await sa.c.get('/locations?filter[type]=ROOM&filter[floor]=4')).body.total).toBe(0);
    });

    it('refuses a move that makes a location its own descendant (409) and moves a subtree with new paths', async () => {
      const loop = await sa.c.patch(`/locations/${building}`, { parentId: room });
      expect(loop.status).toBe(409);
      expect(loop.body.details.rule).toBe('BR-147');
      expect((await sa.c.patch(`/locations/${floor}`, { parentId: floor })).status).toBe(409);
      const b2 = (await sa.c.post('/locations', { name: 'Tower B', type: 'BUILDING', parentId: site })).body.id;
      const moved = await sa.c.patch(`/locations/${floor}`, { parentId: b2 });
      expect(moved.status).toBe(200);
      expect(moved.body.path).toBe('/Karachi HQ/Tower B/Level 4');
      expect((await sa.c.get(`/locations/${desk}`)).body.path).toBe('/Karachi HQ/Tower B/Level 4/Room 401/D-401-1');
      expect((await sa.c.patch(`/locations/${room}`, { name: 'Room 402' })).body.path).toBe('/Karachi HQ/Tower B/Level 4/Room 402');
      expect((await sa.c.get(`/locations/${desk}`)).body.path).toBe('/Karachi HQ/Tower B/Level 4/Room 402/D-401-1');
    });

    it('limits the tree to 6 levels', async () => {
      const area = (await sa.c.post('/locations', { name: 'Zone 1', type: 'AREA', parentId: room })).body.id;
      const deep = await sa.c.post('/locations', { name: 'D-deep', type: 'DESK', parentId: area });
      expect(deep.status).toBe(201); // site, building, floor, room, area, desk = 6
      const tooDeep = await sa.c.post('/locations', { name: 'Seventh', type: 'DESK', parentId: deep.body.id });
      expect(tooDeep.status).toBe(400); // a desk cannot hold a child at all
    });

    it('lists vacant desks, links stock locations, and blocks archive with the blocking records', async () => {
      const vacant = await sa.c.get(`/locations/vacant-desks?filter[parentId]=${room}`);
      expect(vacant.status).toBe(200);
      expect(vacant.body.items.map((d: { id: string }) => d.id)).toContain(desk);
      await owner.$executeRaw`INSERT INTO users (employee_code, name, email, status, floor_location_id, desk_location_id, joined_at)
        VALUES ('DK-1', 'Desk Holder', 'desk.holder@example.test', 'ACTIVE', ${floor}::uuid, ${desk}::uuid, now())`;
      const after = await sa.c.get(`/locations/vacant-desks?filter[parentId]=${room}`);
      expect(after.body.items.map((d: { id: string }) => d.id)).not.toContain(desk);

      const sl = await owner.$queryRaw<{ id: string }[]>`INSERT INTO stock_locations (name, kind, location_id) VALUES ('Level 4 Pantry', 'PANTRY', ${room}::uuid) RETURNING id::text AS id`;
      const model = await owner.$queryRaw<
        { id: string }[]
      >`INSERT INTO item_models (category_id, name) SELECT id, 'Tea Bags' FROM categories WHERE kind = 'CONSUMABLE' LIMIT 1 RETURNING id::text AS id`.catch(() => []);
      expect((await sa.c.get(`/locations/${room}`)).body.stockLocations).toEqual([expect.objectContaining({ name: 'Level 4 Pantry', kind: 'PANTRY' })]);
      if (model.length) await owner.$executeRaw`INSERT INTO stock_levels (item_model_id, stock_location_id, quantity) VALUES (${model[0].id}::uuid, ${sl[0].id}::uuid, 5)`;
      const blocked = await sa.c.post(`/locations/${room}/archive`, { reason: REASON });
      expect(blocked.status).toBe(409);
      expect(blocked.body.code).toBe('IN_USE');
      expect(Object.keys(blocked.body.details.blockers)).toEqual(expect.arrayContaining(['children']));
      if (model.length) expect(Object.keys(blocked.body.details.blockers)).toContain('stockLocations');
      const deskBlocked = await sa.c.post(`/locations/${desk}/archive`, { reason: REASON });
      expect(deskBlocked.status).toBe(409);
      expect(Object.keys(deskBlocked.body.details.blockers)).toEqual(['users']);
      expect((await emp.c.post(`/locations/${desk}/archive`, { reason: REASON })).status).toBe(403);
      const free = (await sa.c.post('/locations', { name: 'Spare Room', type: 'ROOM', parentId: floor })).body.id;
      expect((await sa.c.post(`/locations/${free}/archive`, { reason: REASON })).status).toBe(200);
      expect((await sa.c.post(`/locations/${free}/archive`, { reason: REASON })).status).toBe(200); // repeat is safe
    });
  });

  describe('categories, tag sequences and custom fields', () => {
    let laptop: string;
    let computers: string;
    let tags: TagSequenceService;
    let validator: CustomFieldValidatorService;

    beforeAll(() => {
      tags = app.get(TagSequenceService);
      validator = app.get(CustomFieldValidatorService);
    });

    it('creates categories with a TagSequence row, enforces ASSET rules and unique prefix', async () => {
      computers = (await sa.c.post('/categories', { name: 'Test Computers', kind: 'ASSET', tagPrefix: 'tcp', usefulLifeMonths: 36, salvagePercent: 10 })).body.id;
      const c = await sa.c.get(`/categories/${computers}`);
      expect(c.body).toMatchObject({ tagPrefix: 'TCP', usefulLifeMonths: 36, salvagePercent: '10.00', costMasked: false });
      expect(await count("SELECT COUNT(*)::bigint AS n FROM tag_sequences WHERE prefix = 'TCP'")).toBe(1);
      expect((await sa.c.post('/categories', { name: 'No Prefix', kind: 'ASSET', usefulLifeMonths: 12 })).status).toBe(400);
      const dup = await sa.c.post('/categories', { name: 'Other Computers', kind: 'ASSET', tagPrefix: 'TCP', usefulLifeMonths: 12 });
      expect(dup.status).toBe(409);
      expect(dup.body.details.field).toBe('tagPrefix');
      laptop = (await sa.c.post('/categories', { name: 'Test Laptop', kind: 'ASSET', parentId: computers, tagPrefix: 'TLP', usefulLifeMonths: 36 })).body.id;
      expect((await emp.c.post('/categories', { name: 'Nope', kind: 'LICENSE' })).status).toBe(403);
      const masked = (await emp.c.get(`/categories/${computers}`)).body;
      expect(masked).toMatchObject({ costMasked: true, tagPrefix: 'TCP' });
      expect(masked.salvagePercent).toBeUndefined();
      expect((await fin.c.get(`/categories/${computers}`)).body.salvagePercent).toBe('10.00');
      const seq = await sa.c.get('/tag-sequences');
      expect(seq.body).toEqual(expect.arrayContaining([expect.objectContaining({ prefix: 'TCP', nextValue: '1', categoryId: computers })]));
      expect((await emp.c.get('/tag-sequences')).status).toBe(403);
    });

    it('detects category loops (409) and blocks kind change and archive while in use', async () => {
      expect((await sa.c.patch(`/categories/${computers}`, { parentId: laptop })).status).toBe(409);
      expect((await itm.c.post('/item-models', { categoryId: laptop, manufacturer: 'Dell', name: 'Latitude 5440' })).status).toBe(201);
      const kind = await sa.c.patch(`/categories/${laptop}`, { kind: 'CONSUMABLE' });
      expect(kind.status).toBe(409);
      expect(kind.body.code).toBe('IN_USE');
      const arch = await sa.c.post(`/categories/${computers}/archive`, { reason: REASON });
      expect(arch.status).toBe(409);
      expect(arch.body.details.activeChildren).toBe(1);
      expect((await sa.c.patch(`/categories/${laptop}`, { usefulLifeMonths: 48 })).body.usefulLifeMonths).toBe(48);
    });

    it('allocates tags from the database: unique under concurrency, and a rolled back transaction leaves no gap', async () => {
      const results = await Promise.all(Array.from({ length: 12 }, () => prisma.runInTx(() => tags.allocate('TCP'))));
      const flat = results.flat();
      expect(new Set(flat).size).toBe(12);
      expect(flat.every((t) => /^OFT-TCP-\d{5}$/.test(t))).toBe(true);
      const nums = flat.map((t) => Number(t.slice(-5))).sort((a, b) => a - b);
      expect(nums[0]).toBe(1);
      expect(nums[11]).toBe(12);
      await expect(
        prisma.runInTx(async () => {
          await tags.allocate('TCP', 5);
          throw new Error('rollback');
        }),
      ).rejects.toThrow('rollback');
      const [next] = await prisma.runInTx(() => tags.allocate('TCP'));
      expect(next).toBe('OFT-TCP-00013');
      const block = await prisma.runInTx(() => tags.allocate('TCP', 3));
      expect(block).toEqual(['OFT-TCP-00014', 'OFT-TCP-00015', 'OFT-TCP-00016']);
      expect(await tags.prefixOfCategory(laptop)).toBe('TLP');
    });

    let fieldId: string;
    it('defines custom fields with inheritance and refuses duplicate keys across the tree', async () => {
      const f = await sa.c.post('/custom-fields', { categoryId: computers, target: 'ASSET', key: 'ram_gb', label: 'RAM (GB)', type: 'NUMBER', required: true });
      expect(f.status).toBe(201);
      fieldId = f.body.id;
      const sel = await sa.c.post('/custom-fields', { categoryId: laptop, target: 'ASSET', key: 'color', label: 'Colour', type: 'DROPDOWN', options: ['Black', 'Silver'] });
      expect(sel.status).toBe(201);
      expect((await sa.c.post('/custom-fields', { categoryId: laptop, target: 'ASSET', key: 'ram_gb', label: 'Dup', type: 'NUMBER' })).status).toBe(409);
      expect((await sa.c.post('/custom-fields', { categoryId: computers, target: 'ASSET', key: 'color', label: 'Dup', type: 'TEXT' })).status).toBe(409);
      expect((await sa.c.post('/custom-fields', { categoryId: computers, target: 'ASSET', key: 'Bad Key', label: 'x', type: 'TEXT' })).status).toBe(400);
      expect((await sa.c.post('/custom-fields', { categoryId: computers, target: 'ASSET', key: 'pick', label: 'x', type: 'DROPDOWN' })).status).toBe(400);
      expect((await emp.c.post('/custom-fields', { categoryId: computers, key: 'zz', label: 'x', type: 'TEXT' })).status).toBe(403);
      const eff = await emp.c.get(`/custom-fields/effective?categoryId=${laptop}&target=ASSET`);
      expect(eff.body.map((d: { key: string; inherited: boolean }) => [d.key, d.inherited])).toEqual([
        ['ram_gb', true],
        ['color', false],
      ]);
    });

    it('validates and normalises customFields for a category (exported validator)', async () => {
      const ok = await validator.validate(laptop, 'ASSET', { ram_gb: 16, color: ' Black ' });
      expect(ok).toEqual({ ram_gb: 16, color: 'Black' });
      await expect(validator.validate(laptop, 'ASSET', { color: 'Black' })).rejects.toMatchObject({
        code: 'VALIDATION_FAILED',
        details: { fields: [{ field: 'customFields.ram_gb', message: 'Ram_gb is required' }] },
      });
      await expect(validator.validate(laptop, 'ASSET', { ram_gb: '16', color: 'Red', nope: 1 })).rejects.toMatchObject({
        details: {
          fields: expect.arrayContaining([
            expect.objectContaining({ field: 'customFields.ram_gb' }),
            expect.objectContaining({ field: 'customFields.color' }),
            expect.objectContaining({ field: 'customFields.nope' }),
          ]),
        },
      });
      expect(await validator.validate(laptop, 'ASSET', { ram_gb: '8' }, { coerce: true })).toEqual({ ram_gb: 8 });
      await expect(validator.validate(laptop, 'ASSET', [1] as never)).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    });

    it('keeps a field type and a used dropdown option once values are saved (409), allows adding options', async () => {
      const cat = await owner.$queryRaw<{ id: string }[]>`SELECT id::text AS id FROM custom_field_definitions WHERE key = 'color' AND category_id = ${laptop}::uuid`;
      const model = (await itm.c.post('/item-models', { categoryId: laptop, manufacturer: 'Lenovo', name: 'ThinkPad T14', customFields: {} })).body;
      expect(model.id).toBeDefined();
      expect((await itm.c.get(`/item-models/${model.id}`)).status).toBe(200);
      const target = await sa.c.post('/custom-fields', { categoryId: laptop, target: 'ITEM_MODEL', key: 'tier', label: 'Tier', type: 'DROPDOWN', options: ['Basic', 'Pro'] });
      expect(target.status).toBe(201);
      expect((await itm.c.patch(`/item-models/${model.id}`, { customFields: { tier: 'Pro' } })).status).toBe(200);
      const retype = await sa.c.patch(`/custom-fields/${target.body.id}`, { type: 'TEXT' });
      expect(retype.status).toBe(409);
      expect(retype.body.code).toBe('CONFLICT');
      const remove = await sa.c.patch(`/custom-fields/${target.body.id}`, { options: ['Basic'] });
      expect(remove.status).toBe(409);
      expect(remove.body.details.option).toBe('Pro');
      const add = await sa.c.patch(`/custom-fields/${target.body.id}`, { options: ['Basic', 'Pro', 'Max'] });
      expect(add.status).toBe(200);
      expect(add.body.options).toEqual(['Basic', 'Pro', 'Max']);
      // label and required are always editable
      expect((await sa.c.patch(`/custom-fields/${fieldId}`, { label: 'Memory (GB)' })).body.label).toBe('Memory (GB)');
      void cat;
      const arch = await sa.c.post(`/custom-fields/${target.body.id}/archive`, { reason: REASON });
      expect(arch.status).toBe(200);
      expect(arch.body.archivedAt).not.toBeNull();
      // the stored value is kept on the model even though the definition is archived
      expect((await itm.c.get(`/item-models/${model.id}`)).body.customFields).toEqual({ tier: 'Pro' });
      expect(await auditActions(owner, target.body.id)).toEqual(['customfield.create', 'customfield.update', 'customfield.archive']);
    });
  });

  describe('item models, catalogue and vendors', () => {
    let consumable: string;
    let laptopCat: string;
    let modelId: string;
    let vendorId: string;

    beforeAll(async () => {
      consumable = (await sa.c.post('/categories', { name: 'Test Stationery', kind: 'CONSUMABLE' })).body.id;
      laptopCat = (await owner.$queryRaw<{ id: string }[]>`SELECT id::text AS id FROM categories WHERE name = 'Test Laptop'`)[0].id;
    });

    it('suggests an asset category for a serial or a high cost, and a consumable one for a cheap asset (FR-AST-005)', async () => {
      const cheap = await itm.c.post('/item-models', { categoryId: consumable, name: 'Suggest Stapler', defaultUnitCost: '400.00' });
      expect(cheap.status).toBe(201);
      expect(cheap.body.kindSuggestion).toBeNull();
      const serial = await itm.c.post('/item-models', { categoryId: consumable, name: 'Suggest Serial Scanner', isSerialised: true, defaultUnitCost: '400.00' });
      expect(serial.body.kindSuggestion).toMatchObject({ suggestedKind: 'ASSET' });
      expect(serial.body.kindSuggestion.message).toMatch(/serial number/);
      const costly = await itm.c.post('/item-models', { categoryId: consumable, name: 'Suggest Plotter', defaultUnitCost: '10001.00' });
      expect(costly.body.kindSuggestion).toMatchObject({ suggestedKind: 'ASSET' });
      const asset = await itm.c.post('/item-models', { categoryId: laptopCat, name: 'Suggest Cable Tester', defaultUnitCost: '300.00' });
      expect(asset.body.kindSuggestion).toMatchObject({ suggestedKind: 'CONSUMABLE' });
    });

    it('creates models: reorder point on consumables only, vendor and custom fields validated', async () => {
      vendorId = (await itm.c.post('/vendors', { name: 'Paper Mart', contactName: 'Zed', phone: '+92 300 1234567', email: 'Sales@PaperMart.test', taxNumber: '1234567-8', paymentTerms: 'Net 30' }))
        .body.id;
      const ok = await itm.c.post('/item-models', {
        categoryId: consumable,
        name: 'A4 Paper 80gsm',
        sku: 'PAPER-A4',
        unit: 'ream',
        packSize: 5,
        reorderPoint: 20,
        reorderQuantity: 100,
        defaultUnitCost: '1250.50',
        preferredVendorId: vendorId,
        isRequestable: true,
      });
      expect(ok.status).toBe(201);
      modelId = ok.body.id;
      expect(ok.body).toMatchObject({ reorderPoint: 20, defaultUnitCost: '1250.50', costMasked: false, categoryKind: 'CONSUMABLE', packSize: 5 });
      const bad = await itm.c.post('/item-models', { categoryId: laptopCat, name: 'Has Reorder', reorderPoint: 3 });
      expect(bad.status).toBe(400);
      expect(bad.body.details.fields[0].field).toBe('reorderPoint');
      expect((await itm.c.post('/item-models', { categoryId: consumable, name: 'Dup Sku', sku: 'paper-a4' })).status).toBe(409);
      expect((await itm.c.post('/item-models', { categoryId: consumable, name: 'Bad Vendor', preferredVendorId: '00000000-0000-4000-8000-000000000000' })).status).toBe(400);
      expect((await itm.c.post('/item-models', { categoryId: laptopCat, name: 'Missing RAM', customFields: { color: 'Black' } })).body.details.fields).toEqual(
        expect.arrayContaining([expect.objectContaining({ field: 'customFields.color', message: 'Unknown custom field' })]),
      );
      expect((await emp.c.post('/item-models', { categoryId: consumable, name: 'Employee Made' })).status).toBe(403);
      expect((await itm.c.get('/item-models/00000000-0000-4000-8000-000000000000')).status).toBe(404);
      expect((await itm.c.patch(`/item-models/${modelId}`, { reorderPoint: 25 })).body.reorderPoint).toBe(25);
    });

    it('serves the requestable catalogue to requests.create holders without cost fields', async () => {
      const hidden = await itm.c.post('/item-models', { categoryId: consumable, name: 'Hidden Stock Item', isRequestable: false });
      expect(hidden.status).toBe(201);
      const archived = (await itm.c.post('/item-models', { categoryId: consumable, name: 'Archived Item' })).body.id;
      expect((await itm.c.post(`/item-models/${archived}/archive`, { reason: REASON })).status).toBe(200);
      const cat = await emp.c.get('/item-models/catalogue?filter[kind]=CONSUMABLE&q=paper');
      expect(cat.status).toBe(200);
      expect(cat.body.items).toHaveLength(1);
      expect(cat.body.items[0]).toMatchObject({ name: 'A4 Paper 80gsm', categoryKind: 'CONSUMABLE' });
      expect(cat.body.items[0].defaultUnitCost).toBeUndefined();
      const names = (await emp.c.get('/item-models/catalogue?filter[kind]=CONSUMABLE')).body.items.map((i: { name: string }) => i.name);
      expect(names).not.toContain('Hidden Stock Item');
      expect(names).not.toContain('Archived Item');
      expect((await emp.c.get('/item-models/catalogue?filter[bogus]=1')).status).toBe(400);
      expect((await hr.c.get('/item-models/catalogue')).status).toBe(403);
    });

    it('masks cost on item models and contact detail on vendors for callers without the permission', async () => {
      const seenByEmp = (await emp.c.get(`/item-models/${modelId}`)).body;
      expect(seenByEmp.costMasked).toBe(true);
      expect(seenByEmp.defaultUnitCost).toBeUndefined();
      expect((await fin.c.get(`/item-models/${modelId}`)).body.defaultUnitCost).toBe('1250.50');
      const v = (await emp.c.get(`/vendors/${vendorId}`)).body;
      expect(v).toMatchObject({ name: 'Paper Mart', contactMasked: true });
      expect(v.email).toBeUndefined();
      const full = (await itm.c.get(`/vendors/${vendorId}`)).body;
      expect(full).toMatchObject({ contactMasked: false, email: 'sales@papermart.test', paymentTerms: 'Net 30', taxNumber: '1234567-8', withholdingRate: '0.00' });
    });

    it('validates and archives vendors', async () => {
      expect((await itm.c.post('/vendors', { name: 'paper mart' })).status).toBe(409);
      expect((await itm.c.post('/vendors', { name: 'Bad Email', email: 'nope' })).status).toBe(400);
      expect((await itm.c.post('/vendors', { name: 'Bad Phone', phone: 'abc' })).status).toBe(400);
      expect((await emp.c.post('/vendors', { name: 'Employee Vendor' })).status).toBe(403);
      expect((await fin.c.patch(`/vendors/${vendorId}`, { notes: 'x' })).status).toBe(403);
      expect((await itm.c.patch(`/vendors/${vendorId}`, { paymentTerms: 'Net 45' })).body.paymentTerms).toBe('Net 45');
      expect((await itm.c.patch('/vendors/00000000-0000-4000-8000-000000000000', { notes: 'x' })).status).toBe(404);
      expect((await itm.c.post(`/vendors/${vendorId}/archive`, {})).status).toBe(400);
      expect((await itm.c.post(`/vendors/${vendorId}/archive`, { reason: REASON })).status).toBe(200);
      expect((await itm.c.post('/vendors', { name: 'Paper Mart' })).status).toBe(201); // the archived name is free again
      expect(await auditActions(owner, vendorId)).toEqual(['master.create', 'master.update', 'master.archive']);
    });

    it('exports lists with POST, a BOM, formula safe cells and an export.csv audit row', async () => {
      await itm.c.post('/vendors', { name: '=HYPERLINK("http://evil.test")', notes: '@x' });
      const before = await countAudit(owner, 'export.csv');
      const res = await itm.c
        .post('/vendors/export', { q: 'HYPERLINK' })
        .buffer(true)
        .parse((r, cb) => {
          const chunks: Buffer[] = [];
          r.on('data', (d: Buffer) => chunks.push(d));
          r.on('end', () => cb(null, Buffer.concat(chunks)));
        });
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toContain('text/csv');
      expect(res.headers['content-disposition']).toContain('vendors.csv');
      const text = (res.body as Buffer).toString('utf8');
      expect(text.charCodeAt(0)).toBe(0xfeff);
      expect(text).toContain(`"'=HYPERLINK(""http://evil.test"")"`);
      expect(await countAudit(owner, 'export.csv')).toBe(before + 1);
      const row = await owner.$queryRaw<
        { after: { rowCount: number; entity: string; filters: { q: string } } }[]
      >`SELECT "after" FROM audit_logs WHERE action = 'export.csv' ORDER BY sequence DESC LIMIT 1`;
      expect(row[0].after).toMatchObject({ rowCount: 1, entity: 'vendors', filters: { q: 'HYPERLINK' } });
      for (const path of ['/departments', '/locations', '/categories', '/custom-fields', '/item-models']) {
        expect((await emp.c.post(`${path}/export`, {})).status).toBe(200);
      }
    });
  });
});
