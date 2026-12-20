import { Injectable, OnModuleInit } from '@nestjs/common';
import { ApprovalNotifier } from '../approvals/approval-notifier';
import { ApprovalSubjectHandler, ApprovalSubjectInfo, ApprovalSubjectRegistry, DecisionContext } from '../approvals/approval-subject';
import { AuditAction } from '../audit/audit-actions';
import { AuditService } from '../audit/audit.service';
import { ApiError } from '../common/api-error';
import { PrismaService } from '../prisma/prisma.service';
import { PURCHASE_APPROVE, PurchaseAccess } from './purchase-access.service';
import { poNumber, totals } from './purchase-math';

@Injectable()
export class PurchaseShortClose implements ApprovalSubjectHandler, OnModuleInit {
  readonly subject = 'PO_SHORT_CLOSE' as const;
  readonly approveCode = PURCHASE_APPROVE;

  constructor(
    private readonly prisma: PrismaService,
    private readonly registry: ApprovalSubjectRegistry,
    private readonly notifier: ApprovalNotifier,
    private readonly access: PurchaseAccess,
    private readonly audit: AuditService,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  async lock(id: string): Promise<void> {
    await this.access.lockOrder(id);
    const row = await this.prisma.client.purchaseOrder.findUnique({ where: { id }, select: { purchaseRequestId: true } });
    if (row) await this.access.lockRequest(row.purchaseRequestId);
  }

  async load(id: string): Promise<ApprovalSubjectInfo | null> {
    const row = await this.prisma.client.purchaseOrder.findUnique({
      where: { id },
      include: { purchaseRequest: { select: { departmentId: true, requesterId: true } } },
    });
    if (!row) return null;
    return {
      subject: this.subject,
      id,
      number: poNumber(row.number),
      status: row.status,
      pending: row.status === 'PARTIALLY_RECEIVED' && row.closedShortById !== null && row.closedShortAt === null,
      requesterId: row.closedShortById ?? row.purchaseRequest.requesterId,
      departmentId: row.purchaseRequest.departmentId,
      categoryId: null,
      requestTypeId: null,
      amount: row.closedShortValue?.toNumber() ?? 0,
      summary: row.closedShortReason?.slice(0, 80) ?? 'Short-close purchase order',
      link: `/purchases/orders/${id}`,
    };
  }

  async onSubmitted(): Promise<void> {
    // The request is represented by the draft close fields and the saved approval rows.
  }

  async onApproved(info: ApprovalSubjectInfo, ctx: DecisionContext): Promise<void> {
    await this.apply(info.id, ctx.now);
    await this.audit.record({
      action: AuditAction.PURCHASE_ORDER_SHORTCLOSE_APPROVE,
      entityType: 'purchase_order',
      entityId: info.id,
      before: { status: info.status },
      after: { status: 'SHORT_CLOSED', approvalId: ctx.approval.approvalId, decidedById: ctx.decidedById },
      reason: ctx.comment,
    });
  }

  async onRejected(info: ApprovalSubjectInfo, ctx: DecisionContext): Promise<void> {
    const row = await this.prisma.client.purchaseOrder.update({
      where: { id: info.id },
      data: { closedShortById: null, closedShortReason: null, closedShortValue: null, version: { increment: 1 } },
      select: { number: true, status: true },
    });
    await this.notifier.notify({
      userId: info.requesterId,
      type: 'PURCHASE_DECIDED',
      title: `${poNumber(row.number)} short close rejected`,
      message: ctx.comment ?? 'The short-close request was rejected.',
      key: `shortclose:${ctx.approval.approvalId}`,
      link: info.link,
      entityType: 'purchase_order',
      entityId: info.id,
    });
    await this.audit.record({
      action: AuditAction.PURCHASE_ORDER_SHORTCLOSE_REJECT,
      entityType: 'purchase_order',
      entityId: info.id,
      before: { status: info.status, approvalPending: true },
      after: { status: row.status, approvalId: ctx.approval.approvalId, decidedById: ctx.decidedById },
      reason: ctx.comment,
    });
  }

  async apply(id: string, now: Date): Promise<void> {
    const db = this.prisma.client;
    const order = await db.purchaseOrder.findUniqueOrThrow({
      where: { id },
      include: {
        purchaseOrderLinesByPurchaseOrder: true,
        purchaseRequest: { select: { requesterId: true, requestId: true, request: { select: { requesterId: true, beneficiaryId: true } } } },
      },
    });
    if (order.status !== 'PARTIALLY_RECEIVED' || !order.closedShortReason || !order.closedShortValue) {
      throw new ApiError('INVALID_TRANSITION', 'The order is no longer waiting for short close');
    }
    const open = order.purchaseOrderLinesByPurchaseOrder.map((line) => ({ ...line, quantity: line.quantityOrdered.minus(line.quantityReceived) }));
    if (!totals(open).gross.eq(order.closedShortValue)) throw ApiError.conflict('The outstanding value changed while short close was pending');
    for (const line of open) {
      if (line.quantity.gt(0)) await db.purchaseOrderLine.update({ where: { id: line.id }, data: { quantityShortClosed: line.quantity } });
    }
    await db.purchaseOrder.update({ where: { id }, data: { status: 'SHORT_CLOSED', closedShortAt: now, version: { increment: 1 } } });
    await db.purchaseRequest.update({ where: { id: order.purchaseRequestId }, data: { status: 'SHORT_CLOSED', version: { increment: 1 } } });

    const original = order.purchaseRequest.request;
    const originalUsers = [original?.requesterId, original?.beneficiaryId];
    const users = new Set([order.purchaseRequest.requesterId, ...(await this.notifier.holdersOf(['FINANCE'])), ...originalUsers.flatMap((user) => (user ? [user] : []))]);
    const number = poNumber(order.number);
    const missing = open.reduce((count, line) => count + line.quantity.toNumber(), 0);
    await this.notifier.notify(
      [...users].map((userId) => ({
        userId,
        type: 'PO_SHORT_CLOSED',
        title: `${number} was closed short`,
        message: `${missing} units will not arrive. Reason: ${order.closedShortReason}`,
        link: order.purchaseRequest.requestId && originalUsers.includes(userId) ? `/requests/${order.purchaseRequest.requestId}` : `/purchases/orders/${id}`,
        key: id,
        entityType: 'purchase_order',
        entityId: id,
      })),
    );
  }
}
