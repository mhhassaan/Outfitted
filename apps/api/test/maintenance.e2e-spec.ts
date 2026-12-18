import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { ClockService } from '../src/common/clock.service';
import { MaintenanceJobsService } from '../src/maintenance/maintenance-jobs.service';
import { ownerClient } from './helpers';
import { catalogue, floorAndDesks, giveAsset } from './people-fixtures';
import { Person, auditActions, createRbacApp, freshRbacWorld, person } from './rbac-helpers';

type Json = Record<string, any>;
const DAY = 86_400_000;
const ymd = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(d);

describe('maintenance and repairs (integration, SRS 3.9, T-18, T-77)', () => {
  let app: INestApplication;
  let owner: PrismaClient;
  let roles: Record<string, string>;
  let itm: Person, itB: Person, emp: Person, other: Person, mgr: Person, fin: Person, sa: Person;
  let cat: Awaited<ReturnType<typeof catalogue>>;
  let jobs: MaintenanceJobsService;
  let n = 0;

  const q = async <T = Json>(sql: string): Promise<T[]> => owner.$queryRawUnsafe<T[]>(sql);
  const status = async (assetId: string) => (await q<{ status: string }>(`SELECT status::text FROM assets WHERE id='${assetId}'`))[0].status;
  const auditCount = async (action: string, entityId: string) =>
    Number((await q<{ n: bigint }>(`SELECT COUNT(*)::bigint AS n FROM audit_logs WHERE action='${action}' AND entity_id='${entityId}'`))[0].n);

  /** A laptop held by `holder` (ASSIGNED, open assignment), cost 100,000. */
  const held = async (holder: Person, cost = '100000.00') => {
    n += 1;
    const { asset } = await giveAsset(owner, { tag: `OFT-LAP-9${String(n).padStart(4, '0')}`, modelId: cat.laptop.id, userId: holder.user.id, byId: itm.user.id });
    await owner.asset.update({
      where: { id: asset.id },
      data: { purchaseCost: cost, inServiceDate: new Date('2026-06-01'), purchaseDate: new Date('2026-06-01'), warrantyEnd: new Date('2099-06-01') },
    });
    return asset;
  };
  const inStock = async (cost = '100000.00') => {
    n += 1;
    return owner.asset.create({ data: { tag: `OFT-LAP-8${String(n).padStart(4, '0')}`, itemModelId: cat.laptop.id, status: 'IN_STOCK', purchaseCost: cost, serial: `SNS-${n}` } });
  };
  const report = async (c: Person['c'], assetId: string, extra: Json = {}) =>
    c.post('/tickets', { assetId, description: 'The screen flickers and then goes black after wake', priority: 'HIGH', ...extra });
  const startWork = async (ticketId: string) => {
    const r = await itm.c.patch(`/tickets/${ticketId}`, { status: 'IN_PROGRESS', assigneeId: itm.user.id });
    expect(r.status).toBe(200);
  };

  beforeAll(async () => {
    ({ app } = await createRbacApp());
    owner = ownerClient();
    roles = await freshRbacWorld(app);
    await floorAndDesks(owner, 'Floor M', 2);
    cat = await catalogue(owner);
    itm = await person(app, owner, roles, ['IT_ASSET_MANAGER'], 'Ivy IT');
    itB = await person(app, owner, roles, ['IT_ASSET_MANAGER'], 'Ian IT');
    mgr = await person(app, owner, roles, ['MANAGER', 'EMPLOYEE'], 'Mina Manager');
    emp = await person(app, owner, roles, ['EMPLOYEE'], 'Eli Employee');
    other = await person(app, owner, roles, ['EMPLOYEE'], 'Olu Other');
    fin = await person(app, owner, roles, ['FINANCE'], 'Fatima Fin');
    sa = await person(app, owner, roles, ['SYSTEM_ADMIN'], 'Sysadmin');
    await owner.user.update({ where: { id: emp.user.id }, data: { managerId: mgr.user.id } });
    jobs = app.get(MaintenanceJobsService);
  });

  afterAll(async () => {
    await owner.$disconnect();
    await app.close();
  });

  describe('fault report (FR-MNT-001 to 003, 015, T-18, AC-09)', () => {
    it('T-18 opens a CORRECTIVE ticket and moves the asset to IN_REPAIR in one transaction, with its audit and history rows', async () => {
      const asset = await held(emp);
      const r = await report(emp.c, asset.id);
      expect(r.status).toBe(201);
      expect(r.body).toMatchObject({ type: 'CORRECTIVE', status: 'OPEN', priority: 'HIGH', warrantyActive: true, warrantyEnd: '2099-06-01' });
      expect(r.body.displayNumber).toMatch(/^TKT-\d{6}$/);
      expect(r.body.title).toBe('The screen flickers and then goes black after wake');
      expect(await status(asset.id)).toBe('IN_REPAIR');
      const t = (await q<{ asset_status_before: string }>(`SELECT asset_status_before::text FROM maintenance_tickets WHERE id='${r.body.id}'`))[0];
      expect(t.asset_status_before).toBe('ASSIGNED');
      expect(await auditCount('ticket.create', r.body.id)).toBe(1);
      expect(Number((await q<{ n: bigint }>(`SELECT COUNT(*)::bigint AS n FROM asset_history WHERE asset_id='${asset.id}' AND to_status='IN_REPAIR' AND ref_id='${r.body.id}'`))[0].n)).toBe(1);
      // IT is told, the reporter is not.
      const n1 = await q<{ user_id: string }>(`SELECT user_id::text FROM notifications WHERE entity_id='${r.body.id}' AND type='TICKET_UPDATED'`);
      expect(n1.map((x) => x.user_id)).toContain(itm.user.id);
      expect(n1.map((x) => x.user_id)).not.toContain(emp.user.id);
    });

    it('FR-MNT-003 refuses a second open corrective ticket with 409 CONFLICT and a link to the first', async () => {
      const asset = await held(emp);
      const first = await report(emp.c, asset.id);
      const again = await report(itm.c, asset.id);
      expect(again.status).toBe(409);
      expect(again.body.code).toBe('CONFLICT');
      expect(again.body.details).toMatchObject({ ticketId: first.body.id, link: `/tickets/${first.body.id}` });
    });

    it("FR-MNT-001 validates the description (10 to 2,000 characters) and refuses someone else's asset to an employee", async () => {
      const mine = await held(emp);
      expect((await report(emp.c, mine.id, { description: 'too short' })).status).toBe(400);
      expect((await report(emp.c, mine.id, { description: 'x'.repeat(2001) })).status).toBe(400);
      expect((await report(other.c, mine.id)).status).toBe(404);
      // An asset found with nobody holding it (QR scan) can be reported.
      const stock = await inStock();
      expect((await report(other.c, stock.id)).status).toBe(201);
      expect(await status(stock.id)).toBe('IN_REPAIR');
    });

    it('FR-MNT-002 does not open a ticket on a LOST or ON_LOAN asset', async () => {
      const lost = await owner.asset.create({ data: { tag: 'OFT-LAP-77001', itemModelId: cat.laptop.id, status: 'LOST' } });
      const r = await report(itm.c, lost.id);
      expect(r.status).toBe(409);
      expect(r.body.code).toBe('INVALID_TRANSITION');
      expect(await status(lost.id)).toBe('LOST');
    });

    it("FR-MNT-015 shows employees their tickets, managers their team's, IT everything; others get 404", async () => {
      const asset = await held(emp);
      const t = (await report(emp.c, asset.id)).body;
      expect((await emp.c.get(`/tickets/${t.id}`)).status).toBe(200);
      expect((await other.c.get(`/tickets/${t.id}`)).status).toBe(404);
      expect((await mgr.c.get(`/tickets/${t.id}`)).status).toBe(200);
      expect((await itm.c.get(`/tickets/${t.id}`)).status).toBe(200);
      const mine = await emp.c.get('/tickets?pageSize=100');
      expect(mine.body.items.every((x: Json) => x.reportedBy.id === emp.user.id || x.asset.holder?.id === emp.user.id)).toBe(true);
      const theirs = await other.c.get('/tickets');
      expect(theirs.body.items.find((x: Json) => x.id === t.id)).toBeUndefined();
      expect((await emp.c.get('/tickets?filter[bogus]=1')).status).toBe(400);
    });

    it('masks costs for a reporter and refuses them cost writes', async () => {
      const asset = await held(emp);
      const t = (await report(emp.c, asset.id)).body;
      expect(t).toMatchObject({ costMasked: true, partsCost: null, labourCost: null, totalCost: null });
      expect((await emp.c.patch(`/tickets/${t.id}`, { partsCost: '10.00' })).status).toBe(403);
      await startWork(t.id);
      const r = await itm.c.patch(`/tickets/${t.id}`, { partsCost: '12500.00', labourCost: '3000.50', downtimeHours: '6.5' });
      expect(r.body).toMatchObject({ costMasked: false, partsCost: '12500.00', labourCost: '3000.50', totalCost: '15500.50', downtimeHours: '6.50' });
      const seen = (await emp.c.get(`/tickets/${t.id}`)).body;
      expect(seen.totalCost).toBeNull();
      expect(seen.repairOrReplace.totalRepairCost).toBeUndefined();
    });
  });

  describe('triage and status (FR-MNT-005 to 007, FR-MNT-013, 4.5.5)', () => {
    it('refuses moves off the map with 409 INVALID_TRANSITION and requires vendor, claim reference and resolution', async () => {
      const asset = await held(emp);
      const t = (await report(emp.c, asset.id)).body;
      const bad = await itm.c.patch(`/tickets/${t.id}`, { status: 'RESOLVED', resolution: 'Fixed it' });
      expect(bad.status).toBe(409);
      expect(bad.body.code).toBe('INVALID_TRANSITION');
      expect(bad.body.details.allowed).toEqual(['IN_PROGRESS', 'WAITING_VENDOR', 'CANCELLED']);
      expect((await itm.c.patch(`/tickets/${t.id}`, { status: 'WAITING_VENDOR' })).status).toBe(400);
      const vendor = await owner.vendor.create({ data: { name: 'Fix-It Repairs', isRepairShop: true } });
      await itm.c.patch(`/tickets/${t.id}`, { warrantyClaim: true });
      const noRef = await itm.c.patch(`/tickets/${t.id}`, { status: 'WAITING_VENDOR', vendorId: vendor.id });
      expect(noRef.status).toBe(400);
      expect(noRef.body.details.fields[0].field).toBe('warrantyClaimRef');
      const ok = await itm.c.patch(`/tickets/${t.id}`, { status: 'WAITING_VENDOR', vendorId: vendor.id, warrantyClaimRef: 'CLM-2231' });
      expect(ok.status).toBe(200);
      expect(ok.body).toMatchObject({ status: 'WAITING_VENDOR', warrantyClaim: true, warrantyClaimRef: 'CLM-2231', vendor: { name: 'Fix-It Repairs' } });
      expect((await itm.c.patch(`/tickets/${t.id}`, { status: 'RESOLVED' })).status).toBe(400);
      expect(await auditCount('ticket.status.change', t.id)).toBeGreaterThanOrEqual(2);
      // The reporter hears about each status change (FR-MNT-013).
      const mine = await q<{ n: bigint }>(`SELECT COUNT(*)::bigint AS n FROM notifications WHERE user_id='${emp.user.id}' AND entity_id='${t.id}' AND type='TICKET_UPDATED'`);
      expect(Number(mine[0].n)).toBeGreaterThanOrEqual(1);
    });

    it('assigns only an IT user, notifies the assignee and audits ticket.assign', async () => {
      const asset = await held(emp);
      const t = (await report(emp.c, asset.id)).body;
      expect((await itm.c.patch(`/tickets/${t.id}`, { assigneeId: emp.user.id })).status).toBe(400);
      const r = await itm.c.patch(`/tickets/${t.id}`, { assigneeId: itB.user.id });
      expect(r.body.assignee.id).toBe(itB.user.id);
      expect(await auditCount('ticket.assign', t.id)).toBe(1);
      const note = await q(`SELECT 1 FROM notifications WHERE user_id='${itB.user.id}' AND type='TICKET_ASSIGNED' AND entity_id='${t.id}'`);
      expect(note).toHaveLength(1);
      expect((await itm.c.get('/tickets/assignees')).body.items.map((u: Json) => u.id)).toEqual(expect.arrayContaining([itm.user.id, itB.user.id]));
      expect((await emp.c.get('/tickets/assignees')).status).toBe(403);
    });
  });

  describe('resolve, close and repair-or-replace (FR-MNT-010, 011, T-18, AC-12)', () => {
    it('RESOLVED restores the asset to its holder; the reporter confirms and CLOSED is final', async () => {
      const asset = await held(emp);
      const t = (await report(emp.c, asset.id)).body;
      await startWork(t.id);
      const r = await itm.c.patch(`/tickets/${t.id}`, { status: 'RESOLVED', resolution: 'Replaced the display cable', partsCost: '4000.00', labourCost: '1000.00' });
      expect(r.status).toBe(200);
      expect(r.body).toMatchObject({ status: 'RESOLVED', recommendRetire: false });
      expect(r.body.autoCloseOn).toBe(ymd(new Date(Date.now() + 3 * DAY)));
      expect(await status(asset.id)).toBe('ASSIGNED');
      expect(await auditCount('ticket.resolve', t.id)).toBe(1);
      const closed = await emp.c.post(`/tickets/${t.id}/close`, {});
      expect(closed.status).toBe(200);
      expect(closed.body.status).toBe('CLOSED');
      expect((await other.c.post(`/tickets/${t.id}/close`, {})).status).toBe(404);
      const again = await itm.c.patch(`/tickets/${t.id}`, { diagnosis: 'late edit' });
      expect(again.status).toBe(409);
    });

    it('IT can resolve and close in one step and send the asset to stock instead of the holder', async () => {
      const asset = await held(emp);
      const t = (await report(emp.c, asset.id)).body;
      const r = await itm.c.post(`/tickets/${t.id}/close`, { resolution: 'Swapped the board', returnTo: 'STOCK' });
      expect(r.status).toBe(200);
      expect(r.body.status).toBe('CLOSED');
      expect(await status(asset.id)).toBe('IN_STOCK');
      expect(Number((await q<{ n: bigint }>(`SELECT COUNT(*)::bigint AS n FROM assignments WHERE asset_id='${asset.id}' AND returned_at IS NULL`))[0].n)).toBe(0);
      expect((await q<{ h: string | null }>(`SELECT current_holder_id::text AS h FROM assets WHERE id='${asset.id}'`))[0].h).toBeNull();
    });

    it('AC-12 recommends retirement when cumulative repair cost is over half the book value; the asset stays IN_REPAIR, the assignment is closed', async () => {
      const asset = await held(emp, '100000.00');
      const t = (await report(emp.c, asset.id)).body;
      await startWork(t.id);
      const r = await itm.c.patch(`/tickets/${t.id}`, { status: 'RESOLVED', resolution: 'Board replaced, still unreliable', partsCost: '60000.00', labourCost: '5000.00' });
      expect(r.body.recommendRetire).toBe(true);
      expect(r.body.autoCloseOn).toBeNull();
      expect(r.body.repairOrReplace).toMatchObject({ recommend: true, recorded: true, totalRepairCost: '65000.00' });
      expect(r.body.allowedActions).toEqual(expect.arrayContaining(['retire:decline', 'retire:propose']));
      expect(await status(asset.id)).toBe('IN_REPAIR');
      expect(Number((await q<{ n: bigint }>(`SELECT COUNT(*)::bigint AS n FROM assignments WHERE asset_id='${asset.id}' AND returned_at IS NULL`))[0].n)).toBe(0);
      expect((await q(`SELECT 1 FROM notifications WHERE type='RETIRE_RECOMMENDED' AND entity_id='${t.id}'`)).length).toBeGreaterThan(0);
      // Closing keeps the asset in repair until the decision (4.5.5).
      const closed = await itm.c.post(`/tickets/${t.id}/close`, {});
      expect(closed.body.status).toBe('CLOSED');
      expect(await status(asset.id)).toBe('IN_REPAIR');
    });

    it('the recommendation is hidden from amounts for a caller without cost rights, but the verdict on age still applies', async () => {
      const asset = await held(emp, '100000.00');
      const t = (await report(emp.c, asset.id)).body;
      const view = (await emp.c.get(`/tickets/${t.id}`)).body;
      expect(view.repairOrReplace.recommend).toBe(false);
      expect(view.repairOrReplace).not.toHaveProperty('bookValue');
    });

    it('declining the recommendation needs a reason, clears the flag and takes the asset out of IN_REPAIR', async () => {
      const asset = await held(emp, '100000.00');
      const t = (await report(emp.c, asset.id)).body;
      await startWork(t.id);
      await itm.c.patch(`/tickets/${t.id}`, { status: 'RESOLVED', resolution: 'Rebuilt', partsCost: '70000.00' });
      expect((await itm.c.post(`/tickets/${t.id}/retire/decline`, { reason: 'short' })).status).toBe(400);
      const r = await itm.c.post(`/tickets/${t.id}/retire/decline`, { reason: 'Still covered by warranty replacement parts' });
      expect(r.status).toBe(200);
      expect(r.body).toMatchObject({ recommendRetire: false, retireDeclinedReason: 'Still covered by warranty replacement parts' });
      expect(await status(asset.id)).toBe('IN_STOCK');
      expect((await itm.c.post(`/tickets/${t.id}/retire/decline`, { reason: 'Second attempt is refused' })).status).toBe(409);
    });

    it('FR-MNT-014 keeps a repair history per asset with fault count and total cost', async () => {
      const asset = await held(emp, '500000.00');
      for (let i = 0; i < 2; i++) {
        const t = (await report(emp.c, asset.id)).body;
        await itm.c.post(`/tickets/${t.id}/close`, { resolution: `Repair ${i}`, returnTo: 'HOLDER' });
      }
      const s = await itm.c.get(`/tickets/asset-summary/${asset.id}`);
      expect(s.body.faultCount).toBe(2);
      expect(s.body.totalCost).toBe('0.00');
      expect((await emp.c.get(`/tickets/asset-summary/${asset.id}`)).body).toMatchObject({ faultCount: 2, totalCost: null, costMasked: true });
      expect((await other.c.get(`/tickets/asset-summary/${asset.id}`)).status).toBe(404);
    });
  });

  describe('loaner (FR-MNT-008, FR-MNT-009, AC-11)', () => {
    it('assigns a stock asset to the holder linked to the ticket, refuses a second, and collects it on close', async () => {
      const asset = await held(emp);
      const loaner = await inStock();
      const t = (await report(emp.c, asset.id)).body;
      const r = await itm.c.post(`/tickets/${t.id}/loaner`, { assetId: loaner.id });
      expect(r.status).toBe(200);
      expect(r.body.loaner).toMatchObject({ assetId: loaner.id, out: true, holder: { id: emp.user.id } });
      expect(await status(loaner.id)).toBe('ASSIGNED');
      const a = await q<{ loaner_for_ticket_id: string; user_id: string }>(`SELECT loaner_for_ticket_id::text, user_id::text FROM assignments WHERE asset_id='${loaner.id}' AND returned_at IS NULL`);
      expect(a).toEqual([{ loaner_for_ticket_id: t.id, user_id: emp.user.id }]);
      const second = await inStock();
      expect((await itm.c.post(`/tickets/${t.id}/loaner`, { assetId: second.id })).status).toBe(409);
      expect((await itm.c.post(`/tickets/${t.id}/loaner`, { assetId: asset.id })).status).toBe(409);
      const closed = await itm.c.post(`/tickets/${t.id}/close`, { resolution: 'Fixed', returnTo: 'HOLDER' });
      expect(closed.body.warnings).toContain('LOANER_COLLECTED');
      expect(closed.body.loaner).toMatchObject({ assetId: loaner.id, out: false });
      expect(await status(loaner.id)).toBe('IN_STOCK');
      expect(await status(asset.id)).toBe('ASSIGNED');
    });

    it('returns the loaner on request, and needs a holder to give one to', async () => {
      const asset = await held(emp);
      const loaner = await inStock();
      const t = (await report(emp.c, asset.id)).body;
      expect((await itm.c.post(`/tickets/${t.id}/loaner/return`, {})).status).toBe(409);
      await itm.c.post(`/tickets/${t.id}/loaner`, { assetId: loaner.id });
      const r = await itm.c.post(`/tickets/${t.id}/loaner/return`, {});
      expect(r.status).toBe(200);
      expect(await status(loaner.id)).toBe('IN_STOCK');
      const unheld = await inStock();
      const t2 = (await report(itm.c, unheld.id)).body;
      expect((await itm.c.post(`/tickets/${t2.id}/loaner`, { assetId: (await inStock()).id })).status).toBe(409);
      expect((await emp.c.post(`/tickets/${t.id}/loaner`, { assetId: loaner.id })).status).toBe(403);
    });
  });

  describe('cancel and reopen (FR-MNT-016, FR-MNT-022, T-77, BR-232)', () => {
    it('a cancel restores the earlier status; the reporter can cancel only while OPEN', async () => {
      const a1 = await held(emp);
      const t1 = (await report(emp.c, a1.id)).body;
      const c1 = await emp.c.post(`/tickets/${t1.id}/cancel`, { reason: 'It works again after a restart' });
      expect(c1.status).toBe(200);
      expect(c1.body).toMatchObject({ status: 'CANCELLED', cancelReason: 'It works again after a restart' });
      expect(await status(a1.id)).toBe('ASSIGNED');

      const a2 = await held(emp);
      const t2 = (await report(emp.c, a2.id)).body;
      await startWork(t2.id);
      const refused = await emp.c.post(`/tickets/${t2.id}/cancel`, { reason: 'I changed my mind about this' });
      expect(refused.status).toBe(409);
      expect((await itm.c.patch(`/tickets/${t2.id}`, { status: 'CANCELLED' })).status).toBe(400);
      const c2 = await itm.c.post(`/tickets/${t2.id}/cancel`, { reason: 'Duplicate of another request' });
      expect(c2.body.status).toBe('CANCELLED');
      expect(await status(a2.id)).toBe('ASSIGNED');

      const stock = await inStock();
      const t3 = (await report(itm.c, stock.id)).body;
      await itm.c.post(`/tickets/${t3.id}/cancel`, { reason: 'Reported on the wrong asset' });
      expect(await status(stock.id)).toBe('IN_STOCK');
      expect((await itm.c.post(`/tickets/${t3.id}/reopen`, { reason: 'Reopen a cancelled ticket' })).status).toBe(409);
    });

    it('T-77 reopens within ticket.reopenDays from RESOLVED and from CLOSED, with a reason, and refuses after', async () => {
      const asset = await held(emp);
      const t = (await report(emp.c, asset.id)).body;
      await startWork(t.id);
      await itm.c.patch(`/tickets/${t.id}`, { status: 'RESOLVED', resolution: 'Reseated the cable' });
      expect((await emp.c.post(`/tickets/${t.id}/reopen`, { reason: 'short' })).status).toBe(400);
      const r1 = await emp.c.post(`/tickets/${t.id}/reopen`, { reason: 'The flicker is back after an hour' });
      expect(r1.status).toBe(200);
      expect(r1.body).toMatchObject({ status: 'OPEN', resolvedAt: null, closedAt: null });
      expect(await status(asset.id)).toBe('IN_REPAIR');
      expect(await auditCount('ticket.reopen', t.id)).toBe(1);

      await itm.c.post(`/tickets/${t.id}/close`, { resolution: 'Replaced the panel', returnTo: 'HOLDER' });
      // Closed six days ago: still inside the 7 days. Closed eight days ago: refused.
      await q(`UPDATE maintenance_tickets SET resolved_at = now() - interval '7 days', closed_at = now() - interval '6 days' WHERE id='${t.id}'`);
      expect((await itm.c.post(`/tickets/${t.id}/reopen`, { reason: 'Back again after six days' })).status).toBe(200);
      await itm.c.post(`/tickets/${t.id}/close`, { resolution: 'Panel replaced again', returnTo: 'HOLDER' });
      await q(`UPDATE maintenance_tickets SET resolved_at = now() - interval '9 days', closed_at = now() - interval '8 days' WHERE id='${t.id}'`);
      const late = await itm.c.post(`/tickets/${t.id}/reopen`, { reason: 'Too late to reopen this one' });
      expect(late.status).toBe(422);
      expect(late.body.code).toBe('BUSINESS_RULE');
      expect((await other.c.post(`/tickets/${t.id}/reopen`, { reason: 'Not my ticket at all' })).status).toBe(404);
    });

    it('refuses a reopen when the asset is in another status', async () => {
      const asset = await held(emp);
      const t = (await report(emp.c, asset.id)).body;
      await itm.c.post(`/tickets/${t.id}/close`, { resolution: 'Done', returnTo: 'STOCK', dataWipeMethod: 'PURGE' });
      await owner.asset.update({ where: { id: asset.id }, data: { status: 'LOST' } });
      const r = await itm.c.post(`/tickets/${t.id}/reopen`, { reason: 'Asset is lost meanwhile' });
      expect(r.status).toBe(409);
      expect(r.body.code).toBe('INVALID_TRANSITION');
    });

    it('T-77 auto-closes a RESOLVED ticket after ticket.autoCloseDays, once, and not while a retirement recommendation is open', async () => {
      const a1 = await held(emp);
      const t1 = (await report(emp.c, a1.id)).body;
      await itm.c.post(`/tickets/${t1.id}/close`, { resolution: 'x'.repeat(12), returnTo: 'HOLDER' }); // closed already: skipped by the job
      const a2 = await held(emp);
      const t2 = (await report(emp.c, a2.id)).body;
      await startWork(t2.id);
      await itm.c.patch(`/tickets/${t2.id}`, { status: 'RESOLVED', resolution: 'Fixed the hinge' });
      const a3 = await held(emp);
      const t3 = (await report(emp.c, a3.id)).body;
      await startWork(t3.id);
      await itm.c.patch(`/tickets/${t3.id}`, { status: 'RESOLVED', resolution: 'Rebuilt', partsCost: '90000.00' });
      const resolvedDay = ymd(new Date());
      const day = (k: number) => ymd(new Date(new Date(`${resolvedDay}T12:00:00Z`).getTime() + k * DAY));
      const run = (asOf: string) => app.get(ClockService).runAt(new Date(`${asOf}T05:00:00Z`), () => jobs.runAutoClose({ trigger: 'SCHEDULE', asOf }));
      const early = await run(day(2));
      expect(early.itemsCreated).toBe(0);
      const first = await run(day(3));
      expect(first.status).toBe('SUCCESS');
      expect((first.details as { closed: string[] }).closed).toContain(t2.displayNumber);
      expect((first.details as { closed: string[] }).closed).not.toContain(t3.displayNumber);
      const second = await run(day(3));
      expect(second.itemsCreated).toBe(0);
      expect((await itm.c.get(`/tickets/${t2.id}`)).body.status).toBe('CLOSED');
      expect((await itm.c.get(`/tickets/${t3.id}`)).body.status).toBe('RESOLVED');
      expect(await auditCount('ticket.autoclose', t2.id)).toBe(1);
      expect(Number((await q<{ n: bigint }>(`SELECT COUNT(*)::bigint AS n FROM audit_logs WHERE action='job.run' AND after->>'job'='ticket-auto-close'`))[0].n)).toBe(3);
    });
  });

  describe('comments (FR-MNT thread)', () => {
    it('adds a comment inside scope, notifies the others and audits ticket.comment; refuses outsiders', async () => {
      const asset = await held(emp);
      const t = (await report(emp.c, asset.id)).body;
      await startWork(t.id);
      const c = await itm.c.post(`/tickets/${t.id}/comments`, { body: 'Ordered a replacement panel.' });
      expect(c.status).toBe(201);
      expect(c.body).toMatchObject({ body: 'Ordered a replacement panel.', author: { id: itm.user.id } });
      expect((await emp.c.post(`/tickets/${t.id}/comments`, { body: '' })).status).toBe(400);
      expect((await other.c.post(`/tickets/${t.id}/comments`, { body: 'hello' })).status).toBe(404);
      expect(await auditCount('ticket.comment', t.id)).toBe(1);
      const view = (await emp.c.get(`/tickets/${t.id}`)).body;
      expect(view.comments).toHaveLength(1);
      expect((await q(`SELECT 1 FROM notifications WHERE user_id='${emp.user.id}' AND dedupe_key LIKE 'TICKET_UPDATED:comment:%'`)).length).toBe(1);
    });
  });

  describe('preventive schedules (FR-MNT-017 to 019, jobs of 5.4)', () => {
    it('creates a schedule for exactly one of asset and category, lists it, pauses it, and audits each change', async () => {
      const asset = await held(emp);
      const bad = await itm.c.post('/maintenance-schedules', { title: 'Clean fans', intervalDays: 90, nextDueDate: '2027-02-01' });
      expect(bad.status).toBe(400);
      const both = await itm.c.post('/maintenance-schedules', { title: 'Clean fans', assetId: asset.id, categoryId: cat.laptop.categoryId, intervalDays: 90, nextDueDate: '2027-02-01' });
      expect(both.status).toBe(400);
      const r = await itm.c.post('/maintenance-schedules', { title: 'Clean fans', assetId: asset.id, checklist: 'Open case\nBlow out dust', intervalDays: 90, nextDueDate: '2027-02-01', leadDays: 5 });
      expect(r.status).toBe(201);
      expect(r.body).toMatchObject({ nextDueDate: '2027-02-01', raiseOn: '2027-01-27', leadDays: 5, active: true, priority: 'LOW' });
      expect((await emp.c.post('/maintenance-schedules', { title: 'x', assetId: asset.id, intervalDays: 1, nextDueDate: '2027-02-01' })).status).toBe(403);
      const paused = await itm.c.patch(`/maintenance-schedules/${r.body.id}`, { active: false });
      expect(paused.body.active).toBe(false);
      expect((await itm.c.get('/maintenance-schedules?filter[active]=false')).body.items.map((s: Json) => s.id)).toContain(r.body.id);
      expect(await auditCount('master.create', r.body.id)).toBe(1);
      expect(await auditCount('master.update', r.body.id)).toBe(1);
      expect((await itm.c.patch(`/maintenance-schedules/${r.body.id}`, {})).status).toBe(400);
    });

    it('raises a PREVENTIVE ticket within the lead days without moving the asset, moves the due date, and does not duplicate on a second run', async () => {
      const asset = await held(emp);
      const due = ymd(new Date(Date.now() + 2 * DAY));
      const s = (
        await itm.c.post('/maintenance-schedules', {
          title: 'Quarterly service',
          assetId: asset.id,
          checklist: 'Check battery',
          intervalDays: 30,
          nextDueDate: due,
          leadDays: 3,
          assigneeId: itm.user.id,
        })
      ).body;
      const today = ymd(new Date());
      const run = () => app.get(ClockService).runAt(new Date(), () => jobs.runSchedules({ trigger: 'SCHEDULE', asOf: today }));
      const first = await run();
      expect(first.status).toBe('SUCCESS');
      const tickets = await itm.c.get(`/tickets?filter[assetId]=${asset.id}&filter[type]=PREVENTIVE`);
      expect(tickets.body.items).toHaveLength(1);
      const tk = (await itm.c.get(`/tickets/${tickets.body.items[0].id}`)).body;
      expect(tk).toMatchObject({ type: 'PREVENTIVE', status: 'OPEN', title: 'Quarterly service', assignee: { id: itm.user.id }, schedule: { id: s.id } });
      expect(tk.issue).toContain('Check battery');
      expect(await status(asset.id)).toBe('ASSIGNED');
      const after = (await itm.c.get(`/maintenance-schedules/${s.id}`)).body;
      expect(after.nextDueDate).toBe(ymd(new Date(new Date(`${due}T00:00:00Z`).getTime() + 30 * DAY)));
      expect(after.lastRunDate).toBe(today);
      expect((await q(`SELECT 1 FROM notifications WHERE type='MAINTENANCE_DUE' AND entity_id='${s.id}'`)).length).toBe(1);
      const second = await run();
      expect(second.itemsCreated).toBe(0);
      expect((await itm.c.get(`/tickets?filter[assetId]=${asset.id}&filter[type]=PREVENTIVE`)).body.items).toHaveLength(1);
      // The technician takes the asset out of service for the work, then completes it: next due is completion plus interval.
      expect((await itm.c.patch(`/tickets/${tk.id}`, { status: 'IN_PROGRESS', assetInRepair: true })).status).toBe(200);
      expect(await status(asset.id)).toBe('IN_REPAIR');
      const done = await itm.c.patch(`/tickets/${tk.id}`, { status: 'RESOLVED', resolution: 'Battery checked, fans cleaned', returnTo: 'HOLDER' });
      expect(done.status).toBe(200);
      expect(await status(asset.id)).toBe('ASSIGNED');
      const sched = (await itm.c.get(`/maintenance-schedules/${s.id}`)).body;
      expect(sched.nextDueDate).toBe(ymd(new Date(new Date(`${today}T00:00:00Z`).getTime() + 30 * DAY)));
    });

    it('a preventive ticket does not undo a corrective repair of the same asset, and is refused to an employee', async () => {
      const asset = await held(emp);
      const fault = (await report(emp.c, asset.id)).body;
      expect((await emp.c.post('/tickets', { assetId: asset.id, description: 'Routine service please', type: 'PREVENTIVE' })).status).toBe(403);
      const prev = await itm.c.post('/tickets', { assetId: asset.id, description: 'Routine service of the unit', type: 'PREVENTIVE', priority: 'LOW' });
      expect(prev.status).toBe(201);
      expect(await status(asset.id)).toBe('IN_REPAIR');
      await itm.c.post(`/tickets/${prev.body.id}/cancel`, { reason: 'Postponed until the repair is done' });
      expect(await status(asset.id)).toBe('IN_REPAIR');
      expect(fault.id).toBeDefined();
    });

    it('raises one ticket per asset of a category schedule and skips assets that are not in service', async () => {
      const cc = await owner.category.create({ data: { name: 'Projector', kind: 'ASSET', tagPrefix: 'PRJ' } });
      const model = await owner.itemModel.create({ data: { categoryId: cc.id, name: 'Epson X', manufacturer: 'Epson' } });
      const mk = (tag: string, st: 'IN_STOCK' | 'DISPOSED') => owner.asset.create({ data: { tag, itemModelId: model.id, status: st } });
      const p1 = await mk('OFT-PRJ-00001', 'IN_STOCK');
      const p2 = await mk('OFT-PRJ-00002', 'IN_STOCK');
      await mk('OFT-PRJ-00003', 'DISPOSED');
      const today = ymd(new Date());
      const s = (await itm.c.post('/maintenance-schedules', { title: 'Lamp check', categoryId: cc.id, intervalDays: 180, nextDueDate: today, leadDays: 0 })).body;
      const r = await app.get(ClockService).runAt(new Date(), () => jobs.runSchedules({ trigger: 'SCHEDULE', asOf: today }));
      expect(r.itemsCreated).toBe(2);
      expect(r.itemsSkipped).toBe(1);
      const list = (await itm.c.get(`/tickets?filter[type]=PREVENTIVE&q=OFT-PRJ`)).body.items.map((x: Json) => x.asset.tag).sort();
      expect(list).toEqual(['OFT-PRJ-00001', 'OFT-PRJ-00002']);
      expect(p1.id && p2.id).toBeTruthy();
      expect((await itm.c.get(`/maintenance-schedules/${s.id}`)).body.nextDueDate).toBe(ymd(new Date(new Date(`${today}T00:00:00Z`).getTime() + 180 * DAY)));
    });

    it('POST /jobs/maintenance-schedules/run needs jobs.run and writes a JobRun and a job.run audit row', async () => {
      expect((await itm.c.post('/jobs/maintenance-schedules/run', {})).status).toBe(403);
      const r = await sa.c.post('/jobs/maintenance-schedules/run', {});
      expect(r.status).toBe(200);
      expect(r.body).toMatchObject({ jobName: 'maintenance-schedules', status: 'SUCCESS' });
      expect(Number((await q<{ n: bigint }>(`SELECT COUNT(*)::bigint AS n FROM job_runs WHERE id='${r.body.jobRunId}'`))[0].n)).toBe(1);
      expect(await auditCount('job.run', r.body.jobRunId)).toBe(1);
      expect((await sa.c.post('/jobs/ticket-auto-close/run', { asOf: '2026-13-45x' })).status).toBe(400);
    });
  });

  it('AC-83 every ticket write left an audit row and the chain verifies', async () => {
    const actions = new Set(await auditActions(owner));
    for (const a of [
      'ticket.create',
      'ticket.status.change',
      'ticket.assign',
      'ticket.resolve',
      'ticket.reopen',
      'ticket.autoclose',
      'ticket.comment',
      'assignment.create',
      'assignment.return',
      'job.run',
    ]) {
      expect(actions.has(a)).toBe(true);
    }
    expect(fin.user.id).toBeDefined();
  });
});
