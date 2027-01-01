import { AuditService } from '../src/audit/audit.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { ORIGIN } from './helpers';
import { auditActions } from './rbac-helpers';
import { World, buildWorld } from './requests-helpers';

describe('purchase requests, quotes and orders (SRS 3.10)', () => {
  let w: World;
  let vendorId: string;
  const vendorIds: string[] = [];
  let floorId: string;
  const exception = 'The only supplier with stock can deliver this week';
  let requestNumber = 0;

  beforeAll(async () => {
    w = await buildWorld();
    const vendor = await w.owner.vendor.create({ data: { name: 'Purchase Test Vendor', paymentTerms: 'Net thirty days' } });
    vendorId = vendor.id;
    for (const n of [2, 3, 4]) vendorIds.push((await w.owner.vendor.create({ data: { name: `Purchase Test Vendor ${n}`, paymentTerms: 'Net thirty days' } })).id);
    floorId = (await w.owner.location.findFirstOrThrow({ where: { type: 'FLOOR' } })).id;
    const department = { approverType: 'DEPT_HEAD' as const };
    const finance = { approverType: 'POSITION' as const, positionKey: 'FINANCE_HEAD' as const };
    const ceo = { approverType: 'POSITION' as const, positionKey: 'CEO' as const };
    for (const [min, max, steps] of [
      [null, 100000, [department]],
      [100000, 500000, [department, finance]],
      [500000, null, [department, finance, ceo]],
    ] as const) {
      await w.owner.approvalRule.create({
        data: {
          name: `Test purchase band ${min ?? 0}`,
          subject: 'PURCHASE',
          minAmount: min,
          maxAmount: max,
          approvalRuleStepsByRule: { create: steps.map((step, i) => ({ ...step, stepOrder: i + 1 })) },
        },
      });
    }
    await w.owner.approvalRule.create({
      data: {
        name: 'Test short close',
        subject: 'PO_SHORT_CLOSE',
        approvalRuleStepsByRule: { create: [{ ...finance, stepOrder: 1 }] },
      },
    });
  });

  afterAll(async () => {
    if (!w) return;
    await w.app.get(AuditService).flushDenied();
    await w.app.get(PrismaService).$disconnect();
    await w.owner.$disconnect();
    await w.app.close();
  });

  const create = (unitCost: string, options: { quantity?: number; taxRate?: string; submit?: boolean; quoteExceptionReason?: string } = {}) => {
    const { quantity = 1, taxRate = '0', ...rest } = options;
    return w.store.c.post('/purchase-requests', {
      departmentId: w.deptId,
      vendorId,
      justification: `Purchase test equipment ${++requestNumber}`,
      lines: [{ itemModelId: w.cat.headset.id, description: 'Equipment', quantity, estimatedUnitCost: unitCost, taxRate }],
      ...rest,
    });
  };

  async function approve(id: string, expectedSteps: number) {
    const detail = await w.store.c.get(`/purchase-requests/${id}`).expect(200);
    const approvers = [w.cto, w.fin, w.ceo];
    const active = (detail.body.approvals as { id: string; status: string; approver: { id: string } }[]).filter((approval) => approval.status === 'PENDING');
    expect(active.map((approval) => approval.approver.id)).toEqual(approvers.slice(0, expectedSteps).map((approver) => approver.user.id));
    for (const [index, approval] of active.entries()) {
      await approvers[index].c.post(`/approvals/${approval.id}/approve`, {}).expect(200);
    }
    await w.store.c
      .get(`/purchase-requests/${id}`)
      .expect(200)
      .expect(({ body }) => expect(body.status).toBe('APPROVED'));
  }

  it.each([
    ['99999.99', '0', '99999.99', 1],
    ['100000', '0', '100000', 2],
    ['499999.99', '0', '499999.99', 2],
    ['400000', '25', '500000', 3],
    ['650000', '0', '650000', 3],
  ] as const)('uses gross band boundaries for PKR %s with %s%% sales tax', async (net, tax, gross, steps) => {
    const result = await create(net, { taxRate: tax, submit: true, quoteExceptionReason: exception });
    expect(result.status).toBe(201);
    expect(result.body).toMatchObject({ status: 'PENDING_APPROVAL', totals: { net, gross } });
    if (tax === '25') expect(result.body.totals.salesTax).toBe('100000');
    await w.store.c
      .post(`/purchase-requests/${result.body.id}/create-order`)
      .expect(409)
      .expect(({ body }) => expect(body.code).toBe('NOT_FULLY_APPROVED'));
    await w.lead.c.get(`/purchase-requests/${result.body.id}`).expect(404);
    await w.cto.c.get(`/purchase-requests/${result.body.id}`).expect(200);
    await approve(result.body.id, steps);
    expect(await auditActions(w.owner, result.body.id)).toEqual(expect.arrayContaining(['purchase.request.create', 'purchase.request.submit', 'purchase.approve']));
  });

  it('starts a purchase draft from an approved request line for a store keeper with the all scope', async () => {
    const created = await w.emp.c.post('/requests', {
      requestTypeId: w.types.NEW_ITEM,
      reason: 'A headset for the new support desk',
      lines: [{ itemModelId: w.cat.headset.id, quantity: 1 }],
      submit: true,
    });
    expect(created.status).toBe(201);
    await w.lead.c.post(`/approvals/${created.body.approvals[0].id}/approve`, { comment: 'Fine' }).expect(200);
    const lineId = created.body.lines[0].id as string;
    const draft = await w.store.c.post('/purchase-requests', { departmentId: w.deptId, justification: 'No headset in stock for the approved request', sourceRequestLineId: lineId });
    expect(draft.status).toBe(201);
    expect(draft.body).toMatchObject({ status: 'DRAFT', lines: [{ itemModelId: w.cat.headset.id, quantity: '1' }] });
    await w.emp.c.post('/purchase-requests', { departmentId: w.deptId, justification: 'Employees cannot start a purchase', sourceRequestLineId: lineId }).expect(403);
    // a second open draft for the same line would buy it twice
    const again = await w.store.c.post('/purchase-requests', { departmentId: w.deptId, justification: 'The same line a second time', sourceRequestLineId: lineId });
    expect(again.status).toBe(409);
    expect(again.body.details).toMatchObject({ purchaseRequestId: draft.body.id });
    await w.store.c.post(`/purchase-requests/${draft.body.id}/cancel`, { reason: 'Cancelled to buy it again' }).expect(200);
    await w.store.c.post('/purchase-requests', { departmentId: w.deptId, justification: 'A new draft after the cancel', sourceRequestLineId: lineId }).expect(201);
  });

  it('checks the quote threshold, keeps quote attachments scoped, and applies the chosen price and vendor', async () => {
    const draft = await create('100000');
    expect(draft.status).toBe(201);
    const id = draft.body.id as string;
    const route = `/purchase-requests/${id}`;
    await w.store.c
      .post(route + '/submit')
      .expect(422)
      .expect(({ body }) => expect(body.code).toBe('QUOTES_REQUIRED'));
    const quote = (ref: string, amount: string, vendor = vendorId) =>
      w.store.c.agent
        .post('/api/v1' + route + '/quotes')
        .set('Origin', ORIGIN)
        .field('vendorId', vendor)
        .field('quoteRef', ref)
        .field('amount', amount)
        .attach('file', Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF'), { filename: 'quote.pdf', contentType: 'application/pdf' });
    const lowest = await quote('Q-1', '100500').expect(201);
    const high = await quote('Q-2', '105000', vendorIds[0]).expect(201);
    const third = await quote('Q-3', '120000', vendorIds[1]).expect(201);
    await quote('Q-4', '125000', vendorIds[2]).expect(409);
    await w.store.c.post(route + `/quotes/${high.body.id}/select`, {}).expect(422);
    await w.store.c
      .del(route + `/quotes/${third.body.id}`)
      .send({ reason: 'Supplier withdrew this quote' })
      .expect(204);
    await quote('Q-4', '125000', vendorIds[2]).expect(201);
    await w.store.c
      .post(route + `/quotes/${lowest.body.id}/select`, {})
      .expect(200)
      .expect(({ body }) => {
        expect(body).toMatchObject({ selectedQuoteId: lowest.body.id, vendorId, totals: { gross: '100500' }, lines: [{ estimatedUnitCost: '100500' }] });
      });
    await w.store.c.post(route + '/submit').expect(200);
    await w.cto.c.get(`/attachments/${lowest.body.attachmentId}/download`).expect(403);
    await w.lead.c.get(`/attachments/${lowest.body.attachmentId}/download`).expect(404);
    expect(await auditActions(w.owner, lowest.body.id)).toEqual(expect.arrayContaining(['purchase.quote.add', 'purchase.quote.select']));
    expect(await auditActions(w.owner, third.body.id)).toContain('purchase.quote.remove');
  });

  it('preserves previous approvals when a draft order needs gross price reapproval, then exports the issued PDF', async () => {
    const draft = await create('20000', { submit: true }).expect(201);
    const id = draft.body.id as string;
    await approve(id, 1);
    const po = await w.store.c.post(`/purchase-requests/${id}/create-order`).expect(201);
    const route = `/purchase-orders/${po.body.id}`;
    expect(po.body.poNumber).toMatch(/^PO-\d{6}$/);
    await w.store.c.patch(route, { lines: [{ id: po.body.lines[0].id, unitPrice: '20000', taxRate: '6' }] }).expect(200);
    await w.store.c.post(route + '/issue').expect(202);
    await w.store.c
      .get(`/purchase-requests/${id}`)
      .expect(200)
      .expect(({ body }) => {
        expect(body.status).toBe('PENDING_APPROVAL');
        expect(body.approvals.map((a: { status: string; amountSnapshot: string }) => [a.status, a.amountSnapshot])).toEqual([
          ['APPROVED', '20000.00'],
          ['PENDING', '21200.00'],
        ]);
      });
    await w.store.c.post(route + '/issue').expect(409);
    await approve(id, 1);
    await w.store.c
      .post(route + '/issue')
      .expect(200)
      .expect(({ body }) => expect(body).toMatchObject({ status: 'ISSUED', vendorMissingNtn: true, totals: { net: '20000', salesTax: '1200', gross: '21200' } }));
    await w.store.c
      .get(route + '/pdf')
      .expect(200)
      .expect('Content-Type', /application\/pdf/);
    expect(await auditActions(w.owner, po.body.id)).toEqual(expect.arrayContaining(['purchase.order.create', 'purchase.order.update', 'purchase.order.issue', 'export.pdf']));
  });

  it.each([
    ['50000', 200],
    ['50000.01', 202],
  ] as const)('short-closes a partly received order with PKR %s outstanding', async (unitCost, response) => {
    const submitted = await create(unitCost, { quantity: 2, submit: true, quoteExceptionReason: exception }).expect(201);
    const requestId = submitted.body.id as string;
    await approve(requestId, 2);
    const po = await w.store.c.post(`/purchase-requests/${requestId}/create-order`).expect(201);
    const route = `/purchase-orders/${po.body.id}`;
    await w.store.c.post(route + '/issue').expect(200);
    await w.store.c
      .post('/goods-receipts', {
        purchaseOrderId: po.body.id,
        invoiceRef: `ShortClose-${po.body.number}`,
        lines: [{ purchaseOrderLineId: po.body.lines[0].id, quantityReceived: 1, unitCost, locationId: floorId }],
      })
      .expect(201);
    const closed = await w.store.c.post(route + '/short-close', { reason: 'The vendor cannot supply the last unit' }).expect(response);
    if (response === 202) {
      expect(closed.body).toMatchObject({ status: 'PARTIALLY_RECEIVED', shortClosePending: true, closedShortValue: unitCost });
      await w.fin.c.post(`/approvals/${closed.body.shortCloseApprovals[0].id}/approve`, {}).expect(200);
    }
    await w.store.c
      .get(route)
      .expect(200)
      .expect(({ body }) =>
        expect(body).toMatchObject({
          status: 'SHORT_CLOSED',
          shortClosePending: false,
          lines: [{ quantityReceived: '1', quantityShortClosed: '1' }],
        }),
      );
    await w.store.c
      .get(`/purchase-requests/${requestId}`)
      .expect(200)
      .expect(({ body }) => expect(body.status).toBe('SHORT_CLOSED'));
    expect(await auditActions(w.owner, po.body.id)).toContain('purchase.order.shortclose');
    if (response === 202) expect(await auditActions(w.owner, po.body.id)).toContain('purchase.order.shortclose.approve');
  });
});
