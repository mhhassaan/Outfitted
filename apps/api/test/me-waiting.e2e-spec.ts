import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { AuditService } from '../src/audit/audit.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { client } from './auth-helpers';
import { giveAsset, giveSeat } from './people-fixtures';
import { Person } from './rbac-helpers';
import { World, buildWorld, setSetting } from './requests-helpers';

type Body = Record<string, any>;
const DAY = 86_400_000;
const daysAgo = (n: number) => new Date(Date.now() - n * DAY);

describe('GET /me/waiting: what needs my action (FR-NTF-021, UI-022)', () => {
  let w: World;
  let app: INestApplication;
  let owner: PrismaClient;

  beforeAll(async () => {
    w = await buildWorld();
    app = w.app;
    owner = w.owner;
  });
  afterAll(async () => {
    await app.get(AuditService).flushDenied();
    await app.get(PrismaService).$disconnect();
    await owner.$disconnect();
    await app.close();
  });

  const waiting = async (p: Person): Promise<Body> => {
    const res = await p.c.get('/me/waiting');
    expect(res.status).toBe(200);
    return res.body;
  };
  const raise = async (who: Person): Promise<Body> => {
    const res = await who.c.post('/requests', {
      requestTypeId: w.types.NEW_ITEM,
      reason: 'Needed for the current project work',
      lines: [{ itemModelId: w.cat.headset.id, quantity: 1 }],
      submit: true,
    });
    expect(res.status).toBe(201);
    return res.body;
  };

  it('needs a signed-in user and has the documented shape', async () => {
    expect((await client(app).get('/me/waiting')).status).toBe(401);
    const body = await waiting(w.other);
    for (const k of ['approvals', 'acknowledgements', 'clearances', 'fulfilments', 'reservationOffers', 'reclaimNotices', 'vendorReturns', 'contractsEnding', 'lossReviews'])
      expect(body[k]).toEqual([]);
    expect(body).toMatchObject({ total: 0, overdueCount: 0, escalationDays: 4 });
    expect(Object.keys(body.counts).sort()).toEqual([
      'acknowledgements',
      'approvals',
      'clearances',
      'contractsEnding',
      'fulfilments',
      'lossReviews',
      'reclaimNotices',
      'reservationOffers',
      'vendorReturns',
    ]);
  });

  describe('approval steps: own, delegated, escalated', () => {
    let request: Body;
    let step: { id: string };

    beforeAll(async () => {
      request = await raise(w.emp);
      step = await owner.approval.findFirstOrThrow({ where: { subjectId: request.id, status: 'PENDING' } });
    });

    it('lists the current step for the approver with a link and age, and nobody else', async () => {
      const mine = await waiting(w.lead);
      const item = mine.approvals.find((i: Body) => i.id === step.id);
      expect(item).toMatchObject({ kind: 'approvals', href: `/requests/${request.id}`, ageDays: 0, overdue: false, escalated: false });
      expect(item.label).toContain(String(request.number));
      expect(mine.counts.approvals).toBe(1);
      // The requester cannot decide their own request, and others have no step.
      expect((await waiting(w.emp)).approvals).toEqual([]);
      expect((await waiting(w.other)).approvals).toEqual([]);
      expect((await waiting(w.ceo)).approvals).toEqual([]);
    });

    it('shows the step to an active delegate, named as delegated', async () => {
      await owner.delegation.create({ data: { delegatorId: w.lead.user.id, delegateId: w.other.user.id, startsAt: daysAgo(1), endsAt: new Date(Date.now() + DAY), reason: 'on leave' } });
      const theirs = await waiting(w.other);
      const item = theirs.approvals.find((i: Body) => i.id === step.id);
      expect(item).toBeDefined();
      expect(item.detail).toContain('Delegated to you by Team Lead');
      await owner.delegation.deleteMany({ where: { delegateId: w.other.user.id } });
      expect((await waiting(w.other)).approvals).toEqual([]);
    });

    it('highlights a step older than the escalation threshold and an escalated one', async () => {
      await owner.approval.update({ where: { id: step.id }, data: { activatedAt: daysAgo(14) } });
      let item = (await waiting(w.lead)).approvals.find((i: Body) => i.id === step.id);
      expect(item).toMatchObject({ overdue: true, escalated: false });
      expect(item.ageDays).toBeGreaterThanOrEqual(4);
      await owner.approval.update({ where: { id: step.id }, data: { status: 'ESCALATED', escalatedAt: new Date() } });
      item = (await waiting(w.lead)).approvals.find((i: Body) => i.id === step.id);
      expect(item).toMatchObject({ overdue: true, escalated: true });
      const body = await waiting(w.lead);
      expect(body.overdueCount).toBeGreaterThanOrEqual(1);
      expect(body.overdueApprovals).toBeGreaterThanOrEqual(1);
      expect(body.showBanner).toBe(true);
    });

    it('reports showBanner false when Setting ntf.showBanner is off (FR-NTF-022)', async () => {
      await setSetting(app, 'ntf.showBanner', false);
      expect((await waiting(w.lead)).showBanner).toBe(false);
      await setSetting(app, 'ntf.showBanner', true);
      expect((await waiting(w.lead)).showBanner).toBe(true);
    });

    it('drops the item once the step is decided', async () => {
      await owner.approval.update({ where: { id: step.id }, data: { status: 'PENDING', escalatedAt: null, activatedAt: new Date() } });
      expect((await w.lead.c.post(`/approvals/${step.id}/approve`, {})).status).toBe(200);
      expect((await waiting(w.lead)).approvals).toEqual([]);
    });
  });

  it('requests to fulfil: only for requests.fulfil holders, approved and in fulfilment', async () => {
    const request = await raise(w.emp);
    await owner.request.update({ where: { id: request.id }, data: { status: 'APPROVED', decidedAt: daysAgo(6) } });
    const it = await waiting(w.it);
    const item = it.fulfilments.find((i: Body) => i.id === request.id);
    expect(item).toMatchObject({ kind: 'fulfilments', href: `/requests/${request.id}`, overdue: true });
    expect((await waiting(w.emp)).fulfilments).toEqual([]);
    expect((await waiting(w.hr)).fulfilments).toEqual([]);
  });

  it('handover acknowledgements: own assignments that are not acknowledged', async () => {
    const { assignment } = await giveAsset(owner, { tag: 'OFT-TST-91001', modelId: w.cat.laptop.id, userId: w.emp.user.id, byId: w.it.user.id });
    const item = (await waiting(w.emp)).acknowledgements.find((i: Body) => i.id === assignment.id);
    expect(item).toMatchObject({ kind: 'acknowledgements', label: 'Acknowledge OFT-TST-91001', href: '/my-items' });
    expect((await waiting(w.other)).acknowledgements).toEqual([]);
    await owner.assignment.update({ where: { id: assignment.id }, data: { acknowledgedAt: new Date() } });
    expect((await waiting(w.emp)).acknowledgements.find((i: Body) => i.id === assignment.id)).toBeUndefined();
  });

  it('seat reclaim notices: own seats with a notice and no reply', async () => {
    const seat = await giveSeat(owner, w.cat.claude.id, w.emp.user.id, w.it.user.id);
    expect((await waiting(w.emp)).reclaimNotices).toEqual([]);
    await owner.licenseSeat.update({ where: { id: seat.id }, data: { reclaimNoticeAt: daysAgo(2) } });
    const item = (await waiting(w.emp)).reclaimNotices.find((i: Body) => i.id === seat.id);
    expect(item).toMatchObject({ kind: 'reclaimNotices', overdue: false });
    expect(item.label).toContain('Claude Code');
    expect((await waiting(w.other)).reclaimNotices).toEqual([]);
    // Past the reply deadline (license.reclaimNoticeDays, 7) the item is highlighted.
    await owner.licenseSeat.update({ where: { id: seat.id }, data: { reclaimNoticeAt: daysAgo(10) } });
    expect((await waiting(w.emp)).reclaimNotices[0].overdue).toBe(true);
    await owner.licenseSeat.update({ where: { id: seat.id }, data: { reclaimRepliedAt: new Date(), reclaimReply: 'still needed' } });
    expect((await waiting(w.emp)).reclaimNotices).toEqual([]);
  });

  it('reservation offers: an OFFERED reservation of the caller', async () => {
    const r = await owner.loanReservation.create({ data: { userId: w.emp.user.id, itemModelId: w.cat.laptop.id, status: 'OFFERED', expiresAt: new Date(Date.now() + 2 * DAY) } });
    const item = (await waiting(w.emp)).reservationOffers.find((i: Body) => i.id === r.id);
    expect(item).toMatchObject({ kind: 'reservationOffers', href: '/loans/reservations' });
    expect((await waiting(w.other)).reservationOffers).toEqual([]);
    await owner.loanReservation.update({ where: { id: r.id }, data: { status: 'FULFILLED' } });
    expect((await waiting(w.emp)).reservationOffers.find((i: Body) => i.id === r.id)).toBeUndefined();
  });

  it('clearance sign-offs: IT and Admin each see the side they hold, once, and HR sees none', async () => {
    const leaver = w.other;
    const event = await owner.employeeEvent.create({ data: { type: 'LEAVER', userId: leaver.user.id, effectiveDate: new Date(Date.now() + 3 * DAY), createdById: w.hr.user.id } });
    const it = (await waiting(w.it)).clearances.find((i: Body) => i.id === event.id);
    expect(it).toMatchObject({ kind: 'clearances', href: `/clearances/${event.id}` });
    expect(it.detail).toContain('IT sign-off');
    expect((await waiting(w.store)).clearances.find((i: Body) => i.id === event.id)?.detail).toContain('Admin sign-off');
    expect((await waiting(w.hr)).clearances).toEqual([]);
    await owner.employeeEvent.update({ where: { id: event.id }, data: { itSignedById: w.it.user.id, itSignedAt: new Date() } });
    expect((await waiting(w.it)).clearances.find((i: Body) => i.id === event.id)).toBeUndefined();
    expect((await waiting(w.store)).clearances.find((i: Body) => i.id === event.id)).toBeDefined();
  });

  it('contracts ending: HR only, highlighted within seven days', async () => {
    const day = (n: number) => new Date(`${new Date(Date.now() + n * DAY).toISOString().slice(0, 10)}T00:00:00Z`);
    await owner.user.update({ where: { id: w.emp.user.id }, data: { employmentType: 'CONTRACTOR', contractEndsAt: day(20) } });
    let item = (await waiting(w.hr)).contractsEnding.find((i: Body) => i.id === w.emp.user.id);
    expect(item).toMatchObject({ kind: 'contractsEnding', overdue: false, ageDays: null, since: null });
    await owner.user.update({ where: { id: w.emp.user.id }, data: { contractEndsAt: day(3) } });
    item = (await waiting(w.hr)).contractsEnding.find((i: Body) => i.id === w.emp.user.id);
    expect(item.overdue).toBe(true);
    expect((await waiting(w.emp)).contractsEnding).toEqual([]);
    expect((await waiting(w.it)).contractsEnding).toEqual([]);
    await owner.user.update({ where: { id: w.emp.user.id }, data: { contractEndsAt: day(90) } });
    expect((await waiting(w.hr)).contractsEnding.find((i: Body) => i.id === w.emp.user.id)).toBeUndefined();
  });

  it('is read only: it writes no audit row', async () => {
    const before = await owner.$queryRaw<{ n: bigint }[]>`SELECT COUNT(*)::bigint AS n FROM audit_logs`;
    await waiting(w.lead);
    await waiting(w.hr);
    await app.get(AuditService).flushDenied();
    const after = await owner.$queryRaw<{ n: bigint }[]>`SELECT COUNT(*)::bigint AS n FROM audit_logs`;
    expect(after[0].n).toBe(before[0].n);
  });
});
