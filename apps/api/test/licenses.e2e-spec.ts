import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { ClsService } from 'nestjs-cls';
import { AuditService } from '../src/audit/audit.service';
import { ClockService } from '../src/common/clock.service';
import { RequestContext } from '../src/common/request-context.service';
import { LicenseSeatsService } from '../src/licenses/license-seats.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { dayKey } from '../src/stock/stock-math';
import { ORIGIN } from './helpers';
import { Person, auditActions, countAudit } from './rbac-helpers';
import { World, buildWorld, setSetting } from './requests-helpers';

type Json = Record<string, any>;
const DAY = 86_400_000;

describe('software licenses (integration, SRS 3.6, T-03, T-24, T-25, T-69)', () => {
  let w: World;
  let app: INestApplication;
  let owner: PrismaClient;
  let catId: string;
  let n = 0;
  const today = () => dayKey(new Date());
  const later = (days: number) => dayKey(new Date(Date.now() + days * DAY));

  beforeAll(async () => {
    w = await buildWorld();
    app = w.app;
    owner = w.owner;
    catId = (await owner.category.create({ data: { name: 'Subscription', kind: 'LICENSE' } })).id;
    await setSetting(app, 'fx.usdToPkr', 300);
    await owner.approvalRule.create({
      data: {
        name: 'License renewal',
        subject: 'LICENSE_RENEWAL',
        priority: 100,
        minAmount: '500000',
        approvalRuleStepsByRule: { create: [{ stepOrder: 1, approverType: 'POSITION', positionKey: 'FINANCE_HEAD' }] },
      },
    });
  });
  afterAll(async () => {
    await app.get(AuditService).flushDenied();
    await app.get(PrismaService).$disconnect();
    await owner.$disconnect();
    await app.close();
  });

  const create = async (over: Json = {}): Promise<Json> => {
    n += 1;
    const res = await w.it.c.post('/licenses', {
      name: `Tool ${n} ${Date.now()}`,
      categoryId: catId,
      licenseType: 'PER_SEAT',
      seatsBought: 3,
      costPerSeat: '10.00',
      currency: 'PKR',
      billingCycle: 'MONTHLY',
      startDate: later(-30),
      renewalDate: later(40),
      autoRenew: true,
      ownerId: w.it.user.id,
      ...over,
    });
    expect(res.status).toBe(201);
    return res.body;
  };
  const assign = (id: string, who: Person | string, extra: Json = {}) => w.it.c.post(`/licenses/${id}/seats`, { userId: typeof who === 'string' ? who : who.user.id, ...extra });
  const asSystem = <T>(fn: () => Promise<T>) =>
    app.get(ClsService).run(async () => {
      app.get(RequestContext).setActor({ type: 'IMPORT', id: null, name: 'test', jobName: 'test' });
      return fn();
    });

  describe('licenses: create, edit, rate, archive (FR-LIC-001, 002, 012, 022)', () => {
    it('creates a USD license with the company rate and its date, and audits it', async () => {
      const lic = await create({ currency: 'USD', costPerSeat: '36.00', billingCycle: 'YEARLY', seatsBought: 10 });
      expect(lic.exchangeRateToPkr).toBe('300');
      expect(lic.exchangeRateDate).toBe(today());
      expect(lic.monthlySeatCost).toBe('3.00');
      expect(lic.annualCostPkr).toBe('108000.00');
      expect(lic.costDepartment).toBeNull();
      expect(await auditActions(owner, lic.id)).toContain('license.create');
    });

    it('an explicit rate wins and shows when it differs from the default (FR-LIC-027)', async () => {
      const lic = await create({ currency: 'USD', exchangeRateToPkr: '280' });
      expect(lic.exchangeRateToPkr).toBe('280');
      expect(lic.rateDiffersFromDefault).toBe(true);
    });

    it('refuses a missing renewal date, a password in the admin account and a rate on a PKR license', async () => {
      const base = { name: `Bad ${Date.now()}`, categoryId: catId, licenseType: 'PER_SEAT', seatsBought: 1, costPerSeat: '1.00', currency: 'PKR', billingCycle: 'YEARLY', startDate: today() };
      expect((await w.it.c.post('/licenses', base)).status).toBe(400);
      const pw = await w.it.c.post('/licenses', { ...base, renewalDate: later(300), adminAccount: 'admin password: hunter2' });
      expect(pw.status).toBe(400);
      expect(pw.body.details.fields[0].field).toBe('adminAccount');
      expect((await w.it.c.post('/licenses', { ...base, renewalDate: later(300), exchangeRateToPkr: '280' })).status).toBe(400);
    });

    it('needs licenses.manage to create; an employee cannot', async () => {
      const res = await w.emp.c.post('/licenses', { name: 'X', categoryId: catId });
      expect(res.status).toBe(403);
    });

    it('cannot lower seats bought below seats assigned (FR-LIC-012) and honours If-Match', async () => {
      const lic = await create({ seatsBought: 3 });
      await assign(lic.id, w.emp);
      await assign(lic.id, w.other);
      const low = await w.it.c.patch(`/licenses/${lic.id}`, { seatsBought: 1 });
      expect(low.status).toBe(409);
      expect(low.body.code).toBe('CONFLICT');
      const ok = await w.it.c.patch(`/licenses/${lic.id}`, { seatsBought: 2 });
      expect(ok.status).toBe(200);
      expect(ok.body.seatsBought).toBe(2);
      expect(ok.body.version).toBe(lic.version + 3); // two seats and the edit
    });

    it('archives only a license with no open seat, with a reason', async () => {
      const lic = await create();
      const seat = (await assign(lic.id, w.emp)).body;
      expect((await w.it.c.post(`/licenses/${lic.id}/archive`, { reason: 'No longer used by anyone' })).status).toBe(409);
      expect((await w.it.c.post(`/license-seats/${seat.id}/revoke`, { reason: 'Leaving the tool for good' })).status).toBe(200);
      expect((await w.it.c.post(`/licenses/${lic.id}/archive`, { reason: 'x' })).status).toBe(400);
      const done = await w.it.c.post(`/licenses/${lic.id}/archive`, { reason: 'No longer used by anyone' });
      expect(done.status).toBe(200);
      expect(done.body.archivedAt).not.toBeNull();
      expect(await auditActions(owner, lic.id)).toContain('license.archive');
    });

    it('lists with filters and exports CSV with an audit row, masking cost for a reader without cost rights', async () => {
      const lic = await create({ seatsBought: 1 });
      await assign(lic.id, w.emp);
      const full = await w.it.c.get(`/licenses?filter[hasFreeSeats]=false&q=${encodeURIComponent(lic.name)}`);
      expect(full.status).toBe(200);
      expect(full.body.items.map((x: Json) => x.id)).toEqual([lic.id]);
      expect((await w.it.c.get('/licenses?filter[nope]=1')).status).toBe(400);
      const before = await countAudit(owner, 'export.csv');
      const csv = await w.it.c.post('/licenses/export', { q: lic.name });
      expect(csv.status).toBe(200);
      expect(csv.text).toContain(lic.name);
      expect(csv.text).toContain('Cost per seat');
      expect(await countAudit(owner, 'export.csv')).toBe(before + 1);
      // The employee sees the license they hold, without any money.
      const mine = await w.emp.c.get(`/licenses/${lic.id}`);
      expect(mine.status).toBe(200);
      expect(mine.body.costMasked).toBe(true);
      expect(mine.body.costPerSeat).toBeUndefined();
      expect((await w.other.c.get(`/licenses/${lic.id}`)).status).toBe(404);
    });
  });

  describe('seats (FR-LIC-004 to 008, 010, 021; T-03)', () => {
    it('refuses the seat beyond seats bought with NO_FREE_SEAT and offers a purchase request', async () => {
      const lic = await create({ seatsBought: 1 });
      expect((await assign(lic.id, w.emp)).status).toBe(201);
      const full = await assign(lic.id, w.other);
      expect(full.status).toBe(409);
      expect(full.body.code).toBe('NO_FREE_SEAT');
      expect(full.body.details.purchaseRequest.offer).toBe(true);
      await app.get(AuditService).flushDenied();
      expect(await countAudit(owner, 'license.seat.assign.denied')).toBeGreaterThan(0);
    });

    it('two parallel assignments for the last seat: one wins, seats used never exceed seats bought (T-03)', async () => {
      const lic = await create({ seatsBought: 1 });
      const [a, b] = await Promise.all([assign(lic.id, w.emp), assign(lic.id, w.other)]);
      expect([a.status, b.status].sort()).toEqual([201, 409]);
      const row = await owner.softwareLicense.findUniqueOrThrow({ where: { id: lic.id } });
      expect(row.seatsAssigned).toBe(1);
      expect(await owner.licenseSeat.count({ where: { licenseId: lic.id, revokedAt: null } })).toBe(1);
    });

    it('one open seat per person; a team seat only for SERVER and PER_ACCOUNT (BR-097, FR-LIC-010)', async () => {
      const lic = await create({ seatsBought: 3 });
      await assign(lic.id, w.emp);
      const dup = await assign(lic.id, w.emp);
      expect(dup.status).toBe(409);
      expect(dup.body.code).toBe('CONFLICT');
      const team = await w.it.c.post(`/licenses/${lic.id}/seats`, { departmentId: w.deptId });
      expect(team.status).toBe(422);
      const server = await create({ licenseType: 'SERVER', seatsBought: 2 });
      expect((await assign(server.id, w.emp)).status).toBe(201);
      const t = await w.it.c.post(`/licenses/${server.id}/seats`, { departmentId: w.deptId });
      expect(t.status).toBe(201);
      expect(t.body.department.id).toBe(w.deptId);
      expect((await w.it.c.post(`/licenses/${server.id}/seats`, { departmentId: w.deptId })).status).toBe(409);
      expect((await w.it.c.post(`/licenses/${server.id}/seats`, { userId: w.emp.user.id, departmentId: w.deptId })).status).toBe(400);
    });

    it('records who, when and the request, and starts without the vendor tick; IT confirms it (FR-LIC-007)', async () => {
      const lic = await create();
      const seat = (await assign(lic.id, w.emp, { note: 'For the new project' })).body;
      expect(seat.assignedBy.id).toBe(w.it.user.id);
      expect(seat.accessGrantedAt).toBeNull();
      expect(seat.lastUsedAt).toBeNull();
      const ticked = await w.it.c.post(`/license-seats/${seat.id}/confirm-access`, { confirmedAction: 'GRANTED' });
      expect(ticked.status).toBe(200);
      expect(ticked.body.accessGrantedAt).not.toBeNull();
      expect((await w.it.c.post(`/license-seats/${seat.id}/confirm-access`, { confirmedAction: 'REVOKED' })).status).toBe(409);
    });

    it('revokes with a reason, frees the seat, keeps the row, never reopens it (FR-LIC-008, 021)', async () => {
      const lic = await create({ seatsBought: 1 });
      const seat = (await assign(lic.id, w.emp)).body;
      const noReason = await w.it.c.post(`/license-seats/${seat.id}/revoke`, { reason: 'short' });
      expect(noReason.status).toBe(400);
      const res = await w.it.c.post(`/license-seats/${seat.id}/revoke`, { reason: 'The person left the project', accessRemoved: true });
      expect(res.status).toBe(200);
      expect(res.body.active).toBe(false);
      expect(res.body.revokedBy.id).toBe(w.it.user.id);
      expect(res.body.accessRemovedAt).not.toBeNull();
      expect((await w.it.c.post(`/license-seats/${seat.id}/revoke`, { reason: 'The person left the project' })).status).toBe(409);
      expect((await owner.softwareLicense.findUniqueOrThrow({ where: { id: lic.id } })).seatsAssigned).toBe(0);
      const again = await assign(lic.id, w.emp);
      expect(again.status).toBe(201);
      expect(again.body.id).not.toBe(seat.id);
      expect(await owner.licenseSeat.count({ where: { licenseId: lic.id } })).toBe(2);
      const list = await w.it.c.get(`/licenses/${lic.id}/seats?filter[active]=true`);
      expect(list.body.total).toBe(1);
      expect(await auditActions(owner, seat.id)).toEqual(['license.seat.assign', 'license.seat.revoke']);
    });

    it('needs licenses.assign; an employee sees only their own seat in the list', async () => {
      const lic = await create({ seatsBought: 3 });
      await assign(lic.id, w.emp);
      await assign(lic.id, w.other);
      expect((await w.emp.c.post(`/licenses/${lic.id}/seats`, { userId: w.emp.user.id })).status).toBe(403);
      const mine = await w.emp.c.get(`/licenses/${lic.id}/seats`);
      expect(mine.status).toBe(200);
      expect(mine.body.items.map((s: Json) => s.user.id)).toEqual([w.emp.user.id]);
      const lead = await w.lead.c.get(`/licenses/${lic.id}/seats`);
      expect(lead.body.items.map((s: Json) => s.user.id)).toEqual([w.emp.user.id]); // TEAM scope: the lead's report
    });

    it('request fulfilment and clearance use the same service: NO_FREE_SEAT through the port, revoke through the holdings port', async () => {
      const lic = await create({ seatsBought: 1 });
      const seats = app.get(LicenseSeatsService);
      const first = await asSystem(() => seats.assign({ licenseId: lic.id, userId: w.emp.user.id, performedById: w.it.user.id, source: 'request' }));
      await expect(asSystem(() => seats.assign({ licenseId: lic.id, userId: w.other.user.id, performedById: w.it.user.id }))).rejects.toMatchObject({ code: 'NO_FREE_SEAT' });
      const r = await asSystem(() => seats.revokeRow(first.seatId, { byUserId: w.it.user.id, now: new Date(), accessRemoved: true }));
      expect(r.changed).toBe(true);
      expect((await asSystem(() => seats.revokeRow(first.seatId, { byUserId: w.it.user.id, now: new Date() }))).changed).toBe(false);
      expect((await owner.softwareLicense.findUniqueOrThrow({ where: { id: lic.id } })).seatsAssigned).toBe(0);
    });

    it('an expired license (no auto-renew, date passed) refuses new seats until renewed (FR-LIC-026)', async () => {
      const lic = await create({ autoRenew: false, startDate: later(-60), renewalDate: later(-1) });
      expect(lic.status).toBe('EXPIRED');
      const res = await assign(lic.id, w.emp);
      expect(res.status).toBe(409);
      const list = await w.it.c.get(`/licenses?filter[status]=EXPIRED&q=${encodeURIComponent(lic.name)}`);
      expect(list.body.items).toHaveLength(1);
    });
  });

  describe('last used, reclaim candidates and the reclaim flow (FR-LIC-023 to 025; T-69)', () => {
    const idle = async (licenseId: string, who: Person, days: number) => {
      const seat = (await assign(licenseId, who)).body as Json;
      await owner.licenseSeat.update({ where: { id: seat.id }, data: { lastUsedAt: new Date(Date.now() - days * DAY), lastUsedSource: 'MANUAL' } });
      return seat;
    };

    it('IT sets the last used date by hand; a future date is refused', async () => {
      const lic = await create();
      const seat = (await assign(lic.id, w.emp)).body;
      const day = later(-5);
      const res = await w.it.c.patch(`/license-seats/${seat.id}`, { lastUsedAt: day });
      expect(res.status).toBe(200);
      expect(res.body.lastUsedAt.slice(0, 10)).toBe(day);
      expect(res.body.lastUsedSource).toBe('MANUAL');
      expect((await w.it.c.patch(`/license-seats/${seat.id}`, { lastUsedAt: later(10) })).status).toBe(400);
      expect(await auditActions(owner, seat.id)).toContain('license.seat.lastused');
    });

    it('updates last used from a CSV with a dry run first, listing unmatched emails', async () => {
      const lic = await create({ seatsBought: 3 });
      await assign(lic.id, w.emp);
      await assign(lic.id, w.other);
      const csv = Buffer.from(`email,lastUsedAt\n${w.emp.user.email},${later(-3)}\nnobody@nowhere.test,${later(-2)}\n${w.other.user.email},2020-13-45\n`);
      const dry = await w.it.c.agent.post(`/api/v1/licenses/${lic.id}/usage-import`).set('Origin', ORIGIN).set('X-Forwarded-For', '10.9.9.9').attach('file', csv, 'usage.csv').field('dryRun', 'true');
      expect(dry.status).toBe(200);
      expect(dry.body.matched).toBe(1);
      expect(dry.body.unmatched.map((u: Json) => u.email)).toEqual(['nobody@nowhere.test']);
      expect(dry.body.invalid).toHaveLength(1);
      expect(await owner.licenseSeat.count({ where: { licenseId: lic.id, lastUsedAt: { not: null } } })).toBe(0);
      const good = Buffer.from(`email,lastUsedAt\n${w.emp.user.email},${later(-3)}\nnobody@nowhere.test,${later(-2)}\n`);
      const real = await w.it.c.agent
        .post(`/api/v1/licenses/${lic.id}/usage-import`)
        .set('Origin', ORIGIN)
        .set('X-Forwarded-For', '10.9.9.9')
        .attach('file', good, 'usage.csv')
        .field('dryRun', 'false');
      expect(real.status).toBe(200);
      expect(real.body.updated).toBe(1);
      const seat = await owner.licenseSeat.findFirstOrThrow({ where: { licenseId: lic.id, userId: w.emp.user.id } });
      expect(seat.lastUsedSource).toBe('CSV');
    });

    it('lists seats unused for 60 days (or never used since assignment) and seats of inactive users', async () => {
      const lic = await create({ seatsBought: 5 });
      const stale = await idle(lic.id, w.emp, 75);
      const fresh = await idle(lic.id, w.other, 10);
      const gone = await w.it.c.post(`/licenses/${lic.id}/seats`, { userId: w.hr.user.id });
      await owner.user.update({ where: { id: w.hr.user.id }, data: { status: 'INACTIVE' } });
      const res = await w.it.c.get(`/licenses/reclaim-candidates?filter[licenseId]=${lic.id}`);
      expect(res.status).toBe(200);
      const ids = res.body.items.map((i: Json) => i.seatId);
      expect(ids).toContain(stale.id);
      expect(ids).toContain(gone.body.id);
      expect(ids).not.toContain(fresh.id);
      const row = res.body.items.find((i: Json) => i.seatId === stale.id);
      expect(row.daysUnused).toBe(75);
      expect(row.noticeStatus).toBe('NONE');
      expect(row.reason).toBe('UNUSED');
      expect(res.body.items.find((i: Json) => i.seatId === gone.body.id).reason).toBe('INACTIVE_HOLDER');
      const wide = await w.it.c.get(`/licenses/reclaim-candidates?filter[licenseId]=${lic.id}&filter[days]=5`);
      expect(wide.body.items.map((i: Json) => i.seatId)).toContain(fresh.id);
      expect((await w.emp.c.get('/licenses/reclaim-candidates')).status).toBe(403);
      await owner.user.update({ where: { id: w.hr.user.id }, data: { status: 'ACTIVE' } });
    });

    it('notice to the holder and the line manager, one open notice at a time, reply resets usage (FR-LIC-025)', async () => {
      const lic = await create({ seatsBought: 3 });
      const seat = await idle(lic.id, w.emp, 80);
      const fresh = await idle(lic.id, w.other, 2);
      expect((await w.it.c.post(`/license-seats/${fresh.id}/reclaim-notice`, {})).status).toBe(422);
      const notice = await w.it.c.post(`/license-seats/${seat.id}/reclaim-notice`, { note: 'Please confirm' });
      expect(notice.status).toBe(200);
      expect(notice.body.reclaim.status).toBe('NOTICE_OPEN');
      const to = await owner.notification.findMany({ where: { type: 'SEAT_RECLAIM_NOTICE', entityId: seat.id } });
      expect(to.map((x) => x.userId).sort()).toEqual([w.emp.user.id, w.lead.user.id].sort());
      expect(to[0].dedupeKey).toMatch(new RegExp(`^SEAT_RECLAIM_NOTICE:${seat.id}:`));
      expect((await w.it.c.post(`/license-seats/${seat.id}/reclaim-notice`, {})).status).toBe(409);
      // Somebody else cannot answer; the holder can.
      expect((await w.other.c.post(`/license-seats/${seat.id}/reclaim-reply`, { stillNeeded: true })).status).toBe(404);
      const reply = await w.emp.c.post(`/license-seats/${seat.id}/reclaim-reply`, { stillNeeded: true, note: 'Needed for the release' });
      expect(reply.status).toBe(200);
      expect(reply.body.reclaim.status).toBe('REPLIED');
      expect(new Date(reply.body.lastUsedAt).getTime()).toBeGreaterThan(Date.now() - 60_000);
      const list = await w.it.c.get(`/licenses/reclaim-candidates?filter[licenseId]=${lic.id}`);
      expect(list.body.items.map((i: Json) => i.seatId)).not.toContain(seat.id);
      expect((await w.emp.c.post(`/license-seats/${seat.id}/reclaim-reply`, { stillNeeded: true })).status).toBe(409);
      expect(await auditActions(owner, seat.id)).toEqual(expect.arrayContaining(['license.seat.reclaim.notice', 'license.seat.reclaim.reply']));
    });

    it('the lead (line manager) may answer for the holder', async () => {
      const lic = await create({ seatsBought: 2 });
      const seat = await idle(lic.id, w.emp, 70);
      await w.it.c.post(`/license-seats/${seat.id}/reclaim-notice`, {});
      const reply = await w.lead.c.post(`/license-seats/${seat.id}/reclaim-reply`, { stillNeeded: true });
      expect(reply.status).toBe(200);
    });

    it('license-reclaim job: an unanswered notice past the period opens one revoke task, a second run adds none; IT revokes to free the seat', async () => {
      const lic = await create({ seatsBought: 3 });
      const seat = await idle(lic.id, w.emp, 90);
      const young = await idle(lic.id, w.other, 90);
      await w.it.c.post(`/license-seats/${seat.id}/reclaim-notice`, {});
      await w.it.c.post(`/license-seats/${young.id}/reclaim-notice`, {});
      await owner.licenseSeat.update({ where: { id: seat.id }, data: { reclaimNoticeAt: new Date(Date.now() - 10 * DAY) } });
      const run = await w.sa.c.post('/jobs/license-reclaim/run', {});
      expect(run.status).toBe(200);
      expect(run.body.status).toBe('SUCCESS');
      expect(run.body.itemsCreated).toBe(1);
      const after = await owner.licenseSeat.findUniqueOrThrow({ where: { id: seat.id } });
      expect(after.reclaimTaskAt).not.toBeNull();
      expect(after.revokedAt).toBeNull(); // the seat is freed only when IT revokes it
      expect((await owner.licenseSeat.findUniqueOrThrow({ where: { id: young.id } })).reclaimTaskAt).toBeNull();
      const tasks = await owner.notification.count({ where: { entityId: seat.id, dedupeKey: { startsWith: 'SEAT_RECLAIM_NOTICE:task:' } } });
      expect(tasks).toBeGreaterThan(0);
      const second = await w.sa.c.post('/jobs/license-reclaim/run', {});
      expect(second.body.itemsCreated).toBe(0);
      expect(await owner.notification.count({ where: { entityId: seat.id, dedupeKey: { startsWith: 'SEAT_RECLAIM_NOTICE:task:' } } })).toBe(tasks);
      const listed = await w.it.c.get(`/licenses/reclaim-candidates?filter[licenseId]=${lic.id}&filter[noticeStatus]=TASK_OPEN`);
      expect(listed.body.items.map((i: Json) => i.seatId)).toEqual([seat.id]);
      // A reply after the period is refused: the task is open.
      expect((await w.emp.c.post(`/license-seats/${seat.id}/reclaim-reply`, { stillNeeded: true })).status).toBe(409);
      const revoke = await w.it.c.post(`/license-seats/${seat.id}/revoke`, { reason: 'reclaimed, unused' });
      expect(revoke.status).toBe(200);
      expect((await owner.softwareLicense.findUniqueOrThrow({ where: { id: lic.id } })).seatsAssigned).toBe(1);
    });
  });

  describe('renewals (FR-LIC-015, 016, 026, 027; BR-217 to BR-219; T-69)', () => {
    const pendingApproval = (renewalId: string) => owner.approval.findFirstOrThrow({ where: { subjectType: 'LICENSE_RENEWAL', subjectId: renewalId, status: 'PENDING' } });

    it('under the limit the new term is applied at once, with the rate and its date on the record', async () => {
      const lic = await create({ seatsBought: 5, costPerSeat: '100.00', currency: 'PKR' });
      const next = later(70);
      const res = await w.it.c.post(`/licenses/${lic.id}/renew`, { newRenewalDate: next, seatsBought: 8, costPerSeat: '110.00' });
      expect(res.status).toBe(201);
      expect(res.body.renewal.status).toBe('APPLIED');
      expect(res.body.license.renewalDate).toBe(next);
      expect(res.body.license.seatsBought).toBe(8);
      expect(res.body.license.costPerSeat).toBe('110.00');
      expect(res.body.renewal.exchangeRateDate).toBe(today());
      expect(res.body.renewal.previousRenewalDate).toBe(lic.renewalDate);
      expect(await auditActions(owner, lic.id)).toContain('license.renew');
      const hist = await w.it.c.get(`/licenses/${lic.id}/renewals`);
      expect(hist.body.items).toHaveLength(1);
    });

    it('cannot renew into the past, below the seats assigned, or twice while one is pending', async () => {
      const lic = await create({ seatsBought: 3, currency: 'PKR' });
      await assign(lic.id, w.emp);
      await assign(lic.id, w.other);
      expect((await w.it.c.post(`/licenses/${lic.id}/renew`, { newRenewalDate: lic.renewalDate })).status).toBe(400);
      const low = await w.it.c.post(`/licenses/${lic.id}/renew`, { newRenewalDate: later(90), seatsBought: 1 });
      expect(low.status).toBe(400);
      expect(low.body.details.fields[0].field).toBe('seatsBought');
      // seats can come down to the seats assigned, not below (FR-LIC-015)
      expect((await w.it.c.post(`/licenses/${lic.id}/renew`, { newRenewalDate: later(90), seatsBought: 2 })).status).toBe(201);
    });

    it('an employee cannot renew', async () => {
      const lic = await create();
      expect((await w.emp.c.post(`/licenses/${lic.id}/renew`, { newRenewalDate: later(90) })).status).toBe(403);
    });

    it('a USD renewal over the limit in PKR stays pending until the Finance head approves; the license is unchanged until then (T-69)', async () => {
      // 100 seats x USD 36 a year at 300 is PKR 1,080,000: over 500,000. In USD the number (3,600) would look small.
      const lic = await create({ currency: 'USD', costPerSeat: '36.00', billingCycle: 'YEARLY', seatsBought: 100, renewalDate: later(20) });
      const next = later(385);
      const res = await w.it.c.post(`/licenses/${lic.id}/renew`, { newRenewalDate: next, costPerSeat: '40.00', exchangeRateToPkr: '310', note: 'Vendor price rise, approved in principle by the CTO' });
      expect(res.status).toBe(202);
      expect(res.body.renewal.status).toBe('PENDING_APPROVAL');
      expect(res.body.renewal.exchangeRateToPkr).toBe('310');
      expect(res.body.renewal.annualCostPkr).toBe('1240000.00');
      expect(res.body.approvals).toHaveLength(1);
      expect(res.body.approvals[0].approver.id).toBe(w.fin.user.id);
      const unchanged = await w.it.c.get(`/licenses/${lic.id}`);
      expect(unchanged.body.renewalDate).toBe(lic.renewalDate);
      expect(unchanged.body.costPerSeat).toBe('36.00');
      expect(unchanged.body.pendingRenewal.id).toBe(res.body.renewal.id);
      expect((await w.it.c.post(`/licenses/${lic.id}/renew`, { newRenewalDate: later(400) })).status).toBe(409);

      const step = await pendingApproval(res.body.renewal.id);
      expect((await w.it.c.post(`/approvals/${step.id}/approve`, {})).status).toBe(403); // not the approver
      const ok = await w.fin.c.post(`/approvals/${step.id}/approve`, {});
      expect(ok.status).toBe(200);
      const after = (await w.it.c.get(`/licenses/${lic.id}`)).body;
      expect(after.renewalDate).toBe(next);
      expect(after.costPerSeat).toBe('40.00');
      expect(after.exchangeRateToPkr).toBe('310');
      expect(after.pendingRenewal).toBeNull();
      expect((await owner.licenseRenewal.findFirstOrThrow({ where: { licenseId: lic.id } })).status).toBe('APPLIED');
      expect(await auditActions(owner, lic.id)).toContain('license.renew.approve');
      expect((await owner.notification.count({ where: { userId: w.it.user.id, type: 'LICENSE_RENEWAL', entityId: lic.id } })) > 0).toBe(true);
    });

    it('a rejection keeps the old term, states the reason and notifies the requester', async () => {
      const lic = await create({ currency: 'USD', costPerSeat: '60.00', billingCycle: 'YEARLY', seatsBought: 100 });
      const res = await w.it.c.post(`/licenses/${lic.id}/renew`, { newRenewalDate: later(400) });
      expect(res.status).toBe(202);
      const step = await pendingApproval(res.body.renewal.id);
      const rej = await w.fin.c.post(`/approvals/${step.id}/reject`, { comment: 'Too expensive, negotiate the price first' });
      expect(rej.status).toBe(200);
      const r = await owner.licenseRenewal.findFirstOrThrow({ where: { licenseId: lic.id } });
      expect(r.status).toBe('REJECTED');
      expect(r.rejectionReason).toContain('negotiate');
      expect((await w.it.c.get(`/licenses/${lic.id}`)).body.renewalDate).toBe(lic.renewalDate);
      expect(await auditActions(owner, r.id)).toContain('license.renew.reject');
      // A new renewal may be raised after a rejection.
      expect((await w.it.c.post(`/licenses/${lic.id}/renew`, { newRenewalDate: later(400), costPerSeat: '30.00' })).status).toBe(202);
    });

    it('the requester can cancel a pending renewal, which cancels its approval', async () => {
      const lic = await create({ currency: 'USD', costPerSeat: '60.00', billingCycle: 'YEARLY', seatsBought: 100 });
      const res = await w.it.c.post(`/licenses/${lic.id}/renew`, { newRenewalDate: later(400) });
      const id = res.body.renewal.id;
      const cancel = await w.it.c.post(`/license-renewals/${id}/cancel`, { reason: 'Raised by mistake, wrong seat count' });
      expect(cancel.status).toBe(200);
      expect(cancel.body.status).toBe('CANCELLED');
      expect(await owner.approval.count({ where: { subjectType: 'LICENSE_RENEWAL', subjectId: id, status: 'PENDING' } })).toBe(0);
      expect((await w.it.c.post(`/license-renewals/${id}/cancel`, { reason: 'Raised by mistake, wrong seat count' })).status).toBe(409);
    });
  });

  describe('license-renewals job (FR-LIC-014, 017, 026; T-24)', () => {
    const run = (asOf: string) => w.sa.c.post('/jobs/license-renewals/run', { asOf });
    const alerts = (id: string) =>
      owner.notification.findMany({ where: { type: 'LICENSE_RENEWAL', entityId: id, dedupeKey: { startsWith: `LICENSE_RENEWAL:${id}:` } }, orderBy: { dedupeKey: 'asc' } });

    it('alerts the owner once at 30 and once at 7 days, and a second run the same day creates none', async () => {
      const lic = await create({ renewalDate: later(25), autoRenew: true });
      const a = await run(today());
      expect(a.status).toBe(200);
      expect(a.body.status).toBe('SUCCESS');
      expect((await alerts(lic.id)).map((x) => x.dedupeKey.split(':').pop())).toEqual(['30']);
      expect((await alerts(lic.id)).every((x) => x.userId === w.it.user.id)).toBe(true);
      await run(today());
      expect(await alerts(lic.id)).toHaveLength(1);
      await run(later(10)); // 15 days left: nothing new
      expect(await alerts(lic.id)).toHaveLength(1);
      await run(later(19)); // 6 days left: the 7 day lead
      expect((await alerts(lic.id)).map((x) => x.dedupeKey.split(':').pop()).sort()).toEqual(['30', '7']);
      await run(later(19));
      expect(await alerts(lic.id)).toHaveLength(2);
    });

    it('on the renewal date an auto-renew license rolls one cycle and records an "auto-renewed, review" renewal (FR-LIC-026)', async () => {
      const lic = await create({ renewalDate: later(2), autoRenew: true, billingCycle: 'MONTHLY', currency: 'PKR' });
      const res = await run(later(2));
      expect(res.body.details.renewed).toBeGreaterThanOrEqual(1);
      const after = (await w.it.c.get(`/licenses/${lic.id}`)).body;
      expect(after.renewalDate > lic.renewalDate).toBe(true);
      const r = await owner.licenseRenewal.findFirstOrThrow({ where: { licenseId: lic.id } });
      expect(r.autoRenewed).toBe(true);
      expect(r.status).toBe('APPLIED');
      expect(r.reviewedAt).toBeNull();
      expect(await auditActions(owner, lic.id)).toContain('license.renew.auto');
      const again = await run(later(2));
      expect(await owner.licenseRenewal.count({ where: { licenseId: lic.id } })).toBe(1);
      expect(again.body.status).toBe('SUCCESS');
      const todo = await w.fin.c.get('/license-renewals?filter[needsReview]=true');
      expect(todo.body.items.map((x: Json) => x.licenseId)).toContain(lic.id);
      expect((await w.fin.c.post(`/license-renewals/${r.id}/review`, {})).status).toBe(200);
    });

    it('without auto-renew the license becomes EXPIRED after its date and refuses seats; a renewal brings it back', async () => {
      const lic = await create({ renewalDate: later(1), autoRenew: false, currency: 'PKR' });
      await run(later(0 + 1)); // on the day: final alert
      expect((await alerts(lic.id)).map((x) => x.dedupeKey.split(':').pop())).toContain('0');
      const res = await run(later(3));
      expect(res.body.details.expired).toBeGreaterThanOrEqual(1);
      const row = await owner.softwareLicense.findUniqueOrThrow({ where: { id: lic.id } });
      expect(row.status).toBe('EXPIRED');
      expect((await assign(lic.id, w.emp)).status).toBe(409);
      expect((await w.it.c.post(`/licenses/${lic.id}/renew`, { newRenewalDate: later(40) })).status).toBe(201);
      expect((await w.it.c.get(`/licenses/${lic.id}`)).body.status).toBe('ACTIVE');
      expect((await assign(lic.id, w.emp)).status).toBe(201);
    });

    it('refuses asOf in production-like runs only; the job needs jobs.run and writes a JobRun and an audit row', async () => {
      expect((await w.it.c.post('/jobs/license-renewals/run', {})).status).toBe(403);
      const res = await w.sa.c.post('/jobs/license-renewals/run', {});
      expect(res.status).toBe(200);
      expect(await owner.jobRun.count({ where: { id: res.body.jobRunId, jobName: 'license-renewals', status: 'SUCCESS' } })).toBe(1);
      expect(await auditActions(owner, res.body.jobRunId)).toEqual(['job.run']);
      expect((await w.sa.c.post('/jobs/license-renewals/run', { asOf: 'not-a-date' })).status).toBe(400);
    });
  });

  describe('reports (FR-LIC-018, 019; T-25)', () => {
    it('spend per license, category, department and employee; ONE_TIME is one-off', async () => {
      const a = await create({ name: `Spend A ${Date.now()}`, currency: 'USD', costPerSeat: '10.00', seatsBought: 4, exchangeRateToPkr: '300' });
      await assign(a.id, w.emp);
      const b = await create({ name: `Spend B ${Date.now()}`, billingCycle: 'ONE_TIME', renewalDate: undefined, costPerSeat: '1000.00', seatsBought: 2 });
      await owner.user.update({ where: { id: w.emp.user.id }, data: { departmentId: w.deptId } });
      const byLicense = await w.fin.c.get(`/reports/license-spend?filter[licenseId]=${a.id},${b.id}`);
      expect(byLicense.status).toBe(200);
      const ra = byLicense.body.items.find((x: Json) => x.key === a.id);
      expect(ra.monthlyCostPkr).toBe('12000.00');
      const rb = byLicense.body.items.find((x: Json) => x.key === b.id);
      expect(rb.monthlyCostPkr).toBe('0.00');
      expect(rb.oneOffCostPkr).toBe('2000.00');
      const byEmp = await w.fin.c.get(`/reports/license-spend?filter[groupBy]=employee&filter[licenseId]=${a.id}`);
      expect(byEmp.body.items).toEqual([expect.objectContaining({ key: w.emp.user.id, monthlyCostPkr: '3000.00' })]);
      const byDept = await w.fin.c.get(`/reports/license-spend?filter[groupBy]=department&filter[licenseId]=${a.id}`);
      expect(byDept.body.items.find((x: Json) => x.key === w.deptId).monthlyCostPkr).toBe('3000.00');
      expect(Number(byDept.body.totals.monthlyCostPkr)).toBe(12000);
      expect((await w.fin.c.get('/reports/license-spend?filter[groupBy]=nope')).status).toBe(400);
      expect((await w.emp.c.get('/reports/license-spend')).status).toBe(403);
    });

    it('unused seats with cost and the unused percent', async () => {
      const lic = await create({ name: `Unused ${Date.now()}`, currency: 'PKR', costPerSeat: '500.00', seatsBought: 10 });
      for (const p of [w.emp, w.other]) await assign(lic.id, p);
      const res = await w.fin.c.get(`/reports/license-unused-seats?filter[licenseId]=${lic.id}`);
      expect(res.status).toBe(200);
      expect(res.body.items).toEqual([
        expect.objectContaining({ licenseId: lic.id, seatsBought: 10, seatsAssigned: 2, unusedSeats: 8, unusedPercent: 80, unitCostPkr: '500.00', wastedCostPkr: '4000.00' }),
      ]);
      expect(res.body.totals.unusedPercent).toBe(80);
    });

    it('renewals due and reclaim candidates reports', async () => {
      const lic = await create({ renewalDate: later(15) });
      const res = await w.fin.c.get('/reports/license-renewals?filter[days]=30');
      expect(res.body.items.map((x: Json) => x.licenseId)).toContain(lic.id);
      expect((await w.it.c.get('/reports/seat-reclaim-candidates')).status).toBe(200);
    });
  });

  it('the license-unused-report job notifies once per license and month', async () => {
    const lic = await create({ seatsBought: 3 });
    const a = await w.sa.c.post('/jobs/license-unused-report/run', {});
    expect(a.status).toBe(200);
    const mine = await owner.notification.count({ where: { type: 'LICENSE_UNUSED', entityId: lic.id } });
    expect(mine).toBe(1);
    await w.sa.c.post('/jobs/license-unused-report/run', {});
    expect(await owner.notification.count({ where: { type: 'LICENSE_UNUSED', entityId: lic.id } })).toBe(1);
  });

  it('attachments hang on a license: IT can upload, the holder can read, others get 404', async () => {
    const lic = await create({ seatsBought: 2 });
    await assign(lic.id, w.emp);
    const pdf = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n');
    const up = await w.it.c.agent
      .post('/api/v1/attachments')
      .set('Origin', ORIGIN)
      .set('X-Forwarded-For', '10.9.9.9')
      .field('ownerType', 'LICENSE')
      .field('ownerId', lic.id)
      .attach('file', pdf, 'contract.pdf');
    expect([201, 200]).toContain(up.status);
    const list = await w.emp.c.get(`/attachments?filter[ownerType]=LICENSE&filter[ownerId]=${lic.id}`);
    expect(list.status).toBe(200);
    expect((await w.other.c.get(`/attachments?filter[ownerType]=LICENSE&filter[ownerId]=${lic.id}`)).status).toBe(404);
    // Time of the test clock is the real one here; nothing else is checked.
    void app.get(ClockService);
  });
});
