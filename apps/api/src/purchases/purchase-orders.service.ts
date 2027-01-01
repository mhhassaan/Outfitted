import { Injectable } from '@nestjs/common';
import { Prisma, PurchaseOrderStatus } from '@prisma/client';
import PDFDocument from 'pdfkit';
import { isUUID } from 'class-validator';
import { ApprovalEngine } from '../approvals/approval-engine.service';
import { LIVE_STATUSES } from '../approvals/approval-subject';
import { oneOf, parseListQuery } from '../approvals/list-query';
import { AuditAction } from '../audit/audit-actions';
import { AuditService } from '../audit/audit.service';
import { ApiError } from '../common/api-error';
import { ClockService } from '../common/clock.service';
import { parseSort, toPage } from '../common/pagination';
import type { Principal } from '../common/permissions';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { PURCHASE_CREATE, PURCHASE_RECEIVE, PurchaseAccess } from './purchase-access.service';
import { companyDate, draftOnly, parseDate, poNumber, pricesFor, purchaseSearch, reason, totals } from './purchase-math';
import { PurchaseShortClose } from './purchase-short-close.handler';
import { ORDER_INCLUDE, ORDER_LIST_INCLUDE, OrderRow, PurchaseViews, orderHeader } from './purchase-view';
import type { ChangeOrderBody, PurchaseReasonBody } from './purchases.dto';

