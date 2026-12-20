import { Injectable } from '@nestjs/common';
import { NotificationType, Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { ApiError } from '../common/api-error';
import { ClockService } from '../common/clock.service';
import { RequestContext } from '../common/request-context.service';
import { PrismaService } from '../prisma/prisma.service';
import { dayKey } from '../stock/stock-math';

export const dec = (value: Prisma.Decimal.Value) => new Prisma.Decimal(value);
export const money = (value: Prisma.Decimal.Value) => dec(value).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
export const percentOf = (amount: Prisma.Decimal, rate: Prisma.Decimal) => money(amount.mul(rate).div(100));
export const receiptHref = (id: string) => `/purchases/receipts/${id}`;
export const vendorReturnHref = (id: string) => `/purchases/vendor-returns/${id}`;
export const displayNumber = (prefix: string, number: number) => `${prefix}-${String(number).padStart(6, '0')}`;

export const orderInclude = {
  vendor: { select: { id: true, name: true, taxNumber: true, withholdingRate: true } },
  purchaseRequest: { select: { id: true, requesterId: true, status: true } },
  purchaseOrderLinesByPurchaseOrder: {
    orderBy: { id: 'asc' },
    include: { itemModel: { include: { category: true } } },
  },
} satisfies Prisma.PurchaseOrderInclude;
export type ReceivingOrder = Prisma.PurchaseOrderGetPayload<{ include: typeof orderInclude }>;

@Injectable()
export class ReceiptSupport {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly clock: ClockService,
    private readonly context: RequestContext,
  ) {}

  get db() {
    return this.prisma.client;
  }

  async lockOrder(id: string): Promise<ReceivingOrder> {
    await this.db.$queryRaw`SELECT id FROM purchase_orders WHERE id = ${id}::uuid FOR UPDATE`;
    const found = await this.db.purchaseOrder.findUnique({ where: { id }, select: { purchaseRequestId: true } });
    if (!found) throw ApiError.notFound('Purchase order');
    await this.db.$queryRaw`SELECT id FROM purchase_requests WHERE id = ${found.purchaseRequestId}::uuid FOR UPDATE`;
    return this.db.purchaseOrder.findUniqueOrThrow({ where: { id }, include: orderInclude });
  }

  async assertNoShortClose(orderId: string) {
    const pending = await this.db.approval.findFirst({ where: { subjectType: 'PO_SHORT_CLOSE', subjectId: orderId, status: { in: ['PENDING', 'ESCALATED'] } }, select: { id: true } });
    if (pending) throw ApiError.conflict('Short-close approval is pending for this purchase order', { approvalId: pending.id });
  }

  async lockLicenses(ids: string[]): Promise<void> {
    if (ids.length) await this.db.$queryRaw`SELECT id FROM software_licenses WHERE id = ANY(${ids}::uuid[]) ORDER BY id FOR UPDATE`;
  }

  async lockModels(ids: string[]): Promise<void> {
    if (ids.length) await this.db.$queryRaw`SELECT id FROM item_models WHERE id = ANY(${ids}::uuid[]) ORDER BY id FOR NO KEY UPDATE`;
  }

  async record(event: Parameters<AuditService['record']>[0], actorId: string) {
    return this.audit.record({ ...event, actor: this.context.actor ?? { type: 'USER', id: actorId, name: 'Purchasing' } });
  }

  async notify(type: NotificationType, recipients: string[], input: { id: string; entity: string; title: string; message: string; link: string; dedupe?: string }) {
    if (!recipients.length) return;
    await this.db.notification.createMany({
      data: [...new Set(recipients)].map((userId) => ({
        userId,
        type,
        title: input.title,
        message: input.message.slice(0, 500),
        link: input.link,
        entityType: input.entity,
        entityId: input.id,
        dedupeKey: input.dedupe ?? `${type}:${input.id}`,
      })),
      skipDuplicates: true,
    });
  }

  async roleRecipients(codes: string[]) {
    return (
      await this.db.user.findMany({
        where: { status: 'ACTIVE', userRolesByUser: { some: { role: { code: { in: codes }, archivedAt: null } } } },
        select: { id: true },
      })
    ).map((u) => u.id);
  }

  async flagExcess(error: ApiError, actorId: string) {
    const { purchaseOrderId, purchaseOrderLineId, excess } = error.details as { purchaseOrderId: string; purchaseOrderLineId: string; excess: string };
    await this.prisma.runInNewTx(async () => {
      const order = await this.lockOrder(purchaseOrderId);
      await this.db.purchaseOrderLine.update({ where: { id: purchaseOrderLineId }, data: { flaggedForReview: true } });
      await this.notify('RECEIPT_EXCESS', [order.purchaseRequest.requesterId, ...(await this.roleRecipients(['FINANCE']))], {
        id: order.id,
        entity: 'PurchaseOrder',
        title: 'Receipt exceeds order',
        message: `Receipt on ${displayNumber('PO', order.number)} exceeded the order by ${excess}. Review the purchase order line.`,
        link: `/purchases/orders/${order.id}`,
        dedupe: `RECEIPT_EXCESS:${order.id}:${dayKey(this.clock.now())}`,
      });
      await this.record({ action: 'receipt.post.denied', entityType: 'PurchaseOrder', entityId: order.id, outcome: 'DENIED', after: { ...error.details, errorCode: error.code } }, actorId);
    });
  }

  async updateStatuses(order: ReceivingOrder) {
    const { id, purchaseRequestId, status } = order;
    if (status === 'SHORT_CLOSED') return;
    const lines = await this.db.purchaseOrderLine.findMany({ where: { purchaseOrderId: id }, select: { quantityReceived: true, quantityOrdered: true } });
    const full = lines.every((l) => l.quantityReceived.eq(l.quantityOrdered));
    const any = lines.some((l) => l.quantityReceived.gt(0));
    const receiptStatus = full ? 'RECEIVED' : any ? 'PARTIALLY_RECEIVED' : null;
    await this.db.purchaseOrder.update({ where: { id }, data: { status: receiptStatus ?? 'ISSUED', version: { increment: 1 } } });
    await this.db.purchaseRequest.update({ where: { id: purchaseRequestId }, data: { status: receiptStatus ?? 'ORDERED', version: { increment: 1 } } });
  }
}
