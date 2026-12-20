import { Injectable } from '@nestjs/common';
import { GoodsReceiptStatus, Prisma, VendorReturnStatus } from '@prisma/client';
import { flatQuery } from '../assets/flat-query';
import { scopeFor } from '../auth/scope';
import { ApiError } from '../common/api-error';
import { parseFilters, parsePagination, parseSort, toPage } from '../common/pagination';
import type { Principal } from '../common/permissions';
import { PrismaService } from '../prisma/prisma.service';
import { PurchaseAccess, PURCHASE_READ, PURCHASE_RECEIVE } from '../purchases/purchase-access.service';
import { displayNumber } from './receipt-support';

export const RETURN_INCLUDE = {
  vendor: { select: { id: true, name: true } },
  goodsReceiptLine: {
    select: {
      id: true,
      goodsReceiptId: true,
      purchaseOrderLineId: true,
      goodsReceipt: { select: { purchaseOrderId: true, number: true, stockLocationId: true, purchaseOrder: { select: { currency: true } } } },
      purchaseOrderLine: { select: { itemModelId: true, softwareLicenseId: true, description: true } },
    },
  },
} satisfies Prisma.VendorReturnInclude;

const RECEIPT_INCLUDE = {
  purchaseOrder: { select: { id: true, number: true, currency: true, purchaseRequestId: true, vendor: { select: { id: true, name: true } } } },
  receivedBy: { select: { id: true, name: true } },
  stockLocation: { select: { id: true, name: true } },
  goodsReceiptLinesByGoodsReceipt: {
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    include: {
      purchaseOrderLine: { select: { itemModelId: true, softwareLicenseId: true, description: true } },
      location: { select: { id: true, name: true } },
      assetsByGoodsReceiptLine: { select: { id: true, tag: true, serial: true }, orderBy: { tag: 'asc' } },
      stockMovementsByGoodsReceiptLine: { select: { id: true, type: true, quantity: true } },
      vendorReturnsByGoodsReceiptLine: { select: { id: true, number: true, status: true, quantity: true } },
    },
  },
} satisfies Prisma.GoodsReceiptInclude;

type ReturnRecord = Prisma.VendorReturnGetPayload<{ include: typeof RETURN_INCLUDE }>;
type ReceiptRecord = Prisma.GoodsReceiptGetPayload<{ include: typeof RECEIPT_INCLUDE }>;
const ATTACHMENT_SELECT = {
  id: true,
  fileName: true,
  mimeType: true,
  sizeBytes: true,
  kind: true,
  createdAt: true,
  ownerId: true,
  ownerType: true,
  uploadedById: true,
} satisfies Prisma.AttachmentSelect;
type AttachmentRecord = Prisma.AttachmentGetPayload<{ select: typeof ATTACHMENT_SELECT }>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function filterValues<T extends string>(filters: Record<string, string[]>, field: string, valid: (s: string) => boolean): T[] | undefined {
  const values = filters[field];
  if (values?.some((s) => !valid(s))) throw new ApiError('INVALID_FILTER', `Invalid ${field} filter`, { field: `filter[${field}]` });
  return values as T[] | undefined;
}

function listParams(raw: Record<string, unknown>, fields: readonly string[], sortFields: string[], defaultSort: string) {
  const input = Object.fromEntries(Object.entries(raw).map(([k, v]) => [fields.includes(k) ? `filter[${k}]` : k, v]));
  const q = flatQuery(input);
  if (q.customFields) throw new ApiError('INVALID_FILTER', 'Custom field filters are unavailable here');
  const orderBy = parseSort(q.sort, sortFields, [{ field: defaultSort, direction: 'desc' }]).map(({ field, direction }) => ({ [field]: direction }));
  return { paging: parsePagination(q), filters: parseFilters({ filter: q.filter }, fields), q: q.q?.trim(), orderBy: [...orderBy, { id: 'asc' as const }] };
}

function attachmentView({ fileName, sizeBytes, mimeType, ...row }: AttachmentRecord) {
  return { ...row, name: fileName, size: sizeBytes, contentType: mimeType };
}

