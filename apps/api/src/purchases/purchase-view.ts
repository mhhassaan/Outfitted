import { Injectable } from '@nestjs/common';
import type { ApprovalSubject, Prisma, PurchaseQuote } from '@prisma/client';
import { APPROVAL_INCLUDE, toApprovalView, type ApprovalView } from '../approvals/approval-view';
import { LIVE_STATUSES } from '../approvals/approval-subject';
import type { Principal } from '../common/permissions';
import { previousItemModelPrices } from '../master/item-models/item-model-price-history';
import { canReadCost, MPerm } from '../master/master.util';
import { PrismaService } from '../prisma/prisma.service';
import { invoicedTotals, poNumber, totals } from './purchase-math';

const vendor = { select: { id: true, name: true, taxNumber: true, address: true, paymentTerms: true, withholdingRate: true } } as const;
const chronological = [{ createdAt: 'asc' as const }, { id: 'asc' as const }];
const item = {
  select: {
    id: true,
    name: true,
    categoryId: true,
    category: { select: { kind: true } },
    isSerialised: true,
    packSize: true,
    purchaseUnit: true,
    unit: true,
  },
} as const;
const license = { select: { id: true, name: true, categoryId: true } } as const;
const quoteVendor = { vendor } as const;

export const PURCHASE_LIST_INCLUDE = {
  vendor,
  department: { select: { id: true, name: true } },
  requester: { select: { id: true, name: true } },
} satisfies Prisma.PurchaseRequestInclude;

export const ORDER_LIST_INCLUDE = {
  vendor,
  purchaseRequest: { select: { id: true, number: true, requesterId: true, status: true } },
} satisfies Prisma.PurchaseOrderInclude;

export const ORDER_INCLUDE = {
  ...ORDER_LIST_INCLUDE,
  purchaseOrderLinesByPurchaseOrder: { include: { itemModel: item, softwareLicense: license }, orderBy: chronological },
  goodsReceiptsByPurchaseOrder: {
    orderBy: chronological,
    include: {
      goodsReceiptLinesByGoodsReceipt: {
        orderBy: chronological,
        include: { vendorReturnsByGoodsReceiptLine: { orderBy: chronological } },
      },
    },
  },
} satisfies Prisma.PurchaseOrderInclude;

export const PURCHASE_INCLUDE = {
  ...PURCHASE_LIST_INCLUDE,
  purchaseRequestLinesByPurchaseRequest: { include: { itemModel: { select: { ...item.select, lastUnitPrice: true, lastUnitPriceAt: true } }, softwareLicense: license }, orderBy: chronological },
  purchaseQuotesByPurchaseRequest: { include: quoteVendor, orderBy: chronological },
  purchaseOrdersByPurchaseRequest: { include: ORDER_INCLUDE, orderBy: chronological },
} satisfies Prisma.PurchaseRequestInclude;

export type PurchaseRow = Prisma.PurchaseRequestGetPayload<{ include: typeof PURCHASE_INCLUDE }>;
export type OrderRow = Prisma.PurchaseOrderGetPayload<{ include: typeof ORDER_INCLUDE }>;
type RequestHeader = Prisma.PurchaseRequestGetPayload<{ include: typeof PURCHASE_LIST_INCLUDE }>;
type OrderHeader = Prisma.PurchaseOrderGetPayload<{ include: typeof ORDER_LIST_INCLUDE }>;

export function purchaseHeader(row: RequestHeader) {
  return { ...row, totals: { net: row.subtotalEstimate, salesTax: row.taxEstimate, gross: row.totalEstimate } };
}

export function orderHeader(row: OrderHeader) {
  return { ...row, poNumber: poNumber(row.number), vendorMissingNtn: !row.vendor.taxNumber?.trim(), totals: { net: row.subtotal, salesTax: row.taxAmount, gross: row.total } };
}

export function quoteView<T extends PurchaseQuote>(quote: T) {
  return { ...quote, selected: quote.isSelected };
}

