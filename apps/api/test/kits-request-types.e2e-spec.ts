import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { AuditService } from '../src/audit/audit.service';
import { KitResolver } from '../src/employees/kit.resolver';
import { PrismaService } from '../src/prisma/prisma.service';
import { ownerClient } from './helpers';
import { Person, auditActions, createRbacApp, freshRbacWorld, person } from './rbac-helpers';

const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

describe('kits and request types (FR-CFG-020, FR-CFG-022)', () => {
  let app: INestApplication;
  let owner: PrismaClient;
  let prisma: PrismaService;
  let sa: Person;
  let emp: Person;
  let itm: Person;
  let monitor: string;
  let chair: string;
  let license: string;
  let dept: string;

  beforeAll(async () => {
    ({ app } = await createRbacApp());
    owner = ownerClient();
    const roles = await freshRbacWorld(app);
    prisma = app.get(PrismaService);
    sa = await person(app, owner, roles, ['SYSTEM_ADMIN'], 'Sam Sysadmin');
    itm = await person(app, owner, roles, ['IT_ASSET_MANAGER'], 'Ivy IT');
    emp = await person(app, owner, roles, ['EMPLOYEE'], 'Eli Employee');
    const assetCat = (await sa.c.post('/categories', { name: 'Kit Test Hardware', kind: 'ASSET', tagPrefix: 'KTH', usefulLifeMonths: 36 })).body.id;
    const licCat = (await sa.c.post('/categories', { name: 'Kit Test Subscriptions', kind: 'LICENSE' })).body.id;
    const model = async (name: string) => {
      const r = await itm.c.post('/item-models', { categoryId: assetCat, name, defaultUnitCost: '1000.00' });
      expect(r.status).toBe(201);
      return r.body.id as string;
    };
    monitor = await model('Kit Test Monitor');
    chair = await model('Kit Test Chair');
    const lic = await itm.c.post('/licenses', {
      name: 'Kit Test Claude Code',
      categoryId: licCat,
      licenseType: 'PER_SEAT',
      seatsBought: 5,
      costPerSeat: '10.00',
      currency: 'PKR',
      billingCycle: 'MONTHLY',
      startDate: day(-30),
      renewalDate: day(40),
      autoRenew: true,
      ownerId: itm.user.id,
    });
    expect(lic.status).toBe(201);
    license = lic.body.id;
    dept = (await sa.c.post('/departments', { name: 'Kit Test Dept' })).body.id;
  });
  afterAll(async () => {
    await app.get(AuditService).flushDenied();
    await prisma.$disconnect();
    await owner.$disconnect();
    await app.close();
  });

  describe('kits', () => {
    const items = () => [
      { itemModelId: monitor, quantity: 2, deskBound: true },
      { softwareLicenseId: license, quantity: 1 },
    ];

    it('creates a kit with items, audits it, and everyone can read it', async () => {
      const r = await sa.c.post('/kits', { name: 'Designer kit', description: 'Two monitors and a seat', preApproved: true, departmentId: dept, items: items() });
      expect(r.status).toBe(201);
      expect(r.body).toMatchObject({ name: 'Designer kit', departmentName: 'Kit Test Dept', preApproved: true, archivedAt: null });
      expect(r.body.employmentTypes).toEqual(['EMPLOYEE', 'INTERN', 'CONTRACTOR', 'CONSULTANT']);
      expect(r.body.items).toHaveLength(2);
      expect(r.body.items.find((i: { itemModelId: string | null }) => i.itemModelId === monitor)).toMatchObject({ quantity: 2, deskBound: true, name: 'Kit Test Monitor' });
      expect(await auditActions(owner, r.body.id)).toEqual(['kit.create']);
      expect((await emp.c.get(`/kits/${r.body.id}`)).status).toBe(200);
      const list = await emp.c.get(`/kits?filter[departmentId]=${dept}`);
      expect(list.body.items.map((k: { name: string }) => k.name)).toContain('Designer kit');
    });

    it('is settings.manage only, and refuses a bad item list and a duplicate name', async () => {
      const body = { name: 'Rejected kit', preApproved: true, items: items() };
      expect((await emp.c.post('/kits', body)).status).toBe(403);
      expect((await itm.c.post('/kits', body)).status).toBe(403);
      const both = await sa.c.post('/kits', { ...body, items: [{ itemModelId: monitor, softwareLicenseId: license, quantity: 1 }] });
      expect(both.status).toBe(400);
      expect(both.body.details.fields[0].field).toBe('items[0]');
      const twice = await sa.c.post('/kits', {
        ...body,
        items: [
          { itemModelId: monitor, quantity: 1 },
          { itemModelId: monitor, quantity: 2 },
        ],
      });
      expect(twice.status).toBe(400);
      expect((await sa.c.post('/kits', { ...body, items: [{ itemModelId: monitor, quantity: 0 }] })).status).toBe(400);
      expect((await sa.c.post('/kits', { ...body, items: [{ itemModelId: '00000000-0000-4000-8000-000000000000', quantity: 1 }] })).status).toBe(400);
      expect((await sa.c.post('/kits', { name: 'designer KIT', preApproved: true, items: [] })).status).toBe(409);
    });

    it('replaces fields and items on PUT and records before and after', async () => {
      const k = (await sa.c.post('/kits', { name: 'Editable kit', preApproved: true, items: items() })).body;
      const r = await sa.c.put(`/kits/${k.id}`, { name: 'Editable kit v2', preApproved: false, employmentTypes: ['EMPLOYEE'], items: [{ itemModelId: chair, quantity: 1, deskBound: true }] });
      expect(r.status).toBe(200);
      expect(r.body).toMatchObject({ name: 'Editable kit v2', preApproved: false, employmentTypes: ['EMPLOYEE'] });
      expect(r.body.items).toHaveLength(1);
      expect(r.body.items[0].itemModelId).toBe(chair);
      expect(await auditActions(owner, k.id)).toEqual(['kit.create', 'kit.update']);
      expect((await emp.c.put(`/kits/${k.id}`, { name: 'Hacked', preApproved: true, items: [] })).status).toBe(403);
      expect((await sa.c.put('/kits/00000000-0000-4000-8000-000000000000', { name: 'Ghost kit', preApproved: true, items: [] })).status).toBe(404);
    });

    it('inherits through a base kit, blocks loops, and refuses to archive a kit that is in use', async () => {
      const base = (await sa.c.post('/kits', { name: 'Base kit', preApproved: true, items: [{ itemModelId: chair, quantity: 1 }] })).body;
      const child = (await sa.c.post('/kits', { name: 'Child kit', preApproved: true, baseKitId: base.id, items: [{ softwareLicenseId: license, quantity: 1 }] })).body;
      expect(child.baseKitName).toBe('Base kit');
      const loop = await sa.c.put(`/kits/${base.id}`, { name: 'Base kit', preApproved: true, baseKitId: child.id, items: [{ itemModelId: chair, quantity: 1 }] });
      expect(loop.status).toBe(400);
      expect(loop.body.details.fields[0].field).toBe('baseKitId');
      const used = await sa.c.post(`/kits/${base.id}/archive`);
      expect(used.status).toBe(409);
      expect(used.body.code).toBe('IN_USE');
      expect(used.body.details.baseOfKits).toEqual(['Child kit']);

      await sa.c.patch(`/departments/${dept}`, { defaultKitId: child.id });
      const dflt = await sa.c.post(`/kits/${child.id}/archive`);
      expect(dflt.status).toBe(409);
      expect(dflt.body.details.defaultKitOfDepartments).toEqual(['Kit Test Dept']);
      await sa.c.patch(`/departments/${dept}`, { defaultKitId: null });

      expect((await emp.c.post(`/kits/${child.id}/archive`)).status).toBe(403);
      const ok = await sa.c.post(`/kits/${child.id}/archive`);
      expect(ok.status).toBe(200);
      expect(ok.body.archivedAt).not.toBeNull();
      expect(await auditActions(owner, child.id)).toEqual(['kit.create', 'kit.archive']);
      expect((await sa.c.put(`/kits/${child.id}`, { name: 'Child kit', preApproved: true, items: [] })).status).toBe(409);
      expect((await sa.c.get('/kits')).body.items.some((x: { id: string }) => x.id === child.id)).toBe(false);
      expect((await sa.c.get('/kits?filter[archived]=true')).body.items.some((x: { id: string }) => x.id === child.id)).toBe(true);
      // The name is free again once archived.
      expect((await sa.c.post('/kits', { name: 'Child kit', preApproved: true, items: [] })).status).toBe(201);
    });
  });

  describe('kit selection (FR-CFG-021)', () => {
    it('prefers department and role, then department, then role, then the department default, then kit.default', async () => {
      const resolver = app.get(KitResolver, { strict: false });
      const roleId = (await prisma.client.userRole.findFirstOrThrow({ where: { userId: emp.user.id }, select: { roleId: true } })).roleId;
      const mk = async (name: string, link: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) =>
        (await sa.c.post('/kits', { name, preApproved: true, items: [{ itemModelId: chair, quantity: 1 }], ...link, ...extra })).body.id as string;
      const dept = (await sa.c.post('/departments', { name: 'Kit Selection Dept' })).body.id as string;
      const who = { userId: emp.user.id, departmentId: dept, employmentType: 'EMPLOYEE' as const };

      expect(await resolver.pick(who)).toBeNull();

      const fallback = await mk('Selection fallback');
      expect((await sa.c.put('/settings/kit.default', { value: fallback, reason: 'Test default kit setting' })).status).toBe(200);
      expect(await resolver.pick(who)).toBe(fallback);

      const deptDefault = await mk('Selection department default');
      await sa.c.patch(`/departments/${dept}`, { defaultKitId: deptDefault });
      expect(await resolver.pick(who)).toBe(deptDefault);

      const roleKit = await mk('Selection role kit', { roleId });
      expect(await resolver.pick(who)).toBe(roleKit);

      const deptKit = await mk('Selection department kit', { departmentId: dept });
      expect(await resolver.pick(who)).toBe(deptKit);

      const both = await mk('Selection department and role kit', { departmentId: dept, roleId });
      expect(await resolver.pick(who)).toBe(both);

      // A kit that excludes the employment type is skipped, and an explicit kit always wins.
      expect(await resolver.pick({ ...who, employmentType: 'CONTRACTOR' })).toBe(both);
      await sa.c.put(`/kits/${both}`, {
        name: 'Selection department and role kit',
        preApproved: true,
        departmentId: dept,
        roleId,
        employmentTypes: ['INTERN'],
        items: [{ itemModelId: chair, quantity: 1 }],
      });
      expect(await resolver.pick(who)).toBe(deptKit);
      expect((await resolver.resolve({ ...who, kitId: roleKit })).kitId).toBe(roleKit);
      expect((await resolver.resolve(who)).kitId).toBe(deptKit);

      await prisma.client.department.update({ where: { id: dept }, data: { defaultKitId: null } });
    });
  });

  describe('request types', () => {
    const body = (over: Record<string, unknown> = {}) => ({
      code: 'DESK-MOVE',
      name: 'Desk move',
      kind: 'TRANSFER',
      requiresApproval: true,
      allowUrgent: false,
      formSchema: [
        { key: 'newFloor', label: 'New floor', type: 'select', options: ['1', '2', '3'], required: true },
        { key: 'notes', label: 'Notes', type: 'textarea' },
      ],
      ...over,
    });

    it('creates a type that the list returns to everyone, and audits it', async () => {
      const r = await sa.c.post('/request-types', body());
      expect(r.status).toBe(201);
      expect(r.body).toMatchObject({ code: 'DESK-MOVE', kind: 'TRANSFER', approvalSubject: 'REQUEST', active: true, requestCount: 0 });
      expect(r.body.formSchema).toEqual([
        { key: 'newFloor', label: 'New floor', type: 'select', options: ['1', '2', '3'], required: true },
        { key: 'notes', label: 'Notes', type: 'textarea', required: false },
      ]);
      expect(await auditActions(owner, r.body.id)).toEqual(['master.create']);
      const list = await emp.c.get('/request-types?pageSize=100');
      expect(list.body.items.find((t: { code: string }) => t.code === 'DESK-MOVE')).toMatchObject({ name: 'Desk move', allowUrgent: false });
    });

    it('allowUrgent is optional on create and defaults to true', async () => {
      const { allowUrgent: _omit, ...rest } = body({ code: 'URGENT-DEFAULT' });
      const r = await sa.c.post('/request-types', rest);
      expect(r.status).toBe(201);
      expect(r.body.allowUrgent).toBe(true);
    });

    it('is settings.manage only and validates code, form fields and the rule', async () => {
      expect((await emp.c.post('/request-types', body({ code: 'EMP-TRY' }))).status).toBe(403);
      expect((await itm.c.post('/request-types', body({ code: 'ITM-TRY' }))).status).toBe(403);
      const dup = await sa.c.post('/request-types', body({ code: 'desk-move' }));
      expect(dup.status).toBe(409);
      expect((await sa.c.post('/request-types', body({ code: 'X' }))).status).toBe(400);
      const twice = await sa.c.post(
        '/request-types',
        body({
          code: 'TWICE',
          formSchema: [
            { key: 'a', label: 'A', type: 'text' },
            { key: 'a', label: 'B', type: 'text' },
          ],
        }),
      );
      expect(twice.status).toBe(400);
      expect(twice.body.details.fields[0].field).toBe('formSchema[1]');
      expect((await sa.c.post('/request-types', body({ code: 'ONEOPT', formSchema: [{ key: 'a', label: 'A', type: 'select', options: ['only'] }] }))).status).toBe(400);
      expect((await sa.c.post('/request-types', body({ code: 'BADOPT', formSchema: [{ key: 'a', label: 'A', type: 'text', options: ['x'] }] }))).status).toBe(400);
      expect((await sa.c.post('/request-types', body({ code: 'NORULE', approvalRuleId: '00000000-0000-4000-8000-000000000000' }))).status).toBe(400);
    });

    it('edits, archives and restores; the kind is locked once a request uses the type', async () => {
      const t = (await sa.c.post('/request-types', body({ code: 'EDIT-ME', name: 'Edit me' }))).body;
      const upd = await sa.c.patch(`/request-types/${t.id}`, { name: 'Edited', allowUrgent: true, kind: 'LOAN', formSchema: [] });
      expect(upd.status).toBe(200);
      expect(upd.body).toMatchObject({ name: 'Edited', allowUrgent: true, kind: 'LOAN', formSchema: [] });
      expect((await emp.c.patch(`/request-types/${t.id}`, { name: 'Hacked' })).status).toBe(403);
      expect((await sa.c.patch('/request-types/00000000-0000-4000-8000-000000000000', { name: 'Ghost' })).status).toBe(404);

      const off = await sa.c.patch(`/request-types/${t.id}`, { active: false });
      expect(off.body.active).toBe(false);
      expect((await emp.c.get('/request-types?pageSize=100')).body.items.some((x: { id: string }) => x.id === t.id)).toBe(false);
      expect((await sa.c.get('/request-types?pageSize=100&filter[active]=false')).body.items.some((x: { id: string }) => x.id === t.id)).toBe(true);
      // The code is free while archived, and then blocks the restore.
      const again = await sa.c.post('/request-types', body({ code: 'EDIT-ME', name: 'Second' }));
      expect(again.status).toBe(201);
      expect((await sa.c.patch(`/request-types/${t.id}`, { active: true })).status).toBe(409);
      expect((await sa.c.patch(`/request-types/${again.body.id}`, { active: false })).status).toBe(200);
      expect((await sa.c.patch(`/request-types/${t.id}`, { active: true })).body.active).toBe(true);
      expect(await auditActions(owner, t.id)).toEqual(['master.create', 'master.update', 'master.archive', 'master.update']);

      await owner.$executeRaw`INSERT INTO requests (request_type_id, kind, status, requester_id, created_by_id, reason)
        SELECT ${t.id}::uuid, 'LOAN', 'DRAFT', ${emp.user.id}::uuid, ${emp.user.id}::uuid, 'Locking the kind of this type'`;
      const locked = await sa.c.patch(`/request-types/${t.id}`, { kind: 'TRANSFER' });
      expect(locked.status).toBe(409);
      expect(locked.body.code).toBe('IN_USE');
    });
  });
});
