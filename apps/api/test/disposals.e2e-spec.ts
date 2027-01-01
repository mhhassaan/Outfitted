import { AuditService } from '../src/audit/audit.service';
import { ClockService } from '../src/common/clock.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { buildWorld, type World } from './requests-helpers';

describe('disposals and write-offs (integration)', () => {
  let world: World;
  let modelId: string;
  let replacementModelId: string;
  let sequence = 0;

  const reason = 'Asset has reached the end of its service life';
  const completeReason = 'Recorded the transfer to the approved buyer';
  const asset = (id: string) => world.owner.asset.findUniqueOrThrow({ where: { id } });
  const assetOf = async (options: { pool?: boolean; wipes?: boolean } = {}) => {
    sequence += 1;
    return world.owner.asset.create({
      data: {
        itemModelId: options.wipes === false ? replacementModelId : modelId,
        tag: `OFT-DSP-${String(sequence).padStart(5, '0')}`,
        inServiceDate: new Date('2018-01-07'),
        condition: 'GOOD',
        purchaseCost: '1000.00',
        salvageValue: '100.00',
        isLoanPool: options.pool ?? false,
      },
    });
  };

  beforeAll(async () => {
    world = await buildWorld();
    const electrical = await world.owner.category.create({
      data: { name: 'Disposal electrical', kind: 'ASSET', tagPrefix: 'DSP', requiresDataWipe: true, usefulLifeMonths: 36, isLoanPoolEligible: true },
    });
    const furniture = await world.owner.category.create({
      data: { name: 'Disposal furniture', kind: 'ASSET', tagPrefix: 'FSX', requiresDataWipe: false, usefulLifeMonths: 36 },
    });
    modelId = (await world.owner.itemModel.create({ data: { name: 'Archive laptop', categoryId: electrical.id } })).id;
    replacementModelId = (await world.owner.itemModel.create({ data: { name: 'Temporary display', categoryId: furniture.id } })).id;
    await world.owner.approvalRule.create({
      data: {
        name: 'Disposal test approval',
        priority: 500,
        subject: 'DISPOSAL',
        approvalRuleStepsByRule: { create: [{ stepOrder: 1, approverType: 'POSITION', positionKey: 'FINANCE_HEAD' }] },
      },
    });
    await world.owner.approvalRule.create({
      data: {
        name: 'Write-off test approval',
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
  });

  afterAll(async () => {
    if (!world) return;
    await world.app.get(AuditService).flushDenied();
    await world.app.get(PrismaService).$disconnect();
    await world.owner.$disconnect();
    await world.app.close();
  });

  it('keeps a proposal in stock, blocks custody until approval, requires a wipe and freezes the salvage floor', async () => {
    const { it, fin } = world;
    const a = await assetOf({ pool: true });
    const proposal = await it.c.post('/disposals', { assetId: a.id, method: 'RESALE', reason });
    expect(proposal.status).toBe(201);
    const id = proposal.body.id;
    expect(proposal.body).toMatchObject({ status: 'PROPOSED', asset: { status: 'IN_STOCK', disposalPending: true, pendingDisposalId: id } });
    expect(proposal.body.approvals.map((s: { approver: { id: string } }) => s.approver.id)).toEqual([fin.user.id]);
    expect((await it.c.post('/disposals', { assetId: a.id, method: 'RESALE', reason })).body.code).toBe('DISPOSAL_PENDING');
    expect((await it.c.post('/loans/checkout', { assetId: a.id, borrowerId: world.emp.user.id, conditionOut: 'GOOD' })).body.code).toBe('DISPOSAL_PENDING');
    expect((await it.c.post(`/assets/${a.id}/assign`, { userId: world.emp.user.id, conditionOut: 'GOOD' })).body.code).toBe('DISPOSAL_PENDING');
    expect((await it.c.post(`/disposals/${id}/complete`, { reason: completeReason, proceeds: '125.00' })).body.code).toBe('NOT_FULLY_APPROVED');

    const decision = await fin.c.post(`/disposals/${id}/decision`, { decision: 'APPROVE' });
    expect(decision.status).toBe(200);
    expect(decision.body.asset.status).toBe('RETIRED');
    expect((await it.c.post(`/disposals/${id}/complete`, { reason: completeReason, proceeds: '125.00' })).body.code).toBe('BUSINESS_RULE');
    expect((await it.c.post(`/disposals/${id}/wipe`, { dataWipeMethod: 'NOT_APPLICABLE' })).body.code).toBe('BUSINESS_RULE');
    expect((await it.c.post(`/disposals/${id}/wipe`, { dataWipeMethod: 'PURGE' })).status).toBe(200);
    const completed = await it.c.post(`/disposals/${id}/complete`, { reason: completeReason, proceeds: '125.00' });
    expect(completed.status).toBe(200);
    expect(completed.body).toMatchObject({
      status: 'COMPLETED',
      bookValueAtDisposal: '100.00',
      proceeds: '125.00',
      gainOrLoss: '25.00',
      asset: { status: 'DISPOSED', disposalPending: false, pendingDisposalId: null },
    });
    expect((await fin.c.get('/disposals?filter[status]=COMPLETED&filter[method]=RESALE')).body.totals).toEqual({ proceeds: '125.00', gainOrLoss: '25.00' });
    expect((await it.c.post(`/disposals/${id}/wipe`, { dataWipeMethod: 'CLEAR' })).status).toBe(409);
    const laterValue = await world.app.get(ClockService).runAt(new Date('2030-01-01T00:00:00Z'), () => it.c.get(`/assets/${a.id}`));
    expect(laterValue.body.bookValue).toBe('100.00');
  });

  it('rejects self approval and restores availability when Finance rejects a proposal', async () => {
    const a = await assetOf({ wipes: false });
    const proposal = await world.it.c.post('/disposals', { assetId: a.id, method: 'DONATION', reason });
    expect(proposal.status).toBe(201);
    const path = `/disposals/${proposal.body.id}/decision`;
    expect((await world.it.c.post(path, { decision: 'APPROVE' })).body.code).toBe('SELF_APPROVAL');
    const rejected = await world.fin.c.post(path, { decision: 'REJECT', comment: 'This equipment is still in working order' });
    expect(rejected.status).toBe(200);
    expect(rejected.body.status).toBe('REJECTED');
    expect(await asset(a.id)).toMatchObject({ status: 'IN_STOCK', disposalPending: false, pendingDisposalId: null });
  });

  it('lets a holder report theft, opens the manager and Finance chain, and masks amounts for the manager', async () => {
    const { it, emp, lead, fin } = world;
    const a = await assetOf();
    expect((await it.c.post(`/assets/${a.id}/assign`, { userId: emp.user.id, conditionOut: 'GOOD' })).status).toBe(201);
    expect((await emp.c.post(`/assets/${a.id}/report-lost`, { reason, theft: true })).status).toBe(400);
    const reported = await emp.c.post(`/assets/${a.id}/report-lost`, { reason, theft: true, policeReportRef: 'FIR-42' });
    expect(reported.status).toBe(201);
    const path = `/disposals/${reported.body.id}`;
    expect(await asset(a.id)).toMatchObject({ status: 'ASSIGNED', disposalPending: true, currentHolderId: emp.user.id });
    expect(reported.body).toMatchObject({ method: 'WRITE_OFF', subjectType: 'WRITE_OFF', dataAtRisk: true, policeReportRef: 'FIR-42' });
    const detail = await lead.c.get(path);
    expect(detail.status).toBe(200);
    expect(detail.body.approvals.map((step: { approver: { id: string }; amountSnapshot: string | null }) => [step.approver.id, step.amountSnapshot])).toEqual([
      [lead.user.id, null],
      [fin.user.id, null],
    ]);
    expect((await lead.c.post(`${path}/decision`, { decision: 'APPROVE', comment: 'Manager reviewed the loss documentation' })).status).toBe(200);
    expect((await asset(a.id)).status).toBe('ASSIGNED');
    expect((await fin.c.post(`${path}/decision`, { decision: 'APPROVE', comment: 'Finance reviewed the loss documentation' })).status).toBe(200);
    expect(await asset(a.id)).toMatchObject({ status: 'LOST', currentHolderId: null, disposalPending: true });
    expect((await it.c.post(`${path}/complete`, { reason: 'Record the confirmed loss in the register', proceeds: '0.00' })).status).toBe(200);
    expect(await world.owner.approval.count({ where: { subjectId: reported.body.id } })).toBe(2);
  });

  it('asks HR for a review when the second loss of one holder within 12 months is approved (LOSS_REVIEW_HR)', async () => {
    const { it, emp, hr, lead, fin, owner } = world;
    const a = await assetOf();
    const b = await assetOf();
    for (const x of [a, b]) expect((await it.c.post(`/assets/${x.id}/assign`, { userId: emp.user.id, conditionOut: 'GOOD' })).status).toBe(201);
    const first = await owner.notification.count({ where: { userId: hr.user.id, type: 'LOSS_REVIEW_HR' } });
    const lossA = await emp.c.post(`/assets/${a.id}/report-lost`, { reason });
    const lossB = await emp.c.post(`/assets/${b.id}/report-lost`, { reason });
    expect(lossA.status).toBe(201);
    expect(lossB.status).toBe(201);
    // Reporting alone raises no flag. The holder has one approved loss from the test above, so each approval here is a repeat loss.
    expect(await owner.notification.count({ where: { userId: hr.user.id, type: 'LOSS_REVIEW_HR' } })).toBe(first);
    const approve = async (id: string) => {
      expect((await lead.c.post(`/disposals/${id}/decision`, { decision: 'APPROVE', comment: 'Manager reviewed the loss documentation' })).status).toBe(200);
      expect((await fin.c.post(`/disposals/${id}/decision`, { decision: 'APPROVE', comment: 'Finance reviewed the loss documentation' })).status).toBe(200);
    };
    await approve(lossA.body.id);
    expect(await owner.notification.count({ where: { userId: hr.user.id, type: 'LOSS_REVIEW_HR' } })).toBe(first + 1);
    await approve(lossB.body.id);
    const rows = await owner.notification.findMany({ where: { userId: hr.user.id, type: 'LOSS_REVIEW_HR' } });
    expect(rows.length).toBe(first + 2);
    expect(rows[rows.length - 1].message).toMatch(/has \d+ losses in 12 months/);
    // HR sees each open review in "Waiting for me". It leaves the list when HR marks the notice as read.
    const open = async () => (await hr.c.get('/me/waiting')).body.lossReviews as { id: string; href: string }[];
    const before = await open();
    expect(before.length).toBeGreaterThanOrEqual(2);
    expect(before[0].href).toBe(`/employees/${emp.user.id}`);
    expect((await hr.c.post(`/notifications/${before[0].id}/read`)).status).toBe(200);
    expect((await open()).map((i) => i.id)).not.toContain(before[0].id);
  });

  it('starts a write-off only when IT confirms a loan loss and cancels the open chain if the item turns up', async () => {
    const a = await assetOf({ pool: true });
    const { it, emp } = world;
    const loan = await it.c.post('/loans/checkout', { assetId: a.id, borrowerId: emp.user.id, conditionOut: 'GOOD' });
    expect(loan.status).toBe(201);
    expect((await it.c.post(`/loans/${loan.body.id}/mark-lost`, { reason: 'Borrower cannot find the pool laptop' })).status).toBe(200);
    expect(await asset(a.id)).toMatchObject({ status: 'ON_LOAN', lossReviewPending: true, disposalPending: false });
    const confirmed = await it.c.post(`/loans/${loan.body.id}/resolve-lost`, { outcome: 'WRITE_OFF', note: 'IT could not locate the pool laptop' });
    expect(confirmed.status).toBe(200);
    expect(confirmed.body).toMatchObject({ status: 'LOST', disposalPending: true, lossReviewPending: false });
    const disposal = await world.owner.disposal.findUniqueOrThrow({ where: { id: confirmed.body.pendingDisposalId } });
    expect(disposal.sourceLoanId).toBe(loan.body.id);
    const found = await it.c.post(`/loans/${loan.body.id}/resolve-lost`, { outcome: 'FOUND', note: 'Laptop was found in the training room' });
    expect(found.status).toBe(200);
    expect(found.body).toMatchObject({ status: 'RETURNED', assetStatus: 'IN_STOCK', pendingDisposalId: null });
    expect(await world.owner.disposal.findUniqueOrThrow({ where: { id: disposal.id } })).toMatchObject({ status: 'REJECTED', rejectionReason: 'asset found' });
    expect(await world.owner.approval.count({ where: { subjectId: disposal.id, status: { in: ['PENDING', 'ESCALATED'] } } })).toBe(0);
  });

  it('closes a pool loan for repair, offers the borrower a loaner and lets IT issue it', async () => {
    const a = await assetOf({ pool: true });
    const replacement = await assetOf({ wipes: false });
    const { it, emp } = world;
    const loan = await it.c.post('/loans/checkout', { assetId: a.id, borrowerId: emp.user.id, conditionOut: 'GOOD' });
    expect(loan.status).toBe(201);
    const ticket = await it.c.post('/tickets', { assetId: a.id, description: 'Pool laptop repeatedly shuts down' });
    expect(ticket.status).toBe(201);
    expect(ticket.body).toMatchObject({ loanerOffered: true, loanerRecipient: { id: emp.user.id }, repairLoan: { id: loan.body.id } });
    expect(await asset(a.id)).toMatchObject({ status: 'IN_REPAIR', currentHolderId: null });
    expect(await world.owner.loan.findUniqueOrThrow({ where: { id: loan.body.id } })).toMatchObject({ status: 'RETURNED' });
    expect(await world.owner.notification.count({ where: { userId: emp.user.id, entityId: ticket.body.id, dedupeKey: `LOAN_REPAIR_OFFER:${loan.body.id}` } })).toBe(1);
    expect((await emp.c.get(`/tickets/${ticket.body.id}`)).status).toBe(200);
    const issued = await it.c.post(`/tickets/${ticket.body.id}/loaner`, { assetId: replacement.id });
    expect(issued.status).toBe(200);
    expect(issued.body.loaner).toMatchObject({ out: true, holder: { id: emp.user.id } });
  });
});