function receiptView(row: ReceiptRecord, attachments: AttachmentRecord[] = []) {
  const { goodsReceiptLinesByGoodsReceipt, ...base } = row;
  return {
    ...base,
    attachments: attachments.map(attachmentView),
    displayNumber: displayNumber('GR', row.number),
    currency: row.purchaseOrder.currency,
    vendor: row.purchaseOrder.vendor,
    purchaseRequestId: row.purchaseOrder.purchaseRequestId,
    orderNumber: row.purchaseOrder.number,
    vendorMissingNtn: row.vendorTaxNumberMissing,
    invoiceSubtotal: row.invoiceSubtotal?.toString() ?? null,
    invoiceTaxAmount: row.invoiceTaxAmount?.toString() ?? null,
    withholdingTaxRate: row.withholdingTaxRate.toString(),
    withholdingTaxAmount: row.withholdingTaxAmount.toString(),
    netPayable: row.netPayable.toString(),
    lines: goodsReceiptLinesByGoodsReceipt.map(({ purchaseOrderLine, assetsByGoodsReceiptLine, stockMovementsByGoodsReceiptLine, vendorReturnsByGoodsReceiptLine, ...line }) => ({
      ...line,
      ...purchaseOrderLine,
      assets: assetsByGoodsReceiptLine,
      movements: stockMovementsByGoodsReceiptLine,
      vendorReturns: vendorReturnsByGoodsReceiptLine,
      quantityReceived: line.quantityReceived.toString(),
      quantityRejected: line.quantityRejected.toString(),
      quantityAccepted: line.quantityReceived.minus(line.quantityRejected).toString(),
      unitCost: line.unitCost.toString(),
      taxRate: line.taxRate.toString(),
      taxAmount: line.taxAmount.toString(),
    })),
  };
}

function returnView(row: ReturnRecord, attachments: AttachmentRecord[] = []) {
  const { goodsReceiptLine, ...base } = row;
  const model = goodsReceiptLine?.purchaseOrderLine;
  return {
    ...base,
    attachments: attachments.map(attachmentView),
    displayNumber: displayNumber('VR', row.number),
    quantity: row.quantity.toString(),
    creditAmount: row.creditAmount?.toString() ?? null,
    currency: goodsReceiptLine?.goodsReceipt.purchaseOrder.currency ?? 'PKR',
    goodsReceiptId: goodsReceiptLine?.goodsReceiptId ?? null,
    purchaseOrderId: goodsReceiptLine?.goodsReceipt.purchaseOrderId ?? null,
    itemModelId: row.itemModelId ?? model?.itemModelId ?? null,
    stockLocationId: row.stockLocationId ?? goodsReceiptLine?.goodsReceipt.stockLocationId ?? null,
    lines: [
      {
        goodsReceiptLineId: row.goodsReceiptLineId,
        purchaseOrderLineId: goodsReceiptLine?.purchaseOrderLineId ?? null,
        description: model?.description ?? null,
        quantity: row.quantity.toString(),
        reason: row.reason,
      },
    ],
  };
}

