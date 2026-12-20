import type { INestApplication } from '@nestjs/common';
import type { PrismaClient } from '@prisma/client';
import { AuditService } from '../src/audit/audit.service';
import { ownerClient } from './helpers';
import { createRbacApp, freshRbacWorld, person, type Person } from './rbac-helpers';

interface OrderedItem {
  itemModelId?: string;
  softwareLicenseId?: string;
  quantity: number;
}

const correction = { reason: 'The goods receipt contains an incorrect delivery reference.' };

describe('goods receipts and vendor returns', () => {
  let app: INestApplication;
  let owner: PrismaClient;
  let store: Person;
  let finance: Person;
  let buyer: Person;
  let employee: Person;
  let vendorId: string;
  let roomId: string;
  let stockLocationId: string;
  let departmentId: string;
  let assetModelId: string;
  let stockModelId: string;
  let licenseId: string;

  beforeAll(async () => {
    ({ app } = await createRbacApp());
    owner = ownerClient();
    const roles = await freshRbacWorld(app);
    store = await person(app, owner, roles, ['ADMIN_STORE'], 'Receipt Store');
    finance = await person(app, owner, roles, ['FINANCE'], 'Receipt Finance');
    buyer = await person(app, owner, roles, ['MANAGER'], 'Receipt Buyer');
    employee = await person(app, owner, roles, ['EMPLOYEE'], 'Receipt Employee');
    departmentId = (await owner.department.create({ data: { name: 'Receipt Department', code: 'REC' } })).id;
    vendorId = (await owner.vendor.create({ data: { name: 'Receipt Vendor', withholdingRate: 4 } })).id;
    roomId = (await owner.location.create({ data: { type: 'ROOM', name: 'Receipt Room', path: '/receipt/room', floorNumber: 1 } })).id;
    stockLocationId = (await owner.stockLocation.create({ data: { kind: 'STORE', name: 'Receipt Store', locationId: roomId, responsiblePersonId: store.user.id } })).id;
    const asset = await owner.category.create({ data: { kind: 'ASSET', name: 'Receipt Hardware', tagPrefix: 'RCP' } });
    assetModelId = (await owner.itemModel.create({ data: { categoryId: asset.id, name: 'Serialized Receipt Asset', isSerialised: true } })).id;
    const stock = await owner.category.create({ data: { kind: 'CONSUMABLE', name: 'Receipt Consumables' } });
    stockModelId = (await owner.itemModel.create({ data: { categoryId: stock.id, name: 'Receipt Paper', unit: 'piece', packSize: 12, preferredVendorId: vendorId } })).id;
    const software = await owner.category.create({ data: { kind: 'LICENSE', name: 'Receipt Software' } });
    licenseId = (
      await owner.softwareLicense.create({
        data: { name: 'Receipt License', categoryId: software.id, seatsBought: 2, costPerSeat: 50, startDate: new Date('2026-01-01'), renewalDate: new Date('2032-01-01') },
      })
    ).id;
  });

  afterAll(async () => {
    if (app) {
      await app.get(AuditService).flushDenied();
      await app.close();
    }
    await owner?.$disconnect();
  });

  async function issuedOrder(items: OrderedItem[]) {
    return owner.$transaction(async (tx) => {
      const purchase = await tx.purchaseRequest.create({
        data: {
          requesterId: buyer.user.id,
          departmentId,
          vendorId,
          justification: 'Receipt test fixtures',
          status: 'ORDERED',
        },
      });
      const order = await tx.purchaseOrder.create({ data: { purchaseRequestId: purchase.id, vendorId, issuedById: store.user.id, issuedAt: new Date(), status: 'ISSUED' } });
      const lines = [];
      for (const { quantity, itemModelId, softwareLicenseId } of items) {
        const target = { itemModelId, softwareLicenseId, description: itemModelId ? 'Receipt item' : 'Receipt seats', taxRate: 18 };
        const requested = await tx.purchaseRequestLine.create({ data: { ...target, purchaseRequestId: purchase.id, estimatedUnitCost: 25, quantity } });
        lines.push(await tx.purchaseOrderLine.create({ data: { ...target, purchaseOrderId: order.id, purchaseRequestLineId: requested.id, quantityOrdered: quantity, unitPrice: 25 } }));
      }
      return { order, lines, purchase };
    });
  }

  it('posts mixed goods, leaves rejects open for replacement, and reports tax to Finance', async () => {
    const { order, lines, purchase } = await issuedOrder([
      { itemModelId: assetModelId, quantity: 2 },
      { itemModelId: stockModelId, quantity: 24 },
      { softwareLicenseId: licenseId, quantity: 2 },
    ]);
    const result = await store.c.post('/goods-receipts', {
      purchaseOrderId: order.id,
      stockLocationId,
      invoiceRef: 'RECEIPT-MIXED',
      lines: [
        {
          purchaseOrderLineId: lines[0].id,
          quantityReceived: 2,
          quantityRejected: 1,
          unitCost: 100,
          serials: ['MIXED-1'],
          rejectionReason: 'Damaged in transit',
          debitNoteRef: 'DN-MIXED',
          locationId: roomId,
        },
        { purchaseOrderLineId: lines[1].id, quantityReceived: 2, unitCost: 120, inPacks: true },
        { purchaseOrderLineId: lines[2].id, quantityReceived: 2, unitCost: 30 },
      ],
    });
    expect(result.status).toBe(201);
    expect(result.body).toMatchObject({
      status: 'POSTED',
      invoiceSubtotal: '400',
      invoiceTaxAmount: '72',
      withholdingTaxRate: '4',
      withholdingTaxAmount: '16',
      netPayable: '456',
      vendorTaxNumberMissing: true,
    });
    expect(await owner.asset.count({ where: { goodsReceiptLine: { goodsReceiptId: result.body.id } } })).toBe(1);
    expect((await owner.softwareLicense.findUniqueOrThrow({ where: { id: licenseId } })).seatsBought).toBe(4);
    expect((await owner.stockMovement.findFirstOrThrow({ where: { goodsReceiptLine: { goodsReceiptId: result.body.id } } })).quantity.toString()).toBe('24');
    expect((await owner.purchaseOrder.findUniqueOrThrow({ where: { id: order.id } })).status).toBe('PARTIALLY_RECEIVED');
    expect((await owner.purchaseRequest.findUniqueOrThrow({ where: { id: purchase.id } })).status).toBe('PARTIALLY_RECEIVED');
    const returns = await store.c.get(`/vendor-returns?purchaseOrderId=${order.id}`);
    expect(returns.body.items).toEqual([expect.objectContaining({ quantity: '1', debitNoteRef: 'DN-MIXED', status: 'OPEN' })]);
    const returned = returns.body.items[0].id;
    const waiting = await store.c.get('/me/waiting');
    expect(waiting.body.vendorReturns).toEqual(expect.arrayContaining([expect.objectContaining({ id: returned, href: `/purchases/vendor-returns/${returned}` })]));
    expect((await store.c.patch(`/vendor-returns/${returned}`, { status: 'CREDITED' })).status).toBe(409);
    expect((await store.c.patch(`/vendor-returns/${returned}`, { status: 'SENT' })).body.status).toBe('SENT');
    expect((await store.c.patch(`/vendor-returns/${returned}`, { status: 'CREDITED', creditAmount: 100 })).body).toMatchObject({ status: 'CREDITED', creditAmount: '100' });
    expect((await owner.itemModel.findUniqueOrThrow({ where: { id: stockModelId } })).lastUnitPrice?.toString()).toBe('10');
    const report = await finance.c.get(`/reports/receipt-withholding?vendorId=${vendorId}`);
    expect(report.status).toBe(200);
    expect(report.body.items).toEqual([expect.objectContaining({ vendorId, receiptCount: 1, withholdingTaxAmount: '16.00' })]);
    expect((await employee.c.get(`/goods-receipts/${result.body.id}`)).status).toBe(403);
  });

  it('refuses excess without posting, and separately flags the order line and alerts the requester', async () => {
    const { order, lines } = await issuedOrder([{ itemModelId: assetModelId, quantity: 1 }]);
    const result = await store.c.post('/goods-receipts', {
      purchaseOrderId: order.id,
      invoiceRef: 'EXCESS',
      lines: [{ purchaseOrderLineId: lines[0].id, quantityReceived: 2, unitCost: 25, serials: ['EXCESS-1', 'EXCESS-2'] }],
    });
    expect(result.status).toBe(409);
    expect(result.body.code).toBe('RECEIPT_EXCEEDS_ORDER');
    expect(await owner.goodsReceipt.count({ where: { purchaseOrderId: order.id } })).toBe(0);
    expect((await owner.purchaseOrderLine.findUniqueOrThrow({ where: { id: lines[0].id } })).flaggedForReview).toBe(true);
    expect(await owner.notification.count({ where: { userId: buyer.user.id, type: 'RECEIPT_EXCESS', entityId: order.id } })).toBe(1);
    expect(await owner.auditLog.count({ where: { action: 'receipt.post.denied', entityId: order.id } })).toBe(1);
  });

  it('rolls back new assets and stock if a later received asset has a duplicate serial', async () => {
    const { order, lines } = await issuedOrder([
      { itemModelId: stockModelId, quantity: 10 },
      { itemModelId: assetModelId, quantity: 40 },
    ]);
    const before = await owner.stockMovement.count();
    const result = await store.c.post('/goods-receipts', {
      purchaseOrderId: order.id,
      stockLocationId,
      invoiceRef: 'ROLLBACK',
      lines: [
        { purchaseOrderLineId: lines[0].id, quantityReceived: 10, unitCost: 50 },
        { purchaseOrderLineId: lines[1].id, quantityReceived: 40, unitCost: 100, serials: [...Array.from({ length: 39 }, (_, n) => `ROLLBACK-${n}`), 'MIXED-1'] },
      ],
    });
    expect(result.status).toBe(409);
    expect(await owner.goodsReceipt.count({ where: { purchaseOrderId: order.id } })).toBe(0);
    expect(await owner.stockMovement.count()).toBe(before);
    expect(await owner.asset.count({ where: { purchaseOrderLineId: lines[1].id } })).toBe(0);
    expect((await owner.purchaseOrderLine.findUniqueOrThrow({ where: { id: lines[0].id } })).quantityReceived.toString()).toBe('0');
  });

  it('reverses an unused receipt, restores stock and seats, and reuses the asset tag on correction', async () => {
    const { order, lines, purchase } = await issuedOrder([
      { itemModelId: assetModelId, quantity: 1 },
      { itemModelId: stockModelId, quantity: 2 },
      { softwareLicenseId: licenseId, quantity: 1 },
    ]);
    const post = (serial: string) =>
      store.c.post('/goods-receipts', {
        purchaseOrderId: order.id,
        stockLocationId,
        invoiceRef: serial,
        lines: [
          { purchaseOrderLineId: lines[0].id, quantityReceived: 1, unitCost: 100, serials: [serial], locationId: roomId },
          { purchaseOrderLineId: lines[1].id, quantityReceived: 2, unitCost: 20 },
          { purchaseOrderLineId: lines[2].id, quantityReceived: 1, unitCost: 30 },
        ],
      });
    const posted = await post('INCORRECT');
    expect(posted.status).toBe(201);
    const asset = await owner.asset.findFirstOrThrow({ where: { serial: 'INCORRECT', itemModelId: assetModelId } });
    const movement = await owner.stockMovement.findFirstOrThrow({ where: { goodsReceiptLine: { goodsReceiptId: posted.body.id } } });
    expect((await store.c.post(`/stock/movements/${movement.id}/reverse`, { reasonCode: 'RECEIPT_ERROR', note: correction.reason })).body.code).toBe('REVERSAL_NOT_ALLOWED');
    const reversed = await store.c.post(`/goods-receipts/${posted.body.id}/reverse`, correction);
    expect(reversed.status).toBe(200);
    expect(reversed.body.status).toBe('REVERSED');
    expect(await owner.asset.findUniqueOrThrow({ where: { id: asset.id } })).toMatchObject({ tag: asset.tag, status: 'ORDERED', serial: null, goodsReceiptLineId: null });
    expect(await owner.stockMovement.findFirstOrThrow({ where: { reversesMovementId: movement.id } })).toMatchObject({ type: 'ADJUST', reasonCode: 'RECEIPT_ERROR' });
    expect((await owner.softwareLicense.findUniqueOrThrow({ where: { id: licenseId } })).seatsBought).toBe(4);
    expect((await owner.purchaseRequest.findUniqueOrThrow({ where: { id: purchase.id } })).status).toBe('ORDERED');
    expect((await store.c.post(`/goods-receipts/${posted.body.id}/reverse`, correction)).status).toBe(409);
    expect((await post('CORRECTED')).status).toBe(201);
    expect(await owner.asset.findUniqueOrThrow({ where: { id: asset.id } })).toMatchObject({ status: 'IN_STOCK', serial: 'CORRECTED', tag: asset.tag });
  });

  it('records a manual consumable return and blocks reversal after stock is used and replenished', async () => {
    const stock = await owner.itemModel.findUniqueOrThrow({ where: { id: stockModelId } });
    const item = await owner.itemModel.create({ data: { categoryId: stock.categoryId, name: 'Receipt Return Stock', unit: 'piece', preferredVendorId: vendorId } });
    const { order, lines } = await issuedOrder([{ itemModelId: item.id, quantity: 3 }]);
    const receipt = await store.c.post('/goods-receipts', {
      purchaseOrderId: order.id,
      stockLocationId,
      invoiceRef: 'FAULTY-STOCK',
      lines: [{ purchaseOrderLineId: lines[0].id, quantityReceived: 3, unitCost: 25 }],
    });
    expect(receipt.status).toBe(201);
    const returned = await store.c.post('/vendor-returns', { itemModelId: item.id, stockLocationId, quantity: 1, reason: 'Damaged package' });
    expect(returned.status).toBe(201);
    expect(returned.body).toMatchObject({ status: 'OPEN', quantity: '1', goodsReceiptLineId: null, vendorId });
    expect(await owner.stockMovement.findUniqueOrThrow({ where: { id: returned.body.stockMovementId } })).toMatchObject({ reasonCode: 'VENDOR_RETURN', type: 'ADJUST' });
    expect((await store.c.post('/stock/receive', { stockLocationId, reference: 'Restock', lines: [{ itemModelId: item.id, quantity: 1, unit: 'PIECE', unitCost: 25 }] })).status).toBe(201);
    const reversed = await store.c.post(`/goods-receipts/${receipt.body.id}/reverse`, correction);
    expect(reversed.status).toBe(409);
    expect(reversed.body).toMatchObject({ code: 'RECEIPT_IN_USE', details: { blockers: expect.arrayContaining([expect.objectContaining({ kind: 'STOCK_MOVEMENT' })]) } });
  });
});