function orderView(row: OrderRow, shortCloseApprovals: ApprovalView[]) {
  const { purchaseOrderLinesByPurchaseOrder: lines, goodsReceiptsByPurchaseOrder, ...header } = row;
  const receipts = goodsReceiptsByPurchaseOrder.map(({ goodsReceiptLinesByGoodsReceipt, ...receipt }) => ({
    ...receipt,
    lines: goodsReceiptLinesByGoodsReceipt.map(({ vendorReturnsByGoodsReceiptLine, ...line }) => ({ ...line, vendorReturns: vendorReturnsByGoodsReceiptLine })),
  }));
  return {
    ...orderHeader(header),
    lines,
    receipts,
    invoiced: invoicedTotals(goodsReceiptsByPurchaseOrder),
    shortCloseApprovals,
    shortClosePending: shortCloseApprovals.some((approval) => LIVE_STATUSES.includes(approval.status)),
    outstandingGross: totals(
      lines.map((line) => ({
        quantity: line.quantityOrdered.minus(line.quantityReceived).minus(line.quantityShortClosed),
        unitPrice: line.unitPrice,
        taxRate: line.taxRate,
      })),
    ).gross,
  };
}

@Injectable()
export class PurchaseViews {
  constructor(private readonly prisma: PrismaService) {}

  async approvals(subject: ApprovalSubject, ids: string[]) {
    if (!ids.length) return [];
    const steps = await this.prisma.client.approval.findMany({
      where: { subjectType: subject, subjectId: { in: ids } },
      include: APPROVAL_INCLUDE,
      orderBy: [{ stepOrder: 'asc' }, { attempt: 'asc' }],
    });
    return steps.map(toApprovalView);
  }

  async order(row: OrderRow) {
    return orderView(row, await this.approvals('PO_SHORT_CLOSE', [row.id]));
  }

  async request(row: PurchaseRow, principal: Principal) {
    const { purchaseRequestLinesByPurchaseRequest, purchaseQuotesByPurchaseRequest, purchaseOrdersByPurchaseRequest, ...header } = row;
    const cost = canReadCost(principal, MPerm.PURCHASES_READ, MPerm.CATALOGUE_MANAGE);
    const itemIds = [...new Set(purchaseRequestLinesByPurchaseRequest.flatMap((line) => (line.itemModelId ? [line.itemModelId] : [])))];
    const [approvals, shortCloses, priceHistory] = await Promise.all([
      this.approvals('PURCHASE', [row.id]),
      this.approvals(
        'PO_SHORT_CLOSE',
        purchaseOrdersByPurchaseRequest.map((order) => order.id),
      ),
      previousItemModelPrices(this.prisma.client, cost ? itemIds : []),
    ]);
    const lines = purchaseRequestLinesByPurchaseRequest.map((line) => {
      if (!line.itemModel) return line;
      const { lastUnitPrice, lastUnitPriceAt, ...itemModel } = line.itemModel;
      return { ...line, itemModel: { ...itemModel, ...(cost ? { lastUnitPrice, lastUnitPriceAt, previousUnitPrices: priceHistory.get(itemModel.id) ?? [] } : {}) } };
    });
    const orders = purchaseOrdersByPurchaseRequest.map((order) =>
      orderView(
        order,
        shortCloses.filter((step) => step.subjectId === order.id),
      ),
    );
    const timeline = [
      ...approvals.map((step) => ({ type: 'APPROVAL', id: step.id, status: step.status, at: step.decidedAt ?? step.createdAt, reason: step.comment })),
      ...shortCloses.map((step) => ({ type: 'SHORT_CLOSE_APPROVAL', id: step.id, status: step.status, at: step.decidedAt ?? step.createdAt, reason: step.comment })),
      ...orders.flatMap((order) => [
        ...(order.issuedAt ? [{ type: 'ORDER_ISSUED', id: order.id, at: order.issuedAt.toISOString(), status: 'ISSUED', reason: null }] : []),
        ...(order.closedShortAt ? [{ type: 'SHORT_CLOSED', id: order.id, at: order.closedShortAt.toISOString(), status: 'SHORT_CLOSED', reason: order.closedShortReason }] : []),
        ...order.receipts.flatMap((receipt) => [
          { type: 'RECEIPT', id: receipt.id, at: receipt.receivedAt.toISOString(), status: 'POSTED', reason: receipt.note },
          ...(receipt.reversedAt ? [{ type: 'RECEIPT_REVERSED', id: receipt.id, at: receipt.reversedAt.toISOString(), status: 'REVERSED', reason: receipt.reversalReason }] : []),
          ...receipt.lines.flatMap((line) =>
            line.vendorReturns.map((item) => ({
              type: 'VENDOR_RETURN',
              id: item.id,
              at: item.createdAt.toISOString(),
              status: item.status,
              reason: item.reason,
            })),
          ),
        ]),
      ]),
    ].sort((a, b) => a.at.localeCompare(b.at));
    return { ...purchaseHeader(header), lines, quotes: purchaseQuotesByPurchaseRequest.map(quoteView), orders, approvals, timeline };
  }
}