@Injectable()
export class ReceiptReader {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: PurchaseAccess,
  ) {}

  private get db() {
    return this.prisma.client;
  }

  async assertOrderWrite(id: string, principal: Principal) {
    const scope = await this.access.orderWhere(principal, PURCHASE_RECEIVE);
    if (!(await this.db.purchaseOrder.findFirst({ where: { AND: [{ id }, scope] }, select: { id: true } }))) throw ApiError.notFound('Purchase order');
  }

  async findReceipt(id: string, principal: Principal, write = false) {
    const scope = await this.access.orderWhere(principal, write ? PURCHASE_RECEIVE : PURCHASE_READ);
    return this.db.goodsReceipt.findFirst({ where: { id, purchaseOrder: scope }, select: { id: true, purchaseOrderId: true } });
  }

  private async returnScope(principal: Principal, write: boolean): Promise<Prisma.VendorReturnWhereInput> {
    const permission = write ? PURCHASE_RECEIVE : PURCHASE_READ;
    const ownScope = scopeFor(principal, permission);
    if (ownScope === 'ALL') return {};
    const scope = await this.access.orderWhere(principal, permission);
    return { OR: [{ goodsReceiptLine: { goodsReceipt: { purchaseOrder: scope } } }, ...(ownScope ? [{ goodsReceiptLineId: null, createdById: principal.userId }] : [])] };
  }

  async findVendorReturn(id: string, principal: Principal, write = false) {
    return this.db.vendorReturn.findFirst({ where: { AND: [{ id }, await this.returnScope(principal, write)] }, select: { id: true } });
  }

  private attachments(ownerType: 'GOODS_RECEIPT' | 'VENDOR_RETURN', ownerId: string) {
    return this.db.attachment.findMany({ where: { ownerType, ownerId }, select: ATTACHMENT_SELECT, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }] });
  }

  async receipt(id: string) {
    const [row, attachments] = await Promise.all([this.db.goodsReceipt.findUnique({ where: { id }, include: RECEIPT_INCLUDE }), this.attachments('GOODS_RECEIPT', id)]);
    if (!row) throw ApiError.notFound('Goods receipt');
    return receiptView(row, attachments);
  }

  async vendorReturn(id: string) {
    const [row, attachments] = await Promise.all([this.db.vendorReturn.findUnique({ where: { id }, include: RETURN_INCLUDE }), this.attachments('VENDOR_RETURN', id)]);
    if (!row) throw ApiError.notFound('Vendor return');
    return returnView(row, attachments);
  }

  async receipts(raw: Record<string, unknown>, principal: Principal) {
    const { paging, filters, q, orderBy } = listParams(raw, ['purchaseOrderId', 'status'], ['receivedAt', 'createdAt', 'number', 'status'], 'receivedAt');
    const ids = filterValues(filters, 'purchaseOrderId', (s) => UUID.test(s));
    const statuses = filterValues<GoodsReceiptStatus>(filters, 'status', (s) => Object.hasOwn(GoodsReceiptStatus, s));
    const where: Prisma.GoodsReceiptWhereInput = {
      purchaseOrder: await this.access.orderWhere(principal),
      ...(ids && { purchaseOrderId: { in: ids } }),
      ...(statuses && { status: { in: statuses } }),
      ...(q && { OR: [{ invoiceRef: { contains: q, mode: 'insensitive' } }, { purchaseOrder: { vendor: { name: { contains: q, mode: 'insensitive' } } } }] }),
    };
    const [rows, count] = await Promise.all([this.db.goodsReceipt.findMany({ where, include: RECEIPT_INCLUDE, orderBy, skip: paging.skip, take: paging.take }), this.db.goodsReceipt.count({ where })]);
    return toPage(
      rows.map((r) => receiptView(r)),
      count,
      paging,
    );
  }

  async vendorReturns(raw: Record<string, unknown>, principal: Principal) {
    const { paging, filters, q, orderBy } = listParams(raw, ['purchaseOrderId', 'goodsReceiptId', 'vendorId', 'status'], ['createdAt', 'number', 'status', 'sentAt'], 'createdAt');
    const orderIds = filterValues(filters, 'purchaseOrderId', (s) => UUID.test(s));
    const receiptIds = filterValues(filters, 'goodsReceiptId', (s) => UUID.test(s));
    const vendorIds = filterValues(filters, 'vendorId', (s) => UUID.test(s));
    const statuses = filterValues<VendorReturnStatus>(filters, 'status', (s) => Object.hasOwn(VendorReturnStatus, s));
    const where: Prisma.VendorReturnWhereInput = {
      AND: [
        await this.returnScope(principal, false),
        {
          ...(vendorIds && { vendorId: { in: vendorIds } }),
          ...(statuses && { status: { in: statuses } }),
          ...((orderIds || receiptIds) && {
            goodsReceiptLine: {
              ...(receiptIds && { goodsReceiptId: { in: receiptIds } }),
              ...(orderIds && { goodsReceipt: { purchaseOrderId: { in: orderIds } } }),
            },
          }),
          ...(q && { OR: [{ debitNoteRef: { contains: q, mode: 'insensitive' } }, { vendor: { name: { contains: q, mode: 'insensitive' } } }] }),
        },
      ],
    };
    const [rows, count] = await Promise.all([this.db.vendorReturn.findMany({ where, include: RETURN_INCLUDE, orderBy, skip: paging.skip, take: paging.take }), this.db.vendorReturn.count({ where })]);
    return toPage(
      rows.map((r) => returnView(r)),
      count,
      paging,
    );
  }
}
