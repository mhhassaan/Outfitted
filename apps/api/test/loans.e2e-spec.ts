import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { ClsService } from 'nestjs-cls';
import { AuditService } from '../src/audit/audit.service';
import { ClockService } from '../src/common/clock.service';
import { RequestContext } from '../src/common/request-context.service';
import { addWorkingDays, companyDay } from '../src/loans/loan-math';
import { LoanJobsService } from '../src/loans/loan-jobs.service';
import { LoansService } from '../src/loans/loans.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { ownerClient } from './helpers';
import { Person, createRbacApp, freshRbacWorld, person } from './rbac-helpers';
import { setSetting } from './requests-helpers';

type Json = Record<string, any>;

/** Pool loans and reservations (SRS 3.5, 4.5.4, 7.3; T-14, T-56, AC-55). */
describe('pool loans and reservations (integration)', () => {
  let app: INestApplication;
  let owner: PrismaClient;
  let roles: Record<string, string>;
  let itm: Person, sa: Person, boss: Person;
  const emp: Person[] = [];
  let modelA: string;
  let modelB: string;
  let plainModel: string;
  let queueModel: string;
  let seq = 0;

  const clock = () => app.get(ClockService);
  const q = async <T = Json>(sql: string): Promise<T[]> => owner.$queryRawUnsafe<T[]>(sql);
  const auditCount = async (action: string, entityId?: string) =>
    Number((await q<{ n: bigint }>(`SELECT COUNT(*)::bigint AS n FROM audit_logs WHERE action = '${action}'${entityId ? ` AND entity_id = '${entityId}'` : ''}`))[0].n);
  const notes = (userId: string, type: string) => owner.notification.findMany({ where: { userId, type: type as never }, orderBy: { createdAt: 'asc' } });
  const asset = async (id: string) => owner.asset.findUniqueOrThrow({ where: { id } });
  const asIt = <T>(fn: () => Promise<T>): Promise<T> =>
    app.get(ClsService).run(async () => {
      app.get(RequestContext).setActor({ type: 'USER', id: itm.user.id, name: 'Ivy IT' });
      return fn();
    });
  const itPrincipal = () => ({ userId: itm.user.id, name: 'Ivy IT', sessionId: null, permissions: new Set(['loans.manage', 'assets.read', 'requests.create']), roleCodes: ['IT_ASSET_MANAGER'] });

  /** A pool asset of a model, IN_STOCK. */
  const poolAsset = async (itemModelId: string, extra: Json = {}) => {
    seq += 1;
    return owner.asset.create({ data: { tag: `OFT-LAP-${String(seq).padStart(5, '0')}`, itemModelId, status: 'IN_STOCK', isLoanPool: true, serial: `SN-L-${seq}`, condition: 'GOOD', ...extra } });
  };
  const checkout = (assetId: string, borrowerId: string, extra: Json = {}) => itm.c.post('/loans/checkout', { assetId, borrowerId, conditionOut: 'GOOD', ...extra });
  let nextB = 8;
  /** A person with no loan yet (BR-035 allows one active loan each). */
  const fresh = () => emp[nextB++];
  const wipeBody = { conditionIn: 'GOOD', dataWipeMethod: 'CLEAR' };

  beforeAll(async () => {
    ({ app } = await createRbacApp());
    owner = ownerClient();
    roles = await freshRbacWorld(app);
    itm = await person(app, owner, roles, ['IT_ASSET_MANAGER'], 'Ivy IT');
    sa = await person(app, owner, roles, ['SYSTEM_ADMIN'], 'Sysadmin');
    boss = await person(app, owner, roles, ['MANAGER'], 'Mona Manager');
    const finance = await person(app, owner, roles, ['FINANCE'], 'Finance Head');
    await setSetting(app, 'approver.financeHead', finance.user.id);
    await setSetting(app, 'approver.fallback', finance.user.id);
    for (let i = 0; i < 20; i++) emp.push(await person(app, owner, roles, ['EMPLOYEE'], `Emp ${i}`));
    await person(app, owner, roles, ['ADMIN_STORE'], 'Sam Store');
    await owner.user.update({ where: { id: emp[0].user.id }, data: { managerId: boss.user.id } });
    const lap = await owner.category.create({ data: { name: 'Laptop', kind: 'ASSET', tagPrefix: 'LAP', isLoanPoolEligible: true, requiresDataWipe: true } });
    const plain = await owner.category.create({ data: { name: 'Projector', kind: 'ASSET', tagPrefix: 'PRJ', isLoanPoolEligible: true } });
    modelA = (await owner.itemModel.create({ data: { categoryId: lap.id, name: 'ThinkPad T14', manufacturer: 'Lenovo', isLoanPoolModel: true } })).id;
    modelB = (await owner.itemModel.create({ data: { categoryId: lap.id, name: 'Latitude 5440', manufacturer: 'Dell', isLoanPoolModel: true } })).id;
    queueModel = (await owner.itemModel.create({ data: { categoryId: plain.id, name: 'Projector P2', manufacturer: 'BenQ' } })).id;
    plainModel = (await owner.itemModel.create({ data: { categoryId: plain.id, name: 'Projector P1', manufacturer: 'Epson' } })).id;
  });

  afterAll(async () => {
    clock().unfreeze();
    await app.get(AuditService).flushDenied();
    await app.get(PrismaService).$disconnect();
    await owner.$disconnect();
    await app.close();
  });

  // ---- checkout --------------------------------------------------------------------------------------------------

  describe('checkout (FR-ASG-010, 4.6.1, BR-029, BR-035, BR-036)', () => {
    it('creates an ACTIVE loan due in the loan period and puts the asset ON_LOAN', async () => {
      const a = await poolAsset(modelA);
      const r = await checkout(a.id, emp[1].user.id, { note: 'Client workshop' });
      expect(r.status).toBe(201);
      const weekend = ['SAT', 'SUN'];
      expect(r.body.status).toBe('ACTIVE');
      expect(r.body.dueAt).toBe(addWorkingDays(companyDay(new Date()), 5, { weekend, holidays: [] }));
      expect(r.body.conditionOut).toBe('GOOD');
      const after = await asset(a.id);
      expect(after.status).toBe('ON_LOAN');
      expect(after.currentHolderId).toBe(emp[1].user.id);
      expect(await auditCount('loan.checkout', r.body.id)).toBe(1);
      expect((await owner.assetHistory.count({ where: { assetId: a.id, refType: 'loan', refId: r.body.id } })) >= 2).toBe(true);
      expect((await notes(emp[1].user.id, 'ASSET_ASSIGNED')).length).toBe(1);
    });

    it('refuses a double checkout with 409 and a second live loan on the same asset', async () => {
      const a = await poolAsset(modelA);
      const first = await checkout(a.id, emp[2].user.id);
      expect(first.status).toBe(201);
      const again = await checkout(a.id, emp[3].user.id);
      expect(again.status).toBe(409);
      expect(again.body.code).toBe('CONFLICT');
      expect(await owner.loan.count({ where: { assetId: a.id } })).toBe(1);
    });

    it('refuses an asset that is not in the pool, and an assignment of a loaned asset', async () => {
      const normal = await owner.asset.create({ data: { tag: 'OFT-NPL-00001', itemModelId: modelA, status: 'IN_STOCK', serial: 'SN-NP-1' } });
      const r = await checkout(normal.id, emp[4].user.id);
      expect(r.status).toBe(422);
      expect(r.body.code).toBe('BUSINESS_RULE');
      const loaned = await owner.loan.findFirstOrThrow({ where: { status: 'ACTIVE' } });
      const asg = await itm.c.post(`/assets/${loaned.assetId}/assign`, { userId: emp[4].user.id, conditionOut: 'GOOD' });
      expect(asg.status).toBe(409);
    });

    it('refuses an asset with a pending disposal with DISPOSAL_PENDING and writes loan.checkout.denied', async () => {
      const a = await poolAsset(modelA);
      const disposal = await owner.disposal.create({ data: { assetId: a.id, method: 'SCRAP', reason: 'Test: end of life', proposedById: emp[0].user.id } });
      await owner.asset.update({ where: { id: a.id }, data: { disposalPending: true, pendingDisposalId: disposal.id } });
      const r = await checkout(a.id, emp[4].user.id);
      expect(r.status).toBe(409);
      expect(r.body.code).toBe('DISPOSAL_PENDING');
      await app.get(AuditService).flushDenied();
      expect(await auditCount('loan.checkout.denied', a.id)).toBeGreaterThanOrEqual(1);
      expect((await asset(a.id)).status).toBe('IN_STOCK');
    });

    it('allows one active loan per person (BR-035)', async () => {
      const a = await poolAsset(modelA);
      const b = await poolAsset(modelA);
      expect((await checkout(a.id, emp[5].user.id)).status).toBe(201);
      const r = await checkout(b.id, emp[5].user.id);
      expect(r.status).toBe(422);
      expect(r.body.details.rule ?? r.body.message).toBeTruthy();
    });

    it('limits the due date to twice the loan period and refuses a past date', async () => {
      const a = await poolAsset(modelA);
      expect((await checkout(a.id, emp[6].user.id, { dueAt: '2020-01-01' })).status).toBe(400);
      expect((await checkout(a.id, emp[6].user.id, { dueAt: '2099-01-01' })).status).toBe(400);
    });
  });

  // ---- extend ----------------------------------------------------------------------------------------------------

  describe('extension (FR-ASG-011, 012, BR-031)', () => {
    it('extends once, then refuses the second extension with 409; the borrower may extend, others see 404', async () => {
      const a = await poolAsset(modelB);
      const loan = (await checkout(a.id, emp[7].user.id)).body;
      expect((await emp[6].c.post(`/loans/${loan.id}/extend`, { reason: 'Not my loan at all' })).status).toBe(404);
      const r = await emp[7].c.post(`/loans/${loan.id}/extend`, { reason: 'Need it for the audit week' });
      expect(r.status).toBe(200);
      expect(r.body.status).toBe('EXTENDED');
      expect(r.body.extensionCount).toBe(1);
      expect(r.body.dueAt).toBe(addWorkingDays(loan.dueAt, 5, { weekend: ['SAT', 'SUN'], holidays: [] }));
      const second = await itm.c.post(`/loans/${loan.id}/extend`, { reason: 'One more week please' });
      expect(second.status).toBe(409);
      expect(await auditCount('loan.extend', loan.id)).toBe(1);
    });

    it('refuses an extension while another reservation waits for the model (422)', async () => {
      const a = await poolAsset(modelB);
      const loan = (await checkout(a.id, emp[0].user.id)).body;
      await owner.loanReservation.create({ data: { userId: emp[1].user.id, itemModelId: modelB } });
      const r = await itm.c.post(`/loans/${loan.id}/extend`, { reason: 'Need it a bit longer' });
      expect(r.status).toBe(422);
      await owner.loanReservation.deleteMany({ where: { userId: emp[1].user.id, itemModelId: modelB } });
    });
  });

  // ---- return and wipe -------------------------------------------------------------------------------------------

  describe('return (FR-ASG-016, BR-042, BR-043, BR-216)', () => {
    it('needs the wipe record for a wipe category, then returns the asset to stock', async () => {
      const a = await poolAsset(modelA);
      const loan = (await checkout(a.id, fresh().user.id)).body;
      const no = await itm.c.post(`/loans/${loan.id}/return`, { conditionIn: 'GOOD' });
      expect(no.status).toBe(422);
      expect(no.body.details.needsWipe).toBe(true);
      const ok = await itm.c.post(`/loans/${loan.id}/return`, { ...wipeBody, note: 'Re-imaged' });
      expect(ok.status).toBe(200);
      expect(ok.body.status).toBe('RETURNED');
      expect(ok.body.dataWipeMethod).toBe('CLEAR');
      const after = await asset(a.id);
      expect(after.status).toBe('IN_STOCK');
      expect(after.currentHolderId).toBeNull();
      expect(await auditCount('loan.return', loan.id)).toBe(1);
      expect((await itm.c.post(`/loans/${loan.id}/return`, wipeBody)).status).toBe(409);
    });

    it('a damaged return goes to repair with a ticket and the wipe may follow; the next checkout waits for the record', async () => {
      const a = await poolAsset(modelB);
      const loan = (await checkout(a.id, emp[3].user.id)).body;
      const r = await itm.c.post(`/loans/${loan.id}/return`, { conditionIn: 'DAMAGED', lineStatus: 'RETURNED_DAMAGED', note: 'Cracked screen' });
      expect(r.status).toBe(200);
      expect(r.body.assetStatus).toBe('IN_REPAIR');
      expect(r.body.maintenanceTicket.number).toBeGreaterThan(0);
      expect((await asset(a.id)).status).toBe('IN_REPAIR');
      const wipe = await itm.c.post(`/loans/${loan.id}/wipe`, { dataWipeMethod: 'PURGE' });
      expect(wipe.status).toBe(200);
      expect(wipe.body.dataWipeMethod).toBe('PURGE');
      expect(await auditCount('loan.wipe', loan.id)).toBe(1);
    });

    it('a plain category needs no wipe', async () => {
      const a = await poolAsset(plainModel);
      const loan = (await checkout(a.id, emp[3].user.id)).body;
      const r = await itm.c.post(`/loans/${loan.id}/return`, { conditionIn: 'GOOD' });
      expect(r.status).toBe(200);
      expect((await asset(a.id)).status).toBe('IN_STOCK');
    });
  });

  // ---- reservations ----------------------------------------------------------------------------------------------

  describe('reservation queue (FR-ASG-013 to 015, BR-032 to BR-034)', () => {
    let held: string;
    let loanOut: Json;
    let q1: Person;
    let q2: Person;
    const R: Json = {};

    it('queues first come first served only when no pool asset of the model is free', async () => {
      const a = await poolAsset(queueModel);
      held = a.id;
      // a free asset: queuing is refused
      const free = await fresh().c.post('/loan-reservations', { itemModelId: queueModel });
      expect(free.status).toBe(409);
      loanOut = (await checkout(a.id, fresh().user.id)).body;
      expect(loanOut.id).toBeTruthy();
      q1 = fresh();
      q2 = fresh();
      const r1 = await q1.c.post('/loan-reservations', { itemModelId: queueModel, note: 'Board meeting' });
      expect(r1.status).toBe(201);
      expect(r1.body.status).toBe('WAITING');
      expect(r1.body.queuePosition).toBe(1);
      R.first = r1.body;
      const r2 = await q2.c.post('/loan-reservations', { itemModelId: queueModel });
      expect(r2.body.queuePosition).toBe(2);
      R.second = r2.body;
      expect((await q1.c.post('/loan-reservations', { itemModelId: queueModel })).status).toBe(409);
      expect(await auditCount('loan.reservation.create')).toBeGreaterThanOrEqual(2);
      const mine = await q1.c.get('/loan-reservations');
      expect(mine.body.items.map((x: Json) => x.id)).toEqual([R.first.id]);
      const all = await itm.c.get(`/loan-reservations?filter[itemModelId]=${queueModel}`);
      expect(all.body.items).toHaveLength(2);
    });

    it('offers a returned asset to the first in the queue and holds it as a RESERVED loan', async () => {
      const ret = await itm.c.post(`/loans/${loanOut.id}/return`, { conditionIn: 'GOOD' });
      expect(ret.status).toBe(200);
      expect(ret.body.offeredReservations).toHaveLength(1);
      const res = await owner.loanReservation.findUniqueOrThrow({ where: { id: R.first.id } });
      expect(res.status).toBe('OFFERED');
      expect(res.expiresAt!.getTime()).toBeGreaterThan(Date.now());
      const hold = await owner.loan.findFirstOrThrow({ where: { reservationId: R.first.id } });
      expect(hold.status).toBe('RESERVED');
      expect(hold.dueAt).toBeNull();
      expect(hold.borrowerId).toBe(q1.user.id);
      expect((await asset(held)).status).toBe('IN_STOCK');
      expect((await notes(q1.user.id, 'RESERVATION_AVAILABLE')).length).toBe(1);
      expect(await auditCount('loan.reservation.offer', R.first.id)).toBe(1);
      // somebody else cannot take the held asset
      const other = await checkout(held, emp[0].user.id);
      expect(other.status).toBe(409);
      const queue = await q2.c.get('/loan-reservations');
      expect(queue.body.items[0].queuePosition).toBe(1);
    });

    it('collecting the held asset activates the loan and fulfils the reservation', async () => {
      const r = await itm.c.post(`/loan-reservations/${R.first.id}/fulfil`, { assetId: held });
      expect(r.status).toBe(200);
      expect(r.body.status).toBe('ACTIVE');
      expect(r.body.dueAt).toBeTruthy();
      expect((await owner.loanReservation.findUniqueOrThrow({ where: { id: R.first.id } })).status).toBe('FULFILLED');
      expect((await asset(held)).status).toBe('ON_LOAN');
      expect(await auditCount('loan.reservation.fulfil', R.first.id)).toBe(1);
    });

    it('an unclaimed hold expires: loan CANCELLED, reservation EXPIRED, the next person is offered the asset', async () => {
      const loan = await owner.loan.findFirstOrThrow({ where: { assetId: held, status: 'ACTIVE' } });
      expect((await itm.c.post(`/loans/${loan.id}/return`, { conditionIn: 'GOOD' })).status).toBe(200);
      const offered = await owner.loanReservation.findUniqueOrThrow({ where: { id: R.second.id } });
      expect(offered.status).toBe('OFFERED');
      const later = new Date(offered.expiresAt!.getTime() + 3600_000);
      const jobs = app.get(LoanJobsService);
      const run = await asIt(() => clock().runAt(later, () => jobs.runReservationExpiry({ trigger: 'SCHEDULE', asOf: companyDay(later) })));
      expect(run.status).toBe('SUCCESS');
      expect(run.itemsProcessed).toBe(1);
      const after = await owner.loanReservation.findUniqueOrThrow({ where: { id: R.second.id } });
      expect(after.status).toBe('EXPIRED');
      expect((await owner.loan.findFirstOrThrow({ where: { reservationId: R.second.id } })).status).toBe('CANCELLED');
      expect((await asset(held)).status).toBe('IN_STOCK');
      expect(await auditCount('loan.reservation.expire', R.second.id)).toBe(1);
      const again = await asIt(() => clock().runAt(later, () => jobs.runReservationExpiry({ trigger: 'SCHEDULE', asOf: companyDay(later) })));
      expect(again.itemsProcessed).toBe(0);
    });

    it('cancel: the owner or IT; 404 for someone else; a cancelled hold goes to the next person', async () => {
      const a = await poolAsset(modelB);
      const [borrower, owner1, owner2, stranger] = [fresh(), fresh(), fresh(), fresh()];
      const loan = (await checkout(a.id, borrower.user.id)).body;
      const mine = await owner1.c.post('/loan-reservations', { itemModelId: modelB });
      expect(mine.status).toBe(201);
      const other = await owner2.c.post('/loan-reservations', { itemModelId: modelB });
      expect((await stranger.c.del(`/loan-reservations/${mine.body.id}`)).status).toBe(404);
      await itm.c.post(`/loans/${loan.id}/return`, wipeBody);
      expect((await owner.loanReservation.findUniqueOrThrow({ where: { id: mine.body.id } })).status).toBe('OFFERED');
      const del = await owner1.c.del(`/loan-reservations/${mine.body.id}`);
      expect(del.status).toBe(204);
      expect((await owner.loanReservation.findUniqueOrThrow({ where: { id: mine.body.id } })).status).toBe('CANCELLED');
      expect((await owner.loanReservation.findUniqueOrThrow({ where: { id: other.body.id } })).status).toBe('OFFERED');
      expect(await auditCount('loan.reservation.cancel', mine.body.id)).toBe(1);
    });

    it('the calendar shows free items per day and the queue', async () => {
      const r = await itm.c.get(`/loan-reservations/calendar?itemModelId=${modelB}`);
      expect(r.status).toBe(200);
      expect(r.body.days.length).toBe(28);
      expect(r.body.days[0]).toEqual(expect.objectContaining({ activeLoans: expect.any(Number), heldReservations: expect.any(Number), free: expect.any(Number) }));
      expect(Array.isArray(r.body.queue)).toBe(true);
      expect((await itm.c.get('/loan-reservations/calendar')).status).toBe(400);
    });
  });

  // ---- ladder ----------------------------------------------------------------------------------------------------

  describe('overdue ladder in working days (FR-ASG-017, 018, BR-037 to BR-040, T-14, T-56, AC-55)', () => {
    let loanId: string;
    let assetId: string;
    let borrower: Person;
    // Monday 2026-11-02 is the checkout day; a holiday on Wed 2026-11-11 shifts the ladder by a day.
    const checkoutDay = new Date('2026-11-02T05:00:00Z');
    const jobs = () => app.get(LoanJobsService);
    const runOn = (day: string) => asIt(() => jobs().runLadder({ trigger: 'SCHEDULE', asOf: day }));

    beforeAll(async () => {
      await setSetting(app, 'calendar.holidays', ['2026-11-11']);
      borrower = emp[0];
      // the borrower already returned everything: a clean slate
      await owner.loan.updateMany({ where: { borrowerId: borrower.user.id, status: { in: ['ACTIVE', 'EXTENDED', 'OVERDUE'] } }, data: { status: 'CANCELLED', dueAt: null, conditionOut: null } });
      const a = await poolAsset(modelA);
      assetId = a.id;
      const loan = await asIt(() => clock().runAt(checkoutDay, () => app.get(LoansService).checkout({ assetId, borrowerId: borrower.user.id, conditionOut: 'GOOD' }, itPrincipal() as never)));
      loanId = loan.id;
    });

    it('is due on 2026-11-09 (5 working days) and a LOAN_DUE reminder goes out the working day before', async () => {
      expect((await owner.loan.findUniqueOrThrow({ where: { id: loanId } })).dueAt!.toISOString().slice(0, 10)).toBe('2026-11-09');
      const r = await runOn('2026-11-06');
      expect(r.status).toBe('SUCCESS');
      expect((await notes(borrower.user.id, 'LOAN_DUE')).length).toBe(1);
      const again = await runOn('2026-11-06');
      expect(again.itemsCreated).toBe(0);
      expect((await notes(borrower.user.id, 'LOAN_DUE')).length).toBe(1);
    });

    it('marks it OVERDUE and notifies the borrower at +1 working day, the manager at +3, Admin at +7', async () => {
      await runOn('2026-11-09');
      expect((await owner.loan.findUniqueOrThrow({ where: { id: loanId } })).status).toBe('ACTIVE');
      await runOn('2026-11-10'); // +1
      let l = await owner.loan.findUniqueOrThrow({ where: { id: loanId } });
      expect(l.status).toBe('OVERDUE');
      expect(l.overdueStage).toBe(1);
      expect((await notes(borrower.user.id, 'LOAN_OVERDUE')).length).toBe(1);
      await runOn('2026-11-12'); // 11th is a holiday: +2, nothing new
      expect((await owner.loan.findUniqueOrThrow({ where: { id: loanId } })).overdueStage).toBe(1);
      await runOn('2026-11-13'); // +3
      l = await owner.loan.findUniqueOrThrow({ where: { id: loanId } });
      expect(l.overdueStage).toBe(3);
      expect((await notes(boss.user.id, 'LOAN_OVERDUE_MANAGER')).length).toBe(1);
      await runOn('2026-11-17'); // Mon 16 = +4, Tue 17 = +5 ... Tue 17 is +5, nothing new
      expect((await owner.loan.findUniqueOrThrow({ where: { id: loanId } })).overdueStage).toBe(3);
      await runOn('2026-11-19'); // +7
      expect((await owner.loan.findUniqueOrThrow({ where: { id: loanId } })).overdueStage).toBe(7);
      const admins = await owner.notification.count({ where: { type: 'LOAN_OVERDUE_ADMIN', entityId: loanId } });
      expect(admins).toBeGreaterThanOrEqual(1);
    });

    it('at +14 flags the loan for loss review, tells IT and leaves the asset ON_LOAN; a second run changes nothing', async () => {
      const first = await runOn('2026-12-01'); // +14
      expect(first.status).toBe('SUCCESS');
      const l = await owner.loan.findUniqueOrThrow({ where: { id: loanId } });
      expect(l.status).toBe('LOST');
      expect(l.overdueStage).toBe(14);
      expect(l.lostConfirmedAt).toBeNull();
      const a = await asset(assetId);
      expect(a.status).toBe('ON_LOAN');
      expect(a.lossReviewPending).toBe(true);
      expect((await notes(itm.user.id, 'LOAN_LOST_REVIEW')).length).toBe(1);
      const rows = await auditCount('loan.overdue', loanId);
      const second = await runOn('2026-12-01');
      expect(second.itemsCreated).toBe(0);
      expect(await auditCount('loan.overdue', loanId)).toBe(rows);
      expect((await notes(itm.user.id, 'LOAN_LOST_REVIEW')).length).toBe(1);
      expect((await owner.loan.findUniqueOrThrow({ where: { id: loanId } })).status).toBe('LOST');
    });

    it('lists it in the loss review, and a borrower with a loan in review cannot reserve (BR-036)', async () => {
      const list = await itm.c.get('/loans?filter[lossReviewPending]=true');
      expect(list.body.items.map((x: Json) => x.id)).toContain(loanId);
      expect(list.body.items.find((x: Json) => x.id === loanId).stage).toBe('LOST_REVIEW');
      const res = await borrower.c.post('/loan-reservations', { itemModelId: modelB });
      expect(res.status).toBe(422);
    });

    it('IT confirms the loss: the asset becomes LOST; resolving twice is a 409', async () => {
      const r = await itm.c.post(`/loans/${loanId}/resolve-lost`, { outcome: 'WRITE_OFF', note: 'Borrower confirmed the laptop was stolen' });
      expect(r.status).toBe(200);
      const a = await asset(assetId);
      expect(a.status).toBe('LOST');
      expect(a.lossReviewPending).toBe(false);
      expect(a.currentHolderId).toBeNull();
      const l = await owner.loan.findUniqueOrThrow({ where: { id: loanId } });
      expect(l.lostConfirmedById).toBe(itm.user.id);
      expect(l.lostConfirmedAt).not.toBeNull();
      expect(await auditCount('loan.resolve_lost', loanId)).toBe(1);
      expect((await itm.c.post(`/loans/${loanId}/resolve-lost`, { outcome: 'WRITE_OFF', note: 'Loss review was already completed' })).status).toBe(409);
    });

    it('found: the loan is RETURNED and the asset back in stock', async () => {
      await owner.loan.updateMany({ where: { borrowerId: emp[1].user.id, status: { in: ['ACTIVE', 'EXTENDED'] } }, data: { status: 'CANCELLED', dueAt: null, conditionOut: null } });
      const a = await poolAsset(modelA);
      const loan = await asIt(() => clock().runAt(checkoutDay, () => app.get(LoansService).checkout({ assetId: a.id, borrowerId: emp[1].user.id, conditionOut: 'GOOD' }, itPrincipal() as never)));
      await runOn('2026-12-01');
      const flagged = await owner.loan.findUniqueOrThrow({ where: { id: loan.id } });
      expect(flagged.status).toBe('LOST');
      const r = await itm.c.post(`/loans/${loan.id}/resolve-lost`, { outcome: 'FOUND', note: 'It was in the other office' });
      expect(r.status).toBe(200);
      expect(r.body.status).toBe('RETURNED');
      const after = await asset(a.id);
      expect(after.status).toBe('IN_STOCK');
      expect(after.lossReviewPending).toBe(false);
    });

    it('report lost: LOST pending review, asset stays ON_LOAN with the flag', async () => {
      const a = await poolAsset(plainModel);
      const loan = (await checkout(a.id, emp[3].user.id)).body;
      expect((await itm.c.post(`/loans/${loan.id}/mark-lost`, { reason: 'short' })).status).toBe(400);
      const r = await itm.c.post(`/loans/${loan.id}/mark-lost`, { reason: 'Left on a train, reported by the borrower' });
      expect(r.status).toBe(200);
      expect(r.body.stage).toBe('LOST_REVIEW');
      const after = await asset(a.id);
      expect(after.status).toBe('ON_LOAN');
      expect(after.lossReviewPending).toBe(true);
      expect(await auditCount('loan.mark_lost', loan.id)).toBe(1);
    });
  });

  describe('borrower acknowledgement and reminder (BR-044)', () => {
    it('only the borrower acknowledges, once, and the reminder goes after two working days to an unacknowledged loan only', async () => {
      const [late, early] = [fresh(), fresh()];
      const day = new Date('2026-12-01T05:00:00Z'); // Tuesday
      const issue = async (borrower: Person) => {
        const a = await poolAsset(modelA);
        return asIt(() => clock().runAt(day, () => app.get(LoansService).checkout({ assetId: a.id, borrowerId: borrower.user.id, conditionOut: 'GOOD' }, itPrincipal() as never)));
      };
      const lateLoan = await issue(late);
      const earlyLoan = await issue(early);
      expect(lateLoan.needsAcknowledgement).toBe(true);

      // nobody but the borrower can acknowledge; IT gets the same answer as for a missing loan
      expect((await itm.c.post(`/loans/${lateLoan.id}/acknowledge`, { condition: 'GOOD' })).status).toBe(404);
      const ok = await early.c.post(`/loans/${earlyLoan.id}/acknowledge`, { condition: 'FAIR', note: 'Small scratch on the lid' });
      expect(ok.status).toBe(200);
      expect(ok.body).toMatchObject({ needsAcknowledgement: false, conditionSeen: 'FAIR' });
      expect(ok.body.acknowledgedAt).toBeTruthy();
      const stamp = (await early.c.post(`/loans/${earlyLoan.id}/acknowledge`, { condition: 'GOOD' })).body.acknowledgedAt;
      expect(stamp).toBe(ok.body.acknowledgedAt);
      expect(await owner.auditLog.count({ where: { entityType: 'loan', entityId: earlyLoan.id, action: 'asset.update' } })).toBe(1);
      expect((await notes(early.user.id, 'ASSET_ASSIGNED'))[0].dismissedAt).not.toBeNull();

      const runOn = (d: string) => asIt(() => app.get(LoanJobsService).runLadder({ trigger: 'SCHEDULE', asOf: d }));
      await runOn('2026-12-02'); // one working day: too early
      expect((await notes(late.user.id, 'ASSET_ASSIGNED')).length).toBe(1);
      await runOn('2026-12-03'); // two working days
      const lateNotes = await notes(late.user.id, 'ASSET_ASSIGNED');
      expect(lateNotes.map((n) => n.dedupeKey)).toContain(`LOAN_ACK_REMINDER:${lateLoan.id}`);
      expect((await owner.loan.findUniqueOrThrow({ where: { id: lateLoan.id } })).ackRemindedAt).not.toBeNull();
      await runOn('2026-12-04'); // a second run sends nothing more
      expect((await notes(late.user.id, 'ASSET_ASSIGNED')).length).toBe(lateNotes.length);
      expect((await notes(early.user.id, 'ASSET_ASSIGNED')).map((n) => n.dedupeKey)).not.toContain(`LOAN_ACK_REMINDER:${earlyLoan.id}`);

      // the waiting block lists it until acknowledged
      const waiting = await late.c.get('/me/waiting');
      expect(waiting.body.acknowledgements.some((i: Json) => i.id === lateLoan.id)).toBe(true);
      expect((await late.c.post(`/loans/${lateLoan.id}/acknowledge`, {})).status).toBe(200);
      expect((await late.c.get('/me/waiting')).body.acknowledgements.some((i: Json) => i.id === lateLoan.id)).toBe(false);
    });
  });

  // ---- jobs, scope and permissions ------------------------------------------------------------------------------

  describe('job routes, scope and permissions', () => {
    it('POST /jobs/loan-ladder/run refuses asOf and anyone without jobs.run', async () => {
      expect((await itm.c.post('/jobs/loan-ladder/run', {})).status).toBe(403);
      const withAsOf = await sa.c.post('/jobs/loan-ladder/run', { asOf: '2026-12-01' });
      expect(withAsOf.status).toBe(422);
      expect(withAsOf.body.code).toBe('ENV_NOT_ALLOWED');
      const ok = await sa.c.post('/jobs/loan-ladder/run', {});
      expect(ok.status).toBe(200);
      expect(ok.body.jobName).toBe('loan-ladder');
      expect(ok.body.status).toBe('SUCCESS');
      const run = await sa.c.post('/jobs/reservation-expiry/run', { asOf: companyDay(new Date()) });
      expect(run.status).toBe(200);
      expect(await auditCount('job.run')).toBeGreaterThan(0);
    });

    it('an employee sees only their own loans and cannot manage', async () => {
      const mine = await emp[1].c.get('/loans');
      expect(mine.status).toBe(200);
      for (const l of mine.body.items) expect(l.borrower.id).toBe(emp[1].user.id);
      const everything = await itm.c.get('/loans?pageSize=100');
      expect(everything.body.total).toBeGreaterThan(mine.body.total);
      const other = (everything.body.items as Json[]).find((l) => l.borrower.id !== emp[1].user.id)!;
      expect((await emp[1].c.get(`/loans/${other.id}`)).status).toBe(404);
      expect((await emp[1].c.post('/loans/checkout', { assetId: other.assetId, borrowerId: emp[1].user.id, conditionOut: 'GOOD' })).status).toBe(403);
      expect((await emp[1].c.get('/loans/pool')).status).toBe(200);
    });

    it('the pool summary lists free assets per model', async () => {
      const r = await itm.c.get('/loans/pool');
      expect(r.status).toBe(200);
      expect(r.body.models.length).toBeGreaterThan(0);
      expect(r.body.models[0]).toEqual(expect.objectContaining({ total: expect.any(Number), available: expect.any(Number), waiting: expect.any(Number) }));
    });

    it('my items lists the loans the user holds', async () => {
      const r = await emp[3].c.get('/my/items');
      expect(r.status).toBe(200);
      expect(Array.isArray(r.body.loans)).toBe(true);
    });

    it('the audit chain still verifies', async () => {
      const { AuditVerifier } = await import('../src/audit/audit-verifier');
      const v = await app.get(AuditVerifier).verifyChain();
      expect(v.ok).toBe(true);
    });
  });
});
