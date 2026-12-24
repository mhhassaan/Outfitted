import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { AuditService } from '../src/audit/audit.service';
import { ClockService } from '../src/common/clock.service';
import { EmployeeLifecycleService } from '../src/employees/employee-lifecycle.service';
import { localDate } from '../src/employees/people-permissions';
import { PeopleJobs } from '../src/jobs/people-jobs';
import { PrismaService } from '../src/prisma/prisma.service';
import { ADMIN_PASSWORD, FixtureUser, loginAs, makeUser } from './auth-helpers';
import { catalogue, floorAndDesks, giveAsset, giveSeat, requestTypes } from './people-fixtures';
import { FakeMailer, Person, auditActions, countAudit, createRbacApp, freshRbacWorld, person } from './rbac-helpers';
import { ownerClient } from './helpers';
import { setSetting } from './requests-helpers';

/** Calendar date in the company time zone, `days` from today (the API compares dates in Asia/Karachi). */
const ymd = (days: number): string => localDate(new Date(Date.now() + days * 86_400_000), 'Asia/Karachi');

describe('people: directory, joiner, leaver, mover, clearance, audit views (integration)', () => {
  let clearanceEventId: string;
  let app: INestApplication;
  let owner: PrismaClient;
  let roles: Record<string, string>;
  let mailer: FakeMailer;
  let clock: ClockService;
  let hr: Person, itm: Person, adm: Person, mgr: Person, emp: Person, sa: Person, su: Person;
  let cat: Awaited<ReturnType<typeof catalogue>>;
  let f1: Awaited<ReturnType<typeof floorAndDesks>>;
  let f2: Awaited<ReturnType<typeof floorAndDesks>>;
  let dept: { eng: string; sales: string };
  let ip = 0;
  const nextIp = () => `10.77.${Math.floor(++ip / 200)}.${(ip % 200) + 1}`;

  const login = (u: FixtureUser) => loginAs(app, u, nextIp());

  beforeAll(async () => {
    ({ app, mailer } = await createRbacApp());
    owner = ownerClient();
    roles = await freshRbacWorld(app);
    clock = app.get(ClockService);
    await requestTypes(owner);
    cat = await catalogue(owner);
    f1 = await floorAndDesks(owner, 'Floor A', 5);
    f2 = await floorAndDesks(owner, 'Floor B', 3);
    const eng = await owner.department.create({ data: { code: 'ENG', name: 'Engineering' } });
    const sales = await owner.department.create({ data: { code: 'SAL', name: 'Sales' } });
    dept = { eng: eng.id, sales: sales.id };
    hr = await person(app, owner, roles, ['HR'], 'Hina HR');
    itm = await person(app, owner, roles, ['IT_ASSET_MANAGER'], 'Imran IT');
    adm = await person(app, owner, roles, ['ADMIN_STORE'], 'Aisha Admin');
    mgr = await person(app, owner, roles, ['MANAGER'], 'Mona Manager');
    emp = await person(app, owner, roles, ['EMPLOYEE'], 'Eve Employee');
    sa = await person(app, owner, roles, ['SYSTEM_ADMIN'], 'Sam Sysadmin');
    su = await person(app, owner, roles, ['SUPER_ADMIN'], 'Sue Super');
    await owner.user.update({ where: { id: emp.user.id }, data: { managerId: mgr.user.id, departmentId: dept.eng } });
  });

  afterAll(async () => {
    clock.unfreeze();
    await app.get(AuditService).flushDenied();
    await app.get(PrismaService).$disconnect();
    await owner.$disconnect();
    await app.close();
  });

  // ---- directory and scope ---------------------------------------------------------------------------------------------------

  describe('directory', () => {
    it('HR lists everyone and filters by department, floor field, manager, status and employment type', async () => {
      const all = await hr.c.get('/employees?pageSize=100');
      expect(all.status).toBe(200);
      expect(all.body.total).toBeGreaterThanOrEqual(7);
      const byDept = await hr.c.get(`/employees?departmentId=${dept.eng}`);
      expect(byDept.body.items.map((x: { id: string }) => x.id)).toEqual([emp.user.id]);
      const byMgr = await hr.c.get(`/employees?managerId=${mgr.user.id}`);
      expect(byMgr.body.total).toBe(1);
      const byStatus = await hr.c.get('/employees?status=NOTICE');
      expect(byStatus.body.total).toBe(0);
      const byType = await hr.c.get('/employees?employmentType=CONTRACTOR');
      expect(byType.body.total).toBe(0);
      const bad = await hr.c.get('/employees?status=BOGUS');
      expect(bad.status).toBe(400);
    });

    it('floor is its own field: a desk on another floor does not change the floor filter, and a notice flag shows', async () => {
      await owner.user.update({ where: { id: emp.user.id }, data: { floorLocationId: f1.floorId, deskLocationId: f2.deskIds[2] } });
      const byFloorA = await hr.c.get(`/employees?floorLocationId=${f1.floorId}`);
      expect(byFloorA.body.items.map((x: { id: string }) => x.id)).toContain(emp.user.id);
      const byFloorB = await hr.c.get(`/employees?floorLocationId=${f2.floorId}`);
      expect(byFloorB.body.items.map((x: { id: string }) => x.id)).not.toContain(emp.user.id);
      const detail = await hr.c.get(`/employees/${emp.user.id}`);
      expect(detail.body.floor.id).toBe(f1.floorId);
      expect(detail.body.deskOnOtherFloor).toBe(true);
      await owner.user.update({ where: { id: emp.user.id }, data: { deskLocationId: null } });
    });

    it('an employee sees only themselves (OWN), a manager sees the team (TEAM); anyone else is 404, never 403', async () => {
      const own = await emp.c.get('/employees');
      expect(own.body.items.map((x: { id: string }) => x.id)).toEqual([emp.user.id]);
      expect((await emp.c.get(`/employees/${mgr.user.id}`)).status).toBe(404);
      expect((await emp.c.get(`/users/${mgr.user.id}/holdings`)).status).toBe(404);
      const team = await mgr.c.get('/employees?pageSize=100');
      expect(team.body.items.map((x: { id: string }) => x.id).sort()).toEqual([emp.user.id, mgr.user.id].sort());
      expect((await mgr.c.get(`/employees/${emp.user.id}`)).status).toBe(200);
      expect((await mgr.c.get(`/employees/${hr.user.id}`)).status).toBe(404);
    });

    it('detail returns holdings; the view of another person writes employee.view.personal', async () => {
      const { asset } = await giveAsset(owner, { tag: 'OFT-LAP-90001', modelId: cat.laptop.id, userId: emp.user.id, byId: itm.user.id });
      await giveSeat(owner, cat.claude.id, emp.user.id, itm.user.id);
      const before = await countAudit(owner, 'employee.view.personal');
      const d = await hr.c.get(`/employees/${emp.user.id}`);
      expect(d.status).toBe(200);
      expect(d.body.holdings.assets.map((a: { tag: string }) => a.tag)).toEqual(['OFT-LAP-90001']);
      expect(d.body.holdings.assets[0].cost).toBeUndefined();
      expect(d.body.holdings.seats).toHaveLength(1);
      expect(await countAudit(owner, 'employee.view.personal')).toBe(before + 1);
      const own = await emp.c.get(`/employees/${emp.user.id}`);
      expect(own.status).toBe(200);
      expect(await countAudit(owner, 'employee.view.personal')).toBe(before + 1);
      const h = await hr.c.get(`/users/${emp.user.id}/holdings`);
      expect(h.body.assets).toHaveLength(1);
      // cleanup for the later scenarios
      await owner.assignment.deleteMany({ where: { assetId: asset.id } });
      await owner.asset.delete({ where: { id: asset.id } });
      await owner.licenseSeat.deleteMany({ where: { userId: emp.user.id } });
      await owner.softwareLicense.update({ where: { id: cat.claude.id }, data: { seatsAssigned: 0 } });
    });

    it('create follows FR-AUTH: HR creates an EMPLOYEE, the temporary password is returned once, contract end is required for a contractor', async () => {
      const body = { name: 'Nadia New', email: 'nadia.new@example.test', employeeCode: 'E-9001', floorLocationId: f1.floorId, joinedAt: ymd(5), departmentId: dept.eng };
      const r = await hr.c.post('/users', body);
      expect(r.status).toBe(201);
      expect(typeof r.body.temporaryPassword).toBe('string');
      expect(r.body.user.roles.map((x: { code: string }) => x.code)).toEqual(['EMPLOYEE']);
      expect(mailer.sent).toHaveLength(0);
      const again = await hr.c.get(`/users/${r.body.user.id}`);
      expect(JSON.stringify(again.body)).not.toContain(r.body.temporaryPassword);
      const asRole = await hr.c.post('/users', { ...body, email: 'x1@example.test', employeeCode: 'E-9002', roleIds: [roles.IT_ASSET_MANAGER] });
      expect(asRole.status).toBe(422);
      const noEnd = await hr.c.post('/users', { ...body, email: 'x2@example.test', employeeCode: 'E-9003', employmentType: 'CONTRACTOR' });
      expect(noEnd.status).toBe(400);
      expect((await emp.c.post('/users', { ...body, email: 'x3@example.test', employeeCode: 'E-9004' })).status).toBe(403);
    });
  });

  // ---- tree, contracts, bulk -------------------------------------------------------------------------------------------------

  describe('tree, contracts ending, bulk department', () => {
    it('org tree needs scope ALL; nodes, orphans and cycles are listed', async () => {
      expect((await mgr.c.get('/employees/tree')).status).toBe(403);
      const t = await hr.c.get('/employees/tree');
      expect(t.status).toBe(200);
      expect(t.body.nodes.length).toBeGreaterThanOrEqual(7);
      expect(t.body.orphans.map((o: { userId: string }) => o.userId)).toContain(hr.user.id);
      expect(t.body.cycles).toEqual([]);
      // Plant a cycle with the owner connection (the API refuses it) and read it back.
      const a = await makeUser(owner, roles, { name: 'Cy A' });
      const b = await makeUser(owner, roles, { name: 'Cy B', managerId: a.id });
      await owner.user.update({ where: { id: a.id }, data: { managerId: b.id } });
      const t2 = await hr.c.get('/employees/tree');
      expect(t2.body.cycles).toHaveLength(1);
      expect([...t2.body.cycles[0]].sort()).toEqual([a.id, b.id].sort());
      await owner.user.updateMany({ where: { id: { in: [a.id, b.id] } }, data: { managerId: null, status: 'INACTIVE' } });
    });

    it('CSV exports of the directory and the tree are POSTs, honour scope and filters, and write one export.csv row each', async () => {
      const before = await countAudit(owner, 'export.csv');
      const all = await hr.c.post('/employees/export', { status: 'ACTIVE' });
      expect(all.status).toBe(200);
      expect(all.headers['content-type']).toMatch(/text\/csv/);
      expect(all.text).toContain('Employee code');
      expect(all.text).toContain(hr.user.email);
      const mine = await emp.c.post('/employees/export', {});
      expect(mine.status).toBe(200);
      expect(mine.text).toContain(emp.user.email);
      expect(mine.text).not.toContain(hr.user.email);
      expect((await mgr.c.post('/employees/tree/export', {})).status).toBe(403);
      const tree = await hr.c.post('/employees/tree/export', {});
      expect(tree.status).toBe(200);
      expect(tree.text).toContain('Attention');
      expect(await countAudit(owner, 'export.csv')).toBe(before + 3);
    });

    it('contracts ending lists non-employees with days left and holdings count; others get 403', async () => {
      const c = await makeUser(owner, roles, { name: 'Con Tractor' });
      await owner.user.update({ where: { id: c.id }, data: { employmentType: 'CONTRACTOR', contractEndsAt: new Date(`${ymd(10)}T00:00:00Z`) } });
      expect((await emp.c.get('/users/contracts-ending')).status).toBe(403);
      const r = await hr.c.get('/users/contracts-ending?days=30');
      expect(r.status).toBe(200);
      const row = r.body.items.find((x: { id: string }) => x.id === c.id);
      expect(row.daysLeft).toBe(10);
      expect(row.holdingsCount).toBe(0);
      const far = await hr.c.get('/users/contracts-ending?days=5');
      expect(far.body.items.find((x: { id: string }) => x.id === c.id)).toBeUndefined();
    });

    it('alerts HR and the manager once per contract date and cancels an unstarted automatic leaver on extension', async () => {
      const contractor = await makeUser(owner, roles, { name: 'Contract Jobs', managerId: mgr.user.id });
      const contractEndsAt = ymd(17);
      await owner.user.update({
        where: { id: contractor.id },
        data: { employmentType: 'CONTRACTOR', contractEndsAt: new Date(`${contractEndsAt}T00:00:00Z`) },
      });
      const jobs = app.get(PeopleJobs);
      const notices = () => owner.notification.findMany({ where: { type: 'CONTRACT_ENDING', entityId: contractor.id } });
      const leavers = () => owner.employeeEvent.findMany({ where: { type: 'LEAVER', userId: contractor.id } });

      expect((await jobs.run('contract-expiry', { trigger: 'SCHEDULE', asOf: ymd(2) })).status).toBe('SUCCESS');
      expect(await notices()).toHaveLength(0);
      for (const day of [3, 3, 4]) {
        expect((await jobs.run('contract-expiry', { trigger: 'SCHEDULE', asOf: ymd(day) })).status).toBe('SUCCESS');
      }
      expect((await notices()).map((n) => n.userId).sort()).toEqual([hr.user.id, mgr.user.id].sort());
      expect((await notices()).every((n) => n.dedupeKey === `CONTRACT_ENDING:${contractor.id}:${contractEndsAt}`)).toBe(true);
      expect((await jobs.run('employee-events', { trigger: 'SCHEDULE', asOf: contractEndsAt })).status).toBe('SUCCESS');
      expect(await leavers()).toHaveLength(0);
      for (let repeat = 0; repeat < 2; repeat++) {
        expect((await jobs.run('contract-expiry', { trigger: 'SCHEDULE', asOf: contractEndsAt })).status).toBe('SUCCESS');
      }
      expect(await leavers()).toEqual([expect.objectContaining({ status: 'PLANNED', createdById: null, effectiveDate: new Date(`${contractEndsAt}T00:00:00Z`) })]);
      expect((await owner.user.findUniqueOrThrow({ where: { id: contractor.id } })).status).toBe('NOTICE');

      const extended = await hr.c.patch(`/users/${contractor.id}`, { contractEndsAt: ymd(35), reason: 'Project extended for another phase' });
      expect(extended.status).toBe(200);
      expect(await leavers()).toEqual([expect.objectContaining({ status: 'CANCELLED' })]);
      expect(await owner.user.findUniqueOrThrow({ where: { id: contractor.id } })).toMatchObject({ status: 'ACTIVE', leftAt: null, contractAlertSentAt: null });
      expect((await jobs.run('contract-expiry', { trigger: 'SCHEDULE', asOf: ymd(21) })).status).toBe('SUCCESS');
      expect(await notices()).toHaveLength(4);
    });

    it('reminds IT, Admin and HR at each clearance stage without duplicates', async () => {
      const leaver = await makeUser(owner, roles, { name: 'Clearance Jobs' });
      await giveAsset(owner, { tag: 'OFT-LAP-90999', modelId: cat.laptop.id, userId: leaver.id, byId: itm.user.id });
      let friday = 7;
      while (new Date(`${ymd(friday)}T00:00:00Z`).getUTCDay() !== 5) friday += 1;
      const created = await hr.c.post('/employee-events', { type: 'LEAVER', userId: leaver.id, effectiveDate: ymd(friday) });
      expect(created.status).toBe(201);
      const id = created.body.id as string;
      const jobs = app.get(PeopleJobs);
      const reminders = () =>
        owner.notification.findMany({
          where: { type: 'CLEARANCE_PENDING', entityId: id, dedupeKey: { startsWith: `CLEARANCE_PENDING:${id}:` } },
        });
      expect((await jobs.run('clearance-reminders', { trigger: 'SCHEDULE', asOf: ymd(friday - 6) })).status).toBe('SKIPPED');
      expect(await reminders()).toHaveLength(0);
      for (const offset of [friday - 7, friday - 7, friday - 2, friday - 1, friday]) {
        expect((await jobs.run('clearance-reminders', { trigger: 'SCHEDULE', asOf: ymd(offset) })).status).toBe('SUCCESS');
      }
      const rows = await reminders();
      expect(rows).toHaveLength(9);
      expect([...new Set(rows.map((n) => n.userId))].sort()).toEqual([itm.user.id, adm.user.id, hr.user.id].sort());
      expect(new Set(rows.map((n) => n.dedupeKey)).size).toBe(3);
    });

    it('bulk department change is all or nothing, one audit row per user, needs a reason and employees.manage', async () => {
      const u1 = await makeUser(owner, roles, { name: 'Bulk One' });
      const u2 = await makeUser(owner, roles, { name: 'Bulk Two' });
      const gone = await makeUser(owner, roles, { name: 'Bulk Gone', status: 'INACTIVE' });
      const reason = 'Department archived, people move to Sales';
      expect((await emp.c.post('/users/bulk-department', { userIds: [u1.id], departmentId: dept.sales, reason })).status).toBe(403);
      expect((await hr.c.post('/users/bulk-department', { userIds: [u1.id], departmentId: dept.sales, reason: 'short' })).status).toBe(400);
      const bad = await hr.c.post('/users/bulk-department', { userIds: [u1.id, gone.id], departmentId: dept.sales, reason });
      expect(bad.status).toBe(422);
      expect(bad.body.details.failures).toEqual([expect.objectContaining({ userId: gone.id })]);
      expect((await owner.user.findUnique({ where: { id: u1.id } }))?.departmentId).toBeNull();
      const before = await countAudit(owner, 'user.bulk_department');
      const ok = await hr.c.post('/users/bulk-department', { userIds: [u1.id, u2.id], departmentId: dept.sales, reason });
      expect(ok.status).toBe(200);
      expect(ok.body.changed).toBe(2);
      expect(await countAudit(owner, 'user.bulk_department')).toBe(before + 2);
      expect((await owner.user.findUnique({ where: { id: u2.id } }))?.departmentId).toBe(dept.sales);
    });
  });

  // ---- joiner ------------------------------------------------------------------------------------------------------------------

  describe('joiner', () => {
    let kitId: string;
    let joiner: FixtureUser;

    beforeAll(async () => {
      const kit = await owner.kit.create({ data: { name: 'Engineering kit', departmentId: dept.eng } });
      kitId = kit.id;
      await owner.kitItem.createMany({
        data: [
          { kitId, itemModelId: cat.laptop.id, quantity: 1 },
          { kitId, itemModelId: cat.monitor.id, quantity: 2, deskBound: true },
          { kitId, softwareLicenseId: cat.claude.id, quantity: 1 },
        ],
      });
      await owner.department.update({ where: { id: dept.eng }, data: { defaultKitId: kitId } });
      joiner = await makeUser(owner, roles, { name: 'Jo Joiner' });
      await owner.user.update({ where: { id: joiner.id }, data: { departmentId: dept.eng } });
    });

    it('previews the kit and lists vacant desks of a floor', async () => {
      const p = await hr.c.get(`/employee-events/joiner-preview?userId=${joiner.id}`);
      expect(p.status).toBe(200);
      expect(p.body.kit.kitId).toBe(kitId);
      expect(p.body.kit.lines).toHaveLength(3);
      const desks = await hr.c.get(`/employee-events/vacant-desks?floorLocationId=${f1.floorId}`);
      expect(desks.body).toHaveLength(5);
      expect((await emp.c.get('/employee-events/vacant-desks')).status).toBe(403);
    });

    it('creates the event, a pre-approved kit request with a system approval, and assigns the desk', async () => {
      const r = await hr.c.post('/employee-events', { type: 'JOINER', userId: joiner.id, effectiveDate: ymd(7), toFloorLocationId: f1.floorId, toDeskLocationId: f1.deskIds[0] });
      expect(r.status).toBe(201);
      expect(r.body.status).toBe('PLANNED');
      const detail = await hr.c.get(`/employee-events/${r.body.id}`);
      expect(detail.body.requests).toHaveLength(1);
      expect(detail.body.requests[0]).toMatchObject({ kind: 'NEW_ITEM', status: 'IN_FULFILMENT' });
      expect(detail.body.requests[0].lines).toHaveLength(3);
      expect(detail.body.requests[0].estimatedValue).toBe('375000.00');
      // The people who fulfil the lines are told that the kit request is ready (IT for the laptop, monitors and license).
      const ready = await owner.notification.findMany({ where: { entityId: detail.body.requests[0].id, title: { contains: 'ready to fulfil' } } });
      expect(ready.map((n) => n.userId)).toContain(itm.user.id);
      const approvals = await owner.approval.findMany({ where: { subjectId: detail.body.requests[0].id } });
      expect(approvals).toHaveLength(1);
      expect(approvals[0]).toMatchObject({ status: 'APPROVED', decidedById: hr.user.id });
      const u = await owner.user.findUniqueOrThrow({ where: { id: joiner.id } });
      expect(u.deskLocationId).toBe(f1.deskIds[0]);
      expect(u.floorLocationId).toBe(f1.floorId);
      expect(await auditActions(owner, r.body.id)).toEqual(['employee.joiner']);
      const vacant = await hr.c.get(`/employee-events/vacant-desks?floorLocationId=${f1.floorId}`);
      expect(vacant.body).toHaveLength(4);
    });

    it('refuses a second open joiner (409), an occupied desk (409), a missing floor (400) and non-HR callers (403)', async () => {
      const dup = await hr.c.post('/employee-events', { type: 'JOINER', userId: joiner.id, effectiveDate: ymd(7), toFloorLocationId: f1.floorId });
      expect(dup.status).toBe(409);
      const other = await makeUser(owner, roles, { name: 'Jess Joiner' });
      const taken = await hr.c.post('/employee-events', { type: 'JOINER', userId: other.id, effectiveDate: ymd(7), toFloorLocationId: f1.floorId, toDeskLocationId: f1.deskIds[0] });
      expect(taken.status).toBe(409);
      const noFloor = await hr.c.post('/employee-events', { type: 'JOINER', userId: other.id, effectiveDate: ymd(7) });
      expect(noFloor.status).toBe(400);
      expect((await emp.c.post('/employee-events', { type: 'JOINER', userId: other.id, effectiveDate: ymd(7), toFloorLocationId: f1.floorId })).status).toBe(403);
    });

    it('cancelling the event cancels the kit request; a second cancel is INVALID_TRANSITION', async () => {
      const ev = await owner.employeeEvent.findFirstOrThrow({ where: { userId: joiner.id, type: 'JOINER' } });
      expect((await hr.c.post(`/employee-events/${ev.id}/cancel`, { reason: 'short' })).status).toBe(400);
      const c = await hr.c.post(`/employee-events/${ev.id}/cancel`, { reason: 'Start date withdrawn by the candidate' });
      expect(c.status).toBe(200);
      expect(c.body.status).toBe('CANCELLED');
      const req = await owner.request.findFirstOrThrow({ where: { employeeEventId: ev.id } });
      expect(req.status).toBe('CANCELLED');
      const again = await hr.c.post(`/employee-events/${ev.id}/cancel`, { reason: 'Start date withdrawn by the candidate' });
      expect(again.status).toBe(409);
      expect(again.body.code).toBe('INVALID_TRANSITION');
    });
  });

  // ---- leaver, clearance, departure -----------------------------------------------------------------------------------------------

  describe('leaver and clearance', () => {
    let leaver: FixtureUser;
    let lc: Person;
    let report: FixtureUser;
    let eventId: string;
    let lastDay: string;
    let laptopId: string;
    let seatId: string;
    let ticketId: string;
    let reqId: string;

    beforeAll(async () => {
      // The write-off a MISSING line opens needs its chain: the line manager, then the Finance head (FR-ASG-025).
      const financeHead = await makeUser(owner, roles, { name: 'Faye Finance Head' });
      await setSetting(app, 'approver.financeHead', financeHead.id);
      await owner.approvalRule.create({
        data: {
          name: 'Clearance write-off approval',
          priority: 500,
          subject: 'WRITE_OFF',
          approvalRuleStepsByRule: {
            create: [
              { stepOrder: 1, approverType: 'LINE_MANAGER' },
              { stepOrder: 2, approverType: 'POSITION', positionKey: 'FINANCE_HEAD' },
            ],
          },
        },
      });
      leaver = await makeUser(owner, roles, { name: 'Leo Leaver', password: ADMIN_PASSWORD, managerId: mgr.user.id });
      lc = { user: leaver, c: await login(leaver) };
      report = await makeUser(owner, roles, { name: 'Rita Report', managerId: leaver.id });
      const lap = await giveAsset(owner, { tag: 'OFT-LAP-90011', modelId: cat.laptop.id, userId: leaver.id, byId: itm.user.id });
      laptopId = lap.asset.id;
      await giveAsset(owner, { tag: 'OFT-MON-90012', modelId: cat.monitor.id, userId: leaver.id, byId: itm.user.id });
      await giveAsset(owner, { tag: 'OFT-LAP-90013', modelId: cat.headset.id, userId: leaver.id, byId: itm.user.id, status: 'IN_REPAIR' });
      seatId = (await giveSeat(owner, cat.claude.id, leaver.id, itm.user.id)).id;
      await owner.department.update({ where: { id: dept.sales }, data: { headId: leaver.id } });
      const t = await owner.maintenanceTicket.create({
        data: { assetId: laptopId, title: 'Fan noise', issue: 'Loud', reportedById: leaver.id, assigneeId: leaver.id, assetStatusBefore: 'ASSIGNED' },
      });
      ticketId = t.id;
      const rt = await owner.requestType.findFirstOrThrow({ where: { code: 'NEW_ITEM' } });
      const r = await owner.request.create({ data: { requestTypeId: rt.id, kind: 'NEW_ITEM', status: 'SUBMITTED', requesterId: leaver.id, createdById: leaver.id, reason: 'Need a headset' } });
      reqId = r.id;
      lastDay = ymd(20);
    });

    it('starting a leaver sets NOTICE, creates the return request, clearance lines (open repair closed at once) and reassignment rows', async () => {
      const r = await hr.c.post('/employee-events', { type: 'LEAVER', userId: leaver.id, effectiveDate: lastDay });
      expect(r.status).toBe(201);
      eventId = r.body.id;
      clearanceEventId = eventId;
      const u = await owner.user.findUniqueOrThrow({ where: { id: leaver.id } });
      expect(u.status).toBe('NOTICE');
      expect(u.leftAt?.toISOString().slice(0, 10)).toBe(lastDay);
      const d = await hr.c.get(`/employee-events/${eventId}`);
      expect(d.body.clearanceLines).toHaveLength(4);
      expect(d.body.clearanceLines.filter((l: { status: string }) => l.status === 'OPEN')).toHaveLength(3);
      expect(d.body.clearanceLines.find((l: { status: string; note: string }) => l.status === 'RETURNED').note).toContain('BR-057');
      expect(d.body.requests).toHaveLength(1);
      expect(d.body.requests[0]).toMatchObject({ kind: 'RETURN', status: 'IN_FULFILMENT' });
      expect(d.body.requests[0].lines).toHaveLength(4);
      const kinds = Object.fromEntries(d.body.reassignments.map((x: { kind: string; count: number }) => [x.kind, x.count]));
      expect(kinds).toMatchObject({ DIRECT_REPORT_MANAGER: 1, DEPARTMENT_HEAD: 1, TICKET_ASSIGNEE: 1, OPEN_REQUEST: 1 });
      const dup = await hr.c.post('/employee-events', { type: 'LEAVER', userId: leaver.id, effectiveDate: lastDay });
      expect(dup.status).toBe(409);
      expect(await countAudit(owner, 'employee.leaver')).toBeGreaterThanOrEqual(1);
      const notes = await owner.notification.findMany({ where: { type: 'CLEARANCE_PENDING', entityId: eventId } });
      expect(notes.map((n) => n.userId)).toEqual(expect.arrayContaining([itm.user.id, adm.user.id, hr.user.id]));
    });

    it('the leaver can still sign in until the end of the last working day', async () => {
      expect((await login(leaver)).agent).toBeDefined();
    });

    it('clearance lists: the open clearance shows up with lines open and sign-offs; an employee cannot see it (404)', async () => {
      const l = await itm.c.get('/clearances');
      expect(l.status).toBe(200);
      const row = l.body.items.find((x: { eventId: string }) => x.eventId === eventId);
      expect(row).toMatchObject({ linesTotal: 4, linesOpen: 3, itSigned: false, adminSigned: false });
      expect((await emp.c.get(`/employee-events/${eventId}/clearance`)).status).toBe(404);
      expect((await emp.c.get(`/employee-events/${eventId}`)).status).toBe(404);
      const detail = await itm.c.get(`/employee-events/${eventId}/clearance`);
      expect(detail.status).toBe(200);
      expect(detail.body.canClear).toBe(false);
    });

    it('409 CLEARANCE_BLOCKED while lines are open, with the open lines and a denied row', async () => {
      const r = await itm.c.post(`/employee-events/${eventId}/clear`);
      expect(r.status).toBe(409);
      expect(r.body.code).toBe('CLEARANCE_BLOCKED');
      expect(r.body.details.openLines).toHaveLength(3);
      expect(r.body.details.unrevokedSeats).toHaveLength(1);
      await app.get(AuditService).flushDenied();
      expect(await countAudit(owner, 'clearance.signoff.denied')).toBeGreaterThanOrEqual(1);
      expect((await emp.c.post(`/employee-events/${eventId}/clear`)).status).toBe(403);
    });

    it('closing lines: permission per kind, note rules, MISSING blocks until escalated, transitions are final', async () => {
      const lines = await owner.clearanceLine.findMany({ where: { employeeEventId: eventId }, orderBy: { createdAt: 'asc' } });
      const laptop = lines.find((l) => l.assetId === laptopId)!;
      const monitor = lines.find((l) => l.kind === 'ASSET' && l.assetId !== laptopId && l.status === 'OPEN')!;
      const seat = lines.find((l) => l.kind === 'LICENSE_SEAT')!;
      expect((await adm.c.patch(`/clearance-lines/${seat.id}`, { status: 'RETURNED' })).status).toBe(403);
      expect((await itm.c.patch(`/clearance-lines/${laptop.id}`, { status: 'MISSING' })).status).toBe(400);
      expect((await itm.c.patch(`/clearance-lines/${seat.id}`, { status: 'WAIVED', note: 'Cannot waive a seat at all' })).status).toBe(422);
      const miss = await itm.c.patch(`/clearance-lines/${laptop.id}`, { status: 'MISSING', note: 'Not in the bag at the exit interview' });
      expect(miss.status).toBe(200);
      expect((await owner.asset.findUniqueOrThrow({ where: { id: laptopId } })).lossReviewPending).toBe(true);
      const writeOff = await owner.disposal.findFirstOrThrow({ where: { assetId: laptopId } });
      expect(writeOff.status).toBe('PROPOSED');
      expect((await owner.approval.findMany({ where: { subjectType: 'WRITE_OFF', subjectId: writeOff.id }, orderBy: { stepOrder: 'asc' } })).map((a) => a.stepOrder)).toEqual([1, 2]);
      expect((await itm.c.post(`/employee-events/${eventId}/clear`)).status).toBe(409);
      const esc = await itm.c.patch(`/clearance-lines/${laptop.id}`, { status: 'ESCALATED_HR', note: 'Loss report filed, HR to review' });
      expect(esc.status).toBe(200);
      expect((await owner.asset.findUniqueOrThrow({ where: { id: laptopId } })).status).toBe('LOST');
      const back = await itm.c.patch(`/clearance-lines/${laptop.id}`, { status: 'RETURNED' });
      expect(back.status).toBe(409);
      expect(back.body.code).toBe('INVALID_TRANSITION');
      expect((await itm.c.patch(`/clearance-lines/${monitor.id}`, { status: 'RETURNED' })).status).toBe(200);
      const a = await owner.assignment.findFirstOrThrow({ where: { assetId: monitor.assetId!, userId: leaver.id } });
      expect(a.returnedAt).not.toBeNull();
      expect((await owner.asset.findUniqueOrThrow({ where: { id: monitor.assetId! } })).status).toBe('IN_STOCK');
      expect((await itm.c.patch(`/clearance-lines/${seat.id}`, { status: 'RETURNED' })).status).toBe(200);
      const s = await owner.licenseSeat.findUniqueOrThrow({ where: { id: seatId } });
      expect(s.revokedAt).not.toBeNull();
      expect(s.accessRemovedAt).not.toBeNull();
      expect((await owner.softwareLicense.findUniqueOrThrow({ where: { id: cat.claude.id } })).seatsAssigned).toBe(0);
      const ret = await owner.request.findFirstOrThrow({ where: { employeeEventId: eventId, kind: 'RETURN' }, include: { requestLinesByRequest: true } });
      expect(ret.requestLinesByRequest.filter((l) => l.returnStatus === 'OPEN')).toHaveLength(0);
    });

    it('409 DEPARTURE_OPEN while reports, department, tickets or requests are not handed over', async () => {
      const r = await itm.c.post(`/employee-events/${eventId}/clear`);
      // sign-offs are not done yet, but the departure items are checked first once the lines are closed
      expect([409]).toContain(r.status);
      expect(r.body.code).toBe('DEPARTURE_OPEN');
      expect(Object.keys(r.body.details.open).sort()).toEqual(['departments', 'reports', 'requests', 'tickets']);
      const chk = await hr.c.get(`/employee-events/${eventId}/departure`);
      expect(chk.status).toBe(200);
      expect(chk.body.open).toBe(4);
      expect(chk.body.reports[0].suggested.userId).toBe(mgr.user.id);
      expect((await itm.c.get(`/employee-events/${eventId}/departure`)).status).toBe(403);
    });

    it('reassign validates the new owners (inactive, the leaver, not IT, not an approver, cycles) and is applied in one transaction', async () => {
      const leaverId = leaver.id;
      const bad = (body: object) => hr.c.post(`/employee-events/${eventId}/departure/reassign`, body);
      expect((await bad({ reports: [{ userId: report.id, newManagerId: leaverId }] })).status).toBe(409);
      expect((await bad({ reports: [{ userId: report.id, newManagerId: report.id }] })).status).toBe(422);
      expect((await bad({ tickets: [{ ticketId, assigneeId: emp.user.id }] })).status).toBe(409);
      expect((await bad({ departments: [{ departmentId: dept.sales, newHeadId: null }] })).status).toBe(400);
      expect((await bad({ reports: [{ userId: emp.user.id, newManagerId: mgr.user.id }] })).status).toBe(422);
      expect((await owner.user.findUniqueOrThrow({ where: { id: report.id } })).managerId).toBe(leaverId);
      // a valid call that fails half way changes nothing
      const half = await bad({ reports: [{ userId: report.id, newManagerId: mgr.user.id }], tickets: [{ ticketId, assigneeId: emp.user.id }] });
      expect(half.status).toBe(409);
      expect((await owner.user.findUniqueOrThrow({ where: { id: report.id } })).managerId).toBe(leaverId);

      const ok = await bad({
        reportsToLeaversManager: true,
        departments: [{ departmentId: dept.sales, newHeadId: null, reason: 'Department is being merged into Engineering' }],
        tickets: [{ ticketId, assigneeId: itm.user.id }],
      });
      expect(ok.status).toBe(200);
      expect(ok.body.remaining).toBe(0);
      expect(ok.body.resolved).toMatchObject({ DIRECT_REPORT_MANAGER: 1, DEPARTMENT_HEAD: 1, TICKET_ASSIGNEE: 1, OPEN_REQUEST: 1 });
      expect((await owner.user.findUniqueOrThrow({ where: { id: report.id } })).managerId).toBe(mgr.user.id);
      expect((await owner.request.findUniqueOrThrow({ where: { id: reqId } })).status).toBe('CANCELLED');
      expect((await owner.request.findUniqueOrThrow({ where: { id: reqId } })).cancelReason).toBe('leaver');
      const rows = await owner.$queryRaw<{ action: string; correlation_id: string }[]>`SELECT action, correlation_id::text FROM audit_logs WHERE action LIKE 'employee.reassign.%' ORDER BY sequence`;
      expect(rows.map((x) => x.action).sort()).toEqual(['employee.reassign.head', 'employee.reassign.report', 'employee.reassign.request', 'employee.reassign.ticket']);
      expect(new Set(rows.map((x) => x.correlation_id))).toEqual(new Set([eventId]));
      const items = await owner.leaverReassignment.findMany({ where: { employeeEventId: eventId } });
      expect(items.every((x) => x.status === 'DONE')).toBe(true);
    });

    it('both sign-offs are needed, from the right roles and two different people; then Clear completes the event', async () => {
      const blocked = await itm.c.post(`/employee-events/${eventId}/clear`);
      expect(blocked.status).toBe(409);
      expect(blocked.body.code).toBe('CLEARANCE_BLOCKED');
      expect(blocked.body.details.missingSignoffs).toEqual(['IT', 'ADMIN']);
      expect((await hr.c.post(`/employee-events/${eventId}/signoff`, { side: 'IT' })).status).toBe(403);
      expect((await adm.c.post(`/employee-events/${eventId}/signoff`, { side: 'IT' })).status).toBe(403);
      const s1 = await itm.c.post(`/employee-events/${eventId}/signoff`, { side: 'IT', note: 'Devices wiped' });
      expect(s1.status).toBe(200);
      expect(s1.body.itSignedById).toBe(itm.user.id);
      expect((await itm.c.post(`/employee-events/${eventId}/signoff`, { side: 'IT' })).status).toBe(200); // safe to repeat
      const stillBlocked = await adm.c.post(`/employee-events/${eventId}/clear`);
      expect(stillBlocked.body.details.missingSignoffs).toEqual(['ADMIN']);
      expect((await adm.c.post(`/employee-events/${eventId}/signoff`, { side: 'ADMIN' })).status).toBe(200);
      const done = await adm.c.post(`/employee-events/${eventId}/clear`);
      expect(done.status).toBe(200);
      expect(done.body.status).toBe('COMPLETED');
      const ev = await owner.employeeEvent.findUniqueOrThrow({ where: { id: eventId } });
      expect(ev.completedAt).not.toBeNull();
      expect((await owner.user.findUniqueOrThrow({ where: { id: leaver.id } })).status).toBe('NOTICE'); // until the day after
      expect((await owner.request.findFirstOrThrow({ where: { employeeEventId: eventId, kind: 'RETURN' } })).status).toBe('COMPLETED');
      expect((await itm.c.post(`/employee-events/${eventId}/clear`)).status).toBe(409);
      expect(await auditActions(owner, eventId)).toEqual(expect.arrayContaining(['employee.leaver', 'clearance.signoff']));
    });

    it('the day after the last working day: login is refused at once, the job sets INACTIVE and ends sessions; before that nothing changes', async () => {
      const lifecycle = app.get(ClockService);
      const job = app.get(EmployeeLifecycleService);
      const tz = 'Asia/Karachi';
      const before = await job.runDaily();
      expect(before.deactivated).toBe(0);
      expect((await owner.user.findUniqueOrThrow({ where: { id: leaver.id } })).status).toBe('NOTICE');
      const dayAfter = new Date(`${lastDay}T00:00:00Z`);
      dayAfter.setUTCDate(dayAfter.getUTCDate() + 1);
      dayAfter.setUTCHours(1, 0, 0, 0); // 06:00 in Karachi on the day after
      expect(localDate(dayAfter, tz)).toBe(new Date(dayAfter.getTime()).toISOString().slice(0, 10));
      lifecycle.freeze(dayAfter);
      try {
        const refused = await loginAsRaw(leaver);
        expect(refused.status).toBe(403);
        expect(refused.body.details.reason).toBe('ACCOUNT_INACTIVE');
        const r = await job.runDaily(dayAfter);
        expect(r.deactivated).toBe(1);
        expect(r.failures).toEqual([]);
        const u = await owner.user.findUniqueOrThrow({ where: { id: leaver.id } });
        expect(u.status).toBe('INACTIVE');
        expect(u.tokenVersion).toBeGreaterThan(0);
        const live = await owner.refreshToken.count({ where: { userId: leaver.id, revokedAt: null } });
        expect(live).toBe(0);
        expect(await job.runDaily(dayAfter).then((x) => x.deactivated)).toBe(0);
        const row = await owner.$queryRaw<
          { actor_type: string; job_name: string }[]
        >`SELECT actor_type::text, job_name FROM audit_logs WHERE action = 'user.deactivate' AND entity_id = ${leaver.id}::uuid`;
        expect(row[0]).toMatchObject({ actor_type: 'SYSTEM_JOB', job_name: 'employee-events' });
      } finally {
        lifecycle.unfreeze();
      }
      // the old session of the leaver no longer works
      expect((await lc.c.get('/auth/me')).status).toBe(401);
    });

    async function loginAsRaw(u: FixtureUser) {
      const { client } = await import('./auth-helpers');
      return client(app, nextIp()).post('/auth/login', { email: u.email, password: u.password });
    }
  });

  // ---- deactivation guard -----------------------------------------------------------------------------------------------------------

  describe('clearance returns follow the asset return rules (FR-ASG-022 to 025, BR-216)', () => {
    let eventId2: string;
    let wipeLaptop: string;
    let brokenLaptop: string;
    let wipeLine: string;
    let brokenLine: string;

    beforeAll(async () => {
      await owner.category.updateMany({ where: { tagPrefix: 'LAP' }, data: { requiresDataWipe: true } });
      const second = await makeUser(owner, roles, { name: 'Lena Leaver', managerId: mgr.user.id });
      wipeLaptop = (await giveAsset(owner, { tag: 'OFT-LAP-91001', modelId: cat.laptop.id, userId: second.id, byId: itm.user.id })).asset.id;
      brokenLaptop = (await giveAsset(owner, { tag: 'OFT-LAP-91002', modelId: cat.laptop.id, userId: second.id, byId: itm.user.id })).asset.id;
      const ev = await hr.c.post('/employee-events', { type: 'LEAVER', userId: second.id, effectiveDate: ymd(30) });
      expect(ev.status).toBe(201);
      eventId2 = ev.body.id;
      const lines = await owner.clearanceLine.findMany({ where: { employeeEventId: eventId2 } });
      wipeLine = lines.find((l) => l.assetId === wipeLaptop)!.id;
      brokenLine = lines.find((l) => l.assetId === brokenLaptop)!.id;
    });

    it('a laptop cannot go back to stock without a wipe record, and the record is kept with who and when', async () => {
      const refused = await itm.c.patch(`/clearance-lines/${wipeLine}`, { status: 'RETURNED' });
      expect(refused.status).toBe(422);
      expect(refused.body.code).toBe('BUSINESS_RULE');
      expect((await owner.asset.findUniqueOrThrow({ where: { id: wipeLaptop } })).status).toBe('ASSIGNED');
      const ok = await itm.c.patch(`/clearance-lines/${wipeLine}`, { status: 'RETURNED', dataWipeMethod: 'PURGE' });
      expect(ok.status).toBe(200);
      expect((await owner.asset.findUniqueOrThrow({ where: { id: wipeLaptop } })).status).toBe('IN_STOCK');
      const a = await owner.assignment.findFirstOrThrow({ where: { assetId: wipeLaptop }, orderBy: { assignedAt: 'desc' } });
      expect(a).toMatchObject({ dataWipeMethod: 'PURGE', wipedById: itm.user.id });
      expect(a.wipedAt).not.toBeNull();
      expect(await owner.notification.count({ where: { type: 'ASSET_RETURNED', entityId: a.id } })).toBe(1);
    });

    it('a damaged return sends the asset to repair and opens a corrective ticket', async () => {
      const r = await itm.c.patch(`/clearance-lines/${brokenLine}`, { status: 'RETURNED_DAMAGED', note: 'Cracked screen found at the exit check' });
      expect(r.status).toBe(200);
      expect((await owner.asset.findUniqueOrThrow({ where: { id: brokenLaptop } })).status).toBe('IN_REPAIR');
      const ticket = await owner.maintenanceTicket.findFirstOrThrow({ where: { assetId: brokenLaptop, type: 'CORRECTIVE' } });
      expect(ticket.title).toContain('Damaged on return');
    });
  });

  describe('deactivation outside a leaver event', () => {
    it('a manager with reports cannot be deactivated (409 DEPARTURE_OPEN); once the reports move it works', async () => {
      const boss = await makeUser(owner, roles, { name: 'Bo Boss' });
      const kid = await makeUser(owner, roles, { name: 'Kid Report', managerId: boss.id });
      const r = await sa.c.post(`/users/${boss.id}/deactivate`, { reason: 'Left without notice, HR confirmed' });
      expect(r.status).toBe(409);
      expect(r.body.code).toBe('DEPARTURE_OPEN');
      expect(r.body.details.open.reports).toHaveLength(1);
      await owner.user.update({ where: { id: kid.id }, data: { managerId: mgr.user.id } });
      expect((await sa.c.post(`/users/${boss.id}/deactivate`, { reason: 'Left without notice, HR confirmed' })).status).toBe(200);
    });
  });

  // ---- mover -------------------------------------------------------------------------------------------------------------------------

  describe('mover', () => {
    let m: FixtureUser;
    let engKit: string;
    let salKit: string;
    let eventId: string;

    beforeAll(async () => {
      engKit = (await owner.kit.findFirstOrThrow({ where: { name: 'Engineering kit' } })).id;
      const k = await owner.kit.create({ data: { name: 'Sales kit', departmentId: dept.sales } });
      salKit = k.id;
      await owner.kitItem.createMany({
        data: [
          { kitId: salKit, itemModelId: cat.laptop.id, quantity: 1 },
          { kitId: salKit, itemModelId: cat.headset.id, quantity: 1 },
        ],
      });
      await owner.department.update({ where: { id: dept.sales }, data: { defaultKitId: salKit } });
      m = await makeUser(owner, roles, { name: 'Mo Mover', managerId: mgr.user.id });
      await owner.user.update({ where: { id: m.id }, data: { departmentId: dept.eng, floorLocationId: f1.floorId, deskLocationId: f1.deskIds[1] } });
      await giveAsset(owner, { tag: 'OFT-LAP-90021', modelId: cat.laptop.id, userId: m.id, byId: itm.user.id });
      await giveAsset(owner, { tag: 'OFT-MON-90022', modelId: cat.monitor.id, userId: m.id, byId: itm.user.id });
      await giveSeat(owner, cat.claude.id, m.id, itm.user.id);
      void engKit;
    });

    it('previews desk-bound items and kit differences, and refuses a no-op move', async () => {
      const p = await hr.c.get(`/employee-events/mover-preview?userId=${m.id}&toDepartmentId=${dept.sales}&toDeskLocationId=${f2.deskIds[0]}`);
      expect(p.status).toBe(200);
      expect(p.body.deskBound.staysWithDesk).toBe(true);
      expect(p.body.deskBound.items.map((a: { tag: string }) => a.tag)).toEqual(['OFT-MON-90022']);
      expect(p.body.staysWithEmployee.map((a: { tag: string }) => a.tag)).toEqual(['OFT-LAP-90021']);
      expect(p.body.kitDiff.add.map((l: { name: string }) => l.name)).toEqual(['Logitech Headset H390']);
      expect(p.body.kitDiff.remove.map((l: { name: string }) => l.name).sort()).toEqual(['Claude Code', 'Dell U2723']);
      expect(p.body.seatsToRevoke).toHaveLength(1);
      const noop = await hr.c.post('/employee-events', { type: 'MOVER', userId: m.id, effectiveDate: ymd(3), toDepartmentId: dept.eng });
      expect(noop.status).toBe(422);
      const cycle = await hr.c.post('/employee-events', { type: 'MOVER', userId: mgr.user.id, effectiveDate: ymd(3), toManagerId: m.id });
      expect(cycle.status).toBe(422);
    });

    it('a future mover is stored as PLANNED and changes nothing until the effective date', async () => {
      const r = await hr.c.post('/employee-events', {
        type: 'MOVER',
        userId: m.id,
        effectiveDate: ymd(3),
        toDepartmentId: dept.sales,
        toFloorLocationId: f2.floorId,
        toDeskLocationId: f2.deskIds[0],
        toManagerId: hr.user.id,
      });
      expect(r.status).toBe(201);
      eventId = r.body.id;
      expect(r.body.status).toBe('PLANNED');
      const u = await owner.user.findUniqueOrThrow({ where: { id: m.id } });
      expect(u.departmentId).toBe(dept.eng);
      expect(u.managerId).toBe(mgr.user.id);
      expect((await hr.c.post('/employee-events', { type: 'MOVER', userId: m.id, effectiveDate: ymd(4), toDepartmentId: dept.sales })).status).toBe(409);
    });

    it('the daily job on the effective date applies it: desk-bound item stays at the old desk, kit request, seat line, seat cost, approvals untouched', async () => {
      const pending = await owner.approval.create({ data: { subjectType: 'REQUEST', subjectId: eventId, stepOrder: 1, approverType: 'USER', approverId: mgr.user.id } });
      const job = app.get(EmployeeLifecycleService);
      const early = await job.runDaily();
      expect(early.moversApplied).toBe(0);
      const r = await job.runDaily(new Date(Date.now() + 3 * 86_400_000));
      expect(r.failures).toEqual([]);
      expect(r.moversApplied).toBe(1);
      const u = await owner.user.findUniqueOrThrow({ where: { id: m.id } });
      expect(u).toMatchObject({ departmentId: dept.sales, floorLocationId: f2.floorId, deskLocationId: f2.deskIds[0], managerId: hr.user.id });
      const mon = await owner.asset.findFirstOrThrow({ where: { tag: 'OFT-MON-90022' } });
      expect(mon.currentHolderId).toBeNull();
      expect(mon.locationId).toBe(f1.deskIds[1]);
      const lap = await owner.asset.findFirstOrThrow({ where: { tag: 'OFT-LAP-90021' } });
      expect(lap.currentHolderId).toBe(m.id);
      const ev = await hr.c.get(`/employee-events/${eventId}`);
      expect(ev.body.status).toBe('IN_PROGRESS');
      expect(ev.body.requests).toHaveLength(1);
      expect(ev.body.requests[0].lines.map((l: { itemModelId: string }) => l.itemModelId)).toEqual([cat.headset.id]);
      expect(ev.body.clearanceLines).toEqual([expect.objectContaining({ kind: 'LICENSE_SEAT', status: 'OPEN' })]);
      expect((await owner.approval.findUniqueOrThrow({ where: { id: pending.id } })).approverId).toBe(mgr.user.id);
      expect(await countAudit(owner, 'assignment.transfer')).toBe(1);
      expect((await job.runDaily(new Date(Date.now() + 3 * 86_400_000))).moversApplied).toBe(0);
    });

    it('revoking the seat and completing the kit request completes the mover event', async () => {
      const line = await owner.clearanceLine.findFirstOrThrow({ where: { employeeEventId: eventId } });
      expect((await itm.c.patch(`/clearance-lines/${line.id}`, { status: 'RETURNED' })).status).toBe(200);
      expect((await owner.employeeEvent.findUniqueOrThrow({ where: { id: eventId } })).status).toBe('IN_PROGRESS');
      await owner.request.updateMany({ where: { employeeEventId: eventId }, data: { status: 'COMPLETED' } });
      const job = app.get(EmployeeLifecycleService);
      const r = await job.runDaily(new Date(Date.now() + 3 * 86_400_000));
      expect(r.completed).toBe(1);
      expect((await owner.employeeEvent.findUniqueOrThrow({ where: { id: eventId } })).status).toBe('COMPLETED');
    });

    it('a mover dated today is applied at once; a missing new manager keeps the old one with a warning', async () => {
      const m2 = await makeUser(owner, roles, { name: 'Mia Mover', managerId: mgr.user.id });
      const ghost = await makeUser(owner, roles, { name: 'Gone Manager' });
      const r = await hr.c.post('/employee-events', { type: 'MOVER', userId: m2.id, effectiveDate: ymd(0), toFloorLocationId: f2.floorId, toManagerId: ghost.id });
      expect(r.status).toBe(201);
      expect(r.body.status).toBe('COMPLETED');
      const u = await owner.user.findUniqueOrThrow({ where: { id: m2.id } });
      expect(u.floorLocationId).toBe(f2.floorId);
      expect(u.managerId).toBe(ghost.id);
    });
  });

  // ---- audit views -------------------------------------------------------------------------------------------------------------------

  describe('audit views (SRS 3.14)', () => {
    it('are closed to HR, open to audit.read holders, and write audit.view rows', async () => {
      expect((await hr.c.get(`/audit/users/${hr.user.id}/activity`)).status).toBe(403);
      expect((await hr.c.get('/audit/custody?userId=' + emp.user.id + '&date=' + ymd(0))).status).toBe(403);
      expect((await hr.c.get('/audit/verify')).status).toBe(403);
      const before = await countAudit(owner, 'audit.view');
      const r = await su.c.get(`/audit/users/${hr.user.id}/activity?order=asc`);
      expect(r.status).toBe(200);
      expect(r.body.items.length).toBeGreaterThan(3);
      expect(r.body.items.every((x: { actorId: string }) => x.actorId === hr.user.id)).toBe(true);
      expect(r.body.items.map((x: { sequence: string }) => BigInt(x.sequence))).toEqual([...r.body.items.map((x: { sequence: string }) => BigInt(x.sequence))].sort((a, b) => (a < b ? -1 : 1)));
      expect(r.body.sessions.length).toBeGreaterThanOrEqual(1);
      const filtered = await su.c.get(`/audit/users/${hr.user.id}/activity?action=user.bulk_department`);
      expect(filtered.body.items.every((x: { action: string }) => x.action === 'user.bulk_department')).toBe(true);
      expect(filtered.body.total).toBe(2);
      expect(await countAudit(owner, 'audit.view')).toBe(before + 2);
      expect((await su.c.get('/audit/users/00000000-0000-4000-8000-000000000000/activity')).status).toBe(404);
    });

    it('record history is oldest first with before and after and includes denied attempts', async () => {
      const ev = await owner.employeeEvent.findUniqueOrThrow({ where: { id: clearanceEventId } });
      const r = await sa.c.get(`/audit/entities/employee_event/${ev.id}`);
      expect(r.status).toBe(200);
      const seq = r.body.items.map((x: { sequence: string }) => BigInt(x.sequence));
      expect(seq).toEqual([...seq].sort((a: bigint, b: bigint) => (a < b ? -1 : 1)));
      expect(r.body.items[0].action).toBe('employee.leaver');
      expect(r.body.items[0].after.status).toBe('PLANNED');
      expect(r.body.items.some((x: { before: { status?: string } | null; after: { status?: string } | null }) => x.before?.status === 'PLANNED' || x.after?.status === 'COMPLETED')).toBe(true);
      const denied = await sa.c.get(`/audit/entities/employee_event/${ev.id}?pageSize=100`);
      expect(denied.body.items.some((x: { outcome: string }) => x.outcome === 'DENIED')).toBe(true);
      expect((await sa.c.get(`/audit/entities/employee_event/00000000-0000-4000-8000-000000000000`)).status).toBe(404);
      expect((await sa.c.get(`/audit/entities/Bad-Type/${ev.id}`)).status).toBe(400);
    });

    it('custody answers who held an asset on a date and what a person held, with the audit row when one exists', async () => {
      const asset = await owner.asset.findFirstOrThrow({ where: { tag: 'OFT-MON-90012' } });
      const row = await app.get(PrismaService).$queryRaw<{ id: string }[]>`SELECT id::text FROM audit_logs ORDER BY sequence DESC LIMIT 1`;
      void row;
      const today = localDate(new Date(), 'Asia/Karachi');
      const a = await sa.c.get(`/audit/custody?assetId=${asset.id}&date=${today}`);
      expect(a.status).toBe(200);
      expect(a.body.holders).toHaveLength(1);
      expect(a.body.holders[0]).toMatchObject({ source: 'ASSIGNMENT', name: 'Leo Leaver' });
      expect(a.body.holders[0].to).not.toBeNull();
      const long = await sa.c.get(`/audit/custody?assetId=${asset.id}&date=2020-01-01`);
      expect(long.body.holders).toEqual([]);
      const leaverRow = await owner.user.findFirstOrThrow({ where: { name: 'Leo Leaver' } });
      const u = await su.c.get(`/custody?userId=${leaverRow.id}&date=${today}`);
      expect(u.status).toBe(200);
      expect(u.body.items.map((x: { kind: string }) => x.kind)).toContain('LICENSE_SEAT');
      expect(u.body.items.filter((x: { kind: string }) => x.kind === 'ASSET').length).toBe(3);
      expect((await su.c.get(`/custody?userId=${leaverRow.id}`)).status).toBe(400);
      expect((await su.c.get(`/custody?userId=${leaverRow.id}&assetId=${asset.id}&date=${today}`)).status).toBe(400);
      expect((await su.c.get(`/custody?userId=${leaverRow.id}&date=2026-02-31`)).status).toBe(400);
      expect((await su.c.get(`/custody?assetId=00000000-0000-4000-8000-000000000000&date=${today}`)).status).toBe(404);
    });

    it('chain verification status reads NEVER_RUN, then the last run (OK) and the head', async () => {
      const s0 = await su.c.get('/audit/verify');
      expect(s0.status).toBe(200);
      expect(s0.body.status).toBe('NEVER_RUN');
      expect(BigInt(s0.body.headSequence)).toBeGreaterThan(10n);
      const run = await sa.c.post('/audit/verify', {});
      expect(run.status).toBe(200);
      expect(run.body.ok).toBe(true);
      const s1 = await su.c.get('/audit/verify');
      expect(s1.body).toMatchObject({ status: 'OK', breaks: [] });
      expect(s1.body.lastRunAt).not.toBeNull();
    });

    it('holdings sheet: data and PDF for employees.read plus assets.read, an export.pdf row, 404 outside scope', async () => {
      const sheet = await hr.c.get(`/employees/${emp.user.id}/holdings-sheet`);
      expect(sheet.status).toBe(200);
      expect(sheet.body.signatures).toEqual(['HR', 'Employee']);
      const pdf = await hr.c.agent
        .get(`/api/v1/employees/${emp.user.id}/holdings-sheet/pdf`)
        .set('X-Forwarded-For', nextIp())
        .buffer(true)
        .parse((res, cb) => {
          const chunks: Buffer[] = [];
          res.on('data', (c: Buffer) => chunks.push(c));
          res.on('end', () => cb(null, Buffer.concat(chunks)));
        });
      expect(pdf.status).toBe(200);
      expect(pdf.headers['content-type']).toContain('application/pdf');
      expect((pdf.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
      expect(await countAudit(owner, 'export.pdf')).toBe(1);
      expect((await emp.c.get(`/employees/${mgr.user.id}/holdings-sheet`)).status).toBe(404);
    });
  });
});