@Injectable()
export class PurchaseOrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly clock: ClockService,
    private readonly settings: SettingsService,
    private readonly engine: ApprovalEngine,
    private readonly access: PurchaseAccess,
    private readonly views: PurchaseViews,
    private readonly shortClosing: PurchaseShortClose,
  ) {}

  private get db() {
    return this.prisma.client;
  }

  async list(raw: Record<string, unknown>, principal: Principal) {
    const query = parseListQuery(raw, ['status', 'vendorId']);
    const status = oneOf('status', query.filter.status, Object.values(PurchaseOrderStatus));
    const vendorId = query.filter.vendorId;
    if (vendorId?.some((id) => !isUUID(id))) throw new ApiError('INVALID_FILTER', 'vendorId must be a UUID');
    const sort = parseSort(query.sort, ['createdAt', 'number', 'status', 'total'], [{ field: 'createdAt', direction: 'desc' }]);
    const search = query.q ? purchaseSearch(query.q, 'PO') : undefined;
    const where: Prisma.PurchaseOrderWhereInput = {
      AND: [
        await this.access.orderWhere(principal),
        { status: status && { in: status }, vendorId: vendorId && { in: vendorId } },
        ...(query.q ? [{ OR: [...(search === undefined ? [] : [{ number: search }]), { vendor: { name: { contains: query.q, mode: 'insensitive' as const } } }] }] : []),
      ],
    };
    const [rows, count] = await Promise.all([
      this.db.purchaseOrder.findMany({
        where,
        include: ORDER_LIST_INCLUDE,
        orderBy: [...sort.map((entry) => ({ [entry.field]: entry.direction })), { id: 'asc' }],
        skip: query.page.skip,
        take: query.page.take,
      }),
      this.db.purchaseOrder.count({ where }),
    ]);
    return toPage(rows.map(orderHeader), count, query.page);
  }

  async get(id: string, principal: Principal) {
    return this.views.order(await this.readable(id, principal));
  }

  private async readable(id: string, principal: Principal) {
    const row = await this.db.purchaseOrder.findFirst({ where: { AND: [{ id }, await this.access.orderWhere(principal)] }, include: ORDER_INCLUDE });
    if (!row) throw ApiError.notFound('Purchase order');
    return row;
  }

  private async writable(id: string, principal: Principal, permission = PURCHASE_CREATE) {
    const where = { AND: [{ id }, await this.access.orderWhere(principal, permission, false)] };
    const found = await this.db.purchaseOrder.findFirst({ where, select: { purchaseRequestId: true } });
    if (!found) {
      // A reader who lacks the write permission is refused, not told the order does not exist.
      if (await this.db.purchaseOrder.findFirst({ where: { AND: [{ id }, await this.access.orderWhere(principal)] }, select: { id: true } })) {
        throw ApiError.forbidden('You do not have permission to change this purchase order');
      }
      throw ApiError.notFound('Purchase order');
    }
    // Receipts, cancellations and short-close decisions use the same order then request lock order.
    await this.access.lockOrder(id);
    await this.access.lockRequest(found.purchaseRequestId);
    const row = await this.db.purchaseOrder.findFirst({ where, include: ORDER_INCLUDE });
    if (!row) throw ApiError.notFound('Purchase order');
    return row;
  }

  private async detail(id: string) {
    return this.views.order(await this.db.purchaseOrder.findUniqueOrThrow({ where: { id }, include: ORDER_INCLUDE }));
  }

  private async approvedRequest(order: OrderRow) {
    const request = await this.db.purchaseRequest.findUniqueOrThrow({ where: { id: order.purchaseRequestId } });
    if (request.status !== 'APPROVED') throw new ApiError('NOT_FULLY_APPROVED', 'The purchase request must be fully approved', { status: request.status });
    return request;
  }

  async update(id: string, body: ChangeOrderBody, principal: Principal, version?: number) {
    return this.prisma.runInTx(async () => {
      const order = await this.writable(id, principal);
      draftOnly(order.status);
      if (version !== undefined && order.version !== version) throw ApiError.conflict('The purchase order changed', { version: order.version });
      await this.approvedRequest(order);
      const expectedDelivery = body.expectedDelivery ? parseDate(body.expectedDelivery, 'expectedDelivery') : (body.expectedDelivery ?? undefined);
      if (expectedDelivery && expectedDelivery < companyDate(this.clock.now())) throw ApiError.validation([{ field: 'expectedDelivery', message: 'must be on or after the order date' }]);
      const lines = pricesFor(order.purchaseOrderLinesByPurchaseOrder, body.lines ?? []);
      const value = totals(lines.map(({ line, price, rate }) => ({ quantity: line.quantityOrdered, unitPrice: price ?? line.unitPrice, taxRate: rate })));
      for (const { line, price, rate } of lines) {
        if (price !== undefined || !rate.eq(line.taxRate)) await this.db.purchaseOrderLine.update({ where: { id: line.id }, data: { unitPrice: price, taxRate: rate } });
      }
      const withholding = value.gross.mul(order.withholdingTaxRate).div(100).toDecimalPlaces(2);
      await this.db.purchaseOrder.update({
        where: { id },
        data: {
          expectedDelivery: body.expectedDelivery === null ? null : expectedDelivery,
          subtotal: value.net,
          taxAmount: value.salesTax,
          total: value.gross,
          withholdingTaxAmount: withholding,
          netPayable: value.gross.minus(withholding),
          version: { increment: 1 },
        },
      });
      await this.audit.record({
        action: AuditAction.PURCHASE_ORDER_UPDATE,
        entityType: 'purchase_order',
        entityId: id,
        before: { total: order.total, expectedDelivery: order.expectedDelivery },
        after: { total: value.gross, expectedDelivery, lines: body.lines },
      });
      return this.detail(id);
    });
  }

  async issue(id: string, principal: Principal) {
    return this.prisma.runInTx(async () => {
      const order = await this.writable(id, principal);
      draftOnly(order.status);
      const request = await this.approvedRequest(order);
      const now = this.clock.now();
      if (order.expectedDelivery && order.expectedDelivery < companyDate(now)) throw ApiError.validation([{ field: 'expectedDelivery', message: 'must be on or after the issue date' }]);
      const tolerance = await this.settings.get<number>('po.priceTolerancePercent');
      if (order.total.gt(request.totalEstimate.mul(new Prisma.Decimal(tolerance).div(100).add(1)))) {
        for (const line of order.purchaseOrderLinesByPurchaseOrder) {
          await this.db.purchaseRequestLine.update({
            where: { id: line.purchaseRequestLineId },
            data: { estimatedUnitCost: line.unitPrice, taxRate: line.taxRate },
          });
        }
        await this.db.purchaseRequest.update({
          where: { id: request.id },
          data: { subtotalEstimate: order.subtotal, taxEstimate: order.taxAmount, totalEstimate: order.total },
        });
        const chain = await this.engine.submit('PURCHASE', request.id);
        await this.audit.record({
          action: AuditAction.PURCHASE_REQUEST_SUBMIT,
          entityType: 'purchase_request',
          entityId: request.id,
          before: { status: request.status, gross: request.totalEstimate },
          after: { status: 'PENDING_APPROVAL', gross: order.total, orderId: id, chain: this.engine.chainAuditShape(chain.plan) },
          reason: 'Order price exceeds purchase approval tolerance',
        });
        return this.detail(id);
      }

      const decisions = await this.db.approval.findMany({
        where: { subjectType: 'PURCHASE', subjectId: request.id, status: 'APPROVED', amountSnapshot: request.totalEstimate },
        select: { decidedById: true },
      });
      const deciders = new Set(decisions.flatMap((approval) => (approval.decidedById ? [approval.decidedById] : [])));
      if (!deciders.size) throw new ApiError('NOT_FULLY_APPROVED', 'The purchase request has no recorded approval');
      if (deciders.size === 1 && (deciders.has(order.createdById ?? '') || deciders.has(principal.userId))) {
        throw ApiError.businessRule('FR-PUR-018', 'The order creator or issuer cannot be the only person who approved the purchase');
      }
      await this.db.purchaseOrder.update({
        where: { id },
        data: { status: 'ISSUED', issuedAt: now, issuedById: principal.userId, version: { increment: 1 } },
      });
      await this.db.purchaseRequest.update({ where: { id: request.id }, data: { status: 'ORDERED', version: { increment: 1 } } });
      await this.audit.record({
        action: AuditAction.PURCHASE_ORDER_ISSUE,
        entityType: 'purchase_order',
        entityId: id,
        before: { status: order.status },
        after: { status: 'ISSUED', number: order.number, gross: order.total, purchaseRequestId: request.id },
      });
      return this.detail(id);
    });
  }

  async cancel(id: string, body: PurchaseReasonBody, principal: Principal) {
    const note = reason(body.reason);
    return this.prisma.runInTx(async () => {
      const order = await this.writable(id, principal);
      if (!['DRAFT', 'ISSUED'].includes(order.status) || order.goodsReceiptsByPurchaseOrder.length) {
        throw new ApiError('INVALID_TRANSITION', 'Only a draft or issued order with no receipt can be cancelled', { status: order.status });
      }
      if (order.status === 'ISSUED') {
        await this.db.purchaseRequest.update({ where: { id: order.purchaseRequestId }, data: { status: 'CANCELLED', version: { increment: 1 } } });
      } else if (order.purchaseRequest.status === 'PENDING_APPROVAL') {
        await this.engine.cancelOpen('PURCHASE', order.purchaseRequestId);
        await this.db.purchaseRequest.update({ where: { id: order.purchaseRequestId }, data: { status: 'CANCELLED', version: { increment: 1 } } });
      }
      await this.db.purchaseOrder.update({ where: { id }, data: { status: 'CANCELLED', version: { increment: 1 } } });
      await this.audit.record({
        action: AuditAction.PURCHASE_ORDER_CANCEL,
        entityType: 'purchase_order',
        entityId: id,
        before: { status: order.status },
        after: { status: 'CANCELLED', purchaseRequestId: order.purchaseRequestId },
        reason: note,
      });
      return this.detail(id);
    });
  }

  async shortClose(id: string, body: PurchaseReasonBody, principal: Principal) {
    const note = reason(body.reason);
    return this.prisma.runInTx(async () => {
      const order = await this.writable(id, principal, PURCHASE_RECEIVE);
      if (order.status !== 'PARTIALLY_RECEIVED') throw new ApiError('INVALID_TRANSITION', 'Only a partially received order can be short-closed', { status: order.status });
      const pending = await this.db.approval.count({ where: { subjectType: 'PO_SHORT_CLOSE', subjectId: id, status: { in: [...LIVE_STATUSES] } } });
      if (pending) throw ApiError.conflict('Short close is already waiting for approval');
      const { gross } = totals(
        order.purchaseOrderLinesByPurchaseOrder.map((line) => ({
          quantity: line.quantityOrdered.minus(line.quantityReceived),
          unitPrice: line.unitPrice,
          taxRate: line.taxRate,
        })),
      );
      const limit = await this.settings.get<number>('purchase.shortCloseApprovalAmount');
      await this.db.purchaseOrder.update({
        where: { id },
        data: { closedShortById: principal.userId, closedShortReason: note, closedShortValue: gross, version: { increment: 1 } },
      });
      const chain = gross.gt(limit) ? await this.engine.submit('PO_SHORT_CLOSE', id) : null;
      if (!chain) await this.shortClosing.apply(id, this.clock.now());
      await this.audit.record({
        action: AuditAction.PURCHASE_ORDER_SHORTCLOSE,
        entityType: 'purchase_order',
        entityId: id,
        reason: note,
        before: { status: order.status },
        after: { status: chain ? order.status : 'SHORT_CLOSED', gross, approvalPending: !!chain, ...(chain ? { chain: this.engine.chainAuditShape(chain.plan) } : {}) },
      });
      return this.detail(id);
    });
  }

  async pdf(id: string, principal: Principal) {
    const order = await this.readable(id, principal);
    const filename = poNumber(order.number) + '.pdf';
    const doc = new PDFDocument({ size: 'A4', margin: 48, info: { Title: poNumber(order.number) } });
    const buffer = new Promise<Buffer>((resolve, reject) => {
      const chunks: Buffer[] = [];
      doc.on('data', (chunk: Buffer) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);
    });
    doc.font('Helvetica-Bold').fontSize(22).text(poNumber(order.number));
    doc.font('Helvetica').fontSize(11).text(`Purchase order | ${order.status}`).moveDown();
    doc.text(`Vendor: ${order.vendor.name}`);
    if (order.vendor.address) doc.text(order.vendor.address);
    doc.text(`NTN: ${order.vendor.taxNumber || 'Missing'}`);
    doc.text(`Expected delivery: ${order.expectedDelivery?.toISOString().slice(0, 10) ?? 'Pending'}`);
    if (order.paymentTerms) doc.text(`Payment terms: ${order.paymentTerms}`);
    doc.moveDown();
    for (const line of order.purchaseOrderLinesByPurchaseOrder) {
      const lineTotals = totals([{ quantity: line.quantityOrdered, unitPrice: line.unitPrice, taxRate: line.taxRate }]);
      doc.font('Helvetica-Bold').text(line.description);
      doc
        .font('Helvetica')
        .text(`${line.quantityOrdered} × ${order.currency.trim()} ${line.unitPrice.toFixed(2)} | Sales tax ${line.taxRate}% | ${lineTotals.gross.toFixed(2)} gross`)
        .moveDown(0.5);
    }
    doc.moveDown().font('Helvetica-Bold');
    doc.text(`Net total: ${order.currency.trim()} ${order.subtotal.toFixed(2)}`);
    doc.text(`Sales tax: ${order.currency.trim()} ${order.taxAmount.toFixed(2)}`);
    doc.text(`Gross total: ${order.currency.trim()} ${order.total.toFixed(2)}`);
    doc.end();
    const data = await buffer;
    await this.audit.record({ action: AuditAction.EXPORT_PDF, entityType: 'purchase_order', entityId: id, after: { filename, number: order.number } });
    return { filename, data };
  }
}
