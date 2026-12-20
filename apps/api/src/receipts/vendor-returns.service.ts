import { Injectable } from '@nestjs/common';
import { Prisma, VendorReturnStatus } from '@prisma/client';
import { ApiError } from '../common/api-error';
import { ClockService } from '../common/clock.service';
import { PrismaService } from '../prisma/prisma.service';
import { StockLedgerService } from '../stock/stock-ledger.service';
import { ReceiptReader } from './receipt-reader.service';
import { CreateVendorReturnDto, UpdateVendorReturnDto } from './receipts.dto';
import { dec, displayNumber, ReceiptSupport, ReceivingOrder, vendorReturnHref } from './receipt-support';

const NEXT = {
  OPEN: ['SENT'],
  SENT: ['CREDITED', 'REPLACED', 'CLOSED'],
  CREDITED: [],
  REPLACED: [],
  CLOSED: [],
} satisfies Record<VendorReturnStatus, VendorReturnStatus[]>;

@Injectable()
export class VendorReturnsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: ClockService,
    private readonly support: ReceiptSupport,
    private readonly stock: StockLedgerService,
    private readonly reader: ReceiptReader,
  ) {}

  private get db() {
    return this.prisma.client;
  }

  async open(data: Prisma.VendorReturnUncheckedCreateInput, order?: ReceivingOrder) {
    const row = await this.db.vendorReturn.create({ data });
    const withReference = row.debitNoteRef ? row : await this.db.vendorReturn.update({ where: { id: row.id }, data: { debitNoteRef: displayNumber('DN', row.number) } });
    const vendorName = order?.vendor.name ?? (await this.db.vendor.findUniqueOrThrow({ where: { id: row.vendorId }, select: { name: true } })).name;
    const recipients = [row.createdById, ...(order ? [order.purchaseRequest.requesterId] : []), ...(await this.support.roleRecipients(['FINANCE', 'ADMIN_STORE']))];
    await this.support.notify('VENDOR_RETURN_OPEN', recipients, {
      id: row.id,
      entity: 'VendorReturn',
      title: 'Vendor return opened',
      link: vendorReturnHref(row.id),
      message: `${row.quantity} units${order ? ` from ${displayNumber('PO', order.number)}` : ''} go back to ${vendorName}. Debit note ${withReference.debitNoteRef}.`,
    });
    return withReference;
  }

  async auditOpen(id: string, actorId: string, after: Record<string, unknown>) {
    await this.support.record({ action: 'vendorreturn.create', entityType: 'VendorReturn', entityId: id, after: { status: 'OPEN', ...after } }, actorId);
  }

  async create(input: CreateVendorReturnDto, actorId: string) {
    const ids = await this.prisma.runInTx(async () => {
      const rows = input.goodsReceiptId ? await this.createAgainstReceipt(input, actorId) : [await this.createAgainstStock(input, actorId)];
      for (const row of rows)
        await this.auditOpen(row.id, actorId, {
          goodsReceiptLineId: row.goodsReceiptLineId,
          vendorId: row.vendorId,
          quantity: row.quantity.toString(),
          reason: row.reason,
          stockMovementId: row.stockMovementId,
        });
      return rows.map((r) => r.id);
    });
    const [first, ...additionalReturns] = await Promise.all(ids.map((id) => this.reader.vendorReturn(id)));
    return additionalReturns.length ? { ...first, additionalReturns } : first;
  }

  private async createAgainstReceipt(input: CreateVendorReturnDto, actorId: string) {
    if (!input.lines?.length || input.stockLocationId || input.itemModelId || input.vendorId || input.reason || input.quantity !== undefined) {
      throw ApiError.validation([{ field: 'lines', message: 'Enter receipt lines and a separate quantity and reason for each line' }]);
    }
    const found = await this.db.goodsReceipt.findUnique({ where: { id: input.goodsReceiptId }, select: { purchaseOrderId: true } });
    if (!found) throw ApiError.notFound('Goods receipt');
    const order = await this.support.lockOrder(found.purchaseOrderId);
    const receipt = await this.db.goodsReceipt.findUniqueOrThrow({
      where: { id: input.goodsReceiptId },
      include: {
        goodsReceiptLinesByGoodsReceipt: { include: { purchaseOrderLine: { include: { itemModel: { include: { category: true } } } } } },
      },
    });
    if (receipt.status !== 'POSTED') throw new ApiError('INVALID_TRANSITION', 'Only posted receipts accept vendor returns');
    const byId = new Map(receipt.goodsReceiptLinesByGoodsReceipt.map((l) => [l.id, l]));
    const lineIds = new Set<string>();
    const inputLines = input.lines.map((line) => {
      const receiptLine = byId.get(line.goodsReceiptLineId);
      if (!receiptLine || lineIds.has(line.goodsReceiptLineId)) throw ApiError.validation([{ field: 'lines', message: 'Choose each line at most once from the posted receipt' }]);
      lineIds.add(line.goodsReceiptLineId);
      return { ...line, receiptLine, model: receiptLine.purchaseOrderLine.itemModel };
    });
    if (receipt.stockLocationId)
      await this.stock.lockLevels(inputLines.flatMap((l) => (l.model?.category.kind === 'CONSUMABLE' ? [{ itemModelId: l.model.id, stockLocationId: receipt.stockLocationId! }] : [])));
    const rows = [];
    for (const line of inputLines) {
      const previous = await this.db.vendorReturn.aggregate({ where: { goodsReceiptLineId: line.goodsReceiptLineId }, _sum: { quantity: true } });
      const quantity = dec(line.quantity);
      const available = line.receiptLine.quantityReceived.minus(previous._sum.quantity ?? 0);
      if (quantity.lte(0)) throw ApiError.validation([{ field: 'lines', message: 'Return a positive quantity' }]);
      if (quantity.gt(available))
        throw ApiError.conflict('Return quantity exceeds the received quantity that remains available for return', { goodsReceiptLineId: line.goodsReceiptLineId, available: available.toString() });
      const stockReturn = line.model?.category.kind === 'CONSUMABLE' && receipt.stockLocationId;
      let stockMovementId: string | undefined;
      if (stockReturn) {
        this.stock.assertQuantity(line.model!, quantity);
        stockMovementId = (
          await this.stock.move({
            itemModelId: line.model!.id,
            stockLocationId: receipt.stockLocationId!,
            type: 'ADJUST',
            quantity: quantity.neg(),
            reasonCode: 'VENDOR_RETURN',
            note: line.reason,
            performedById: actorId,
            deniedAction: 'vendorreturn.create',
          })
        ).id;
      } else if (!quantity.isInteger()) throw ApiError.validation([{ field: 'lines', message: 'Return whole quantities for assets and seats' }]);
      rows.push(
        await this.open(
          {
            goodsReceiptLineId: line.goodsReceiptLineId,
            vendorId: order.vendorId,
            quantity,
            reason: line.reason,
            debitNoteRef: input.debitNoteRef,
            createdById: actorId,
            stockMovementId,
            ...(stockReturn && { itemModelId: line.model!.id, stockLocationId: receipt.stockLocationId }),
          },
          order,
        ),
      );
    }
    return rows;
  }

  private async createAgainstStock(input: CreateVendorReturnDto, actorId: string) {
    const { itemModelId, stockLocationId, quantity, reason, debitNoteRef } = input;
    if (!itemModelId || !stockLocationId || quantity === undefined || !reason || input.lines) {
      throw ApiError.validation([{ field: 'itemModelId', message: 'Choose a consumable, stock location and quantity and enter a reason' }]);
    }
    const item = await this.stock.stockableItem(itemModelId);
    await this.stock.activeLocation(stockLocationId);
    this.stock.assertQuantity(item, quantity);
    let vendorId = input.vendorId;
    if (!vendorId) {
      const recent = await this.db.stockMovement.findFirst({
        where: {
          itemModelId,
          stockLocationId,
          type: 'RECEIVE',
          goodsReceiptLine: { goodsReceipt: { status: 'POSTED' } },
        },
        orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
        select: { goodsReceiptLine: { select: { goodsReceipt: { select: { purchaseOrder: { select: { vendorId: true } } } } } } },
      });
      const model = await this.db.itemModel.findUniqueOrThrow({ where: { id: item.id }, select: { preferredVendorId: true } });
      vendorId = recent?.goodsReceiptLine?.goodsReceipt.purchaseOrder.vendorId ?? model.preferredVendorId ?? undefined;
    }
    if (!vendorId || !(await this.db.vendor.findFirst({ where: { id: vendorId, archivedAt: null }, select: { id: true } }))) {
      throw ApiError.validation([{ field: 'vendorId', message: 'Choose an active vendor for this stock return' }]);
    }
    const movement = await this.stock.move({
      itemModelId,
      stockLocationId,
      type: 'ADJUST',
      quantity: dec(quantity).neg(),
      reasonCode: 'VENDOR_RETURN',
      note: reason,
      performedById: actorId,
      deniedAction: 'vendorreturn.create',
    });
    return this.open({ itemModelId, stockLocationId, stockMovementId: movement.id, vendorId, quantity, reason, debitNoteRef, createdById: actorId });
  }

  async update(id: string, input: UpdateVendorReturnDto, actorId: string) {
    await this.prisma.runInTx(async () => {
      await this.db.$queryRaw`SELECT id FROM vendor_returns WHERE id = ${id}::uuid FOR UPDATE`;
      const row = await this.db.vendorReturn.findUnique({ where: { id } });
      if (!row) throw ApiError.notFound('Vendor return');
      if (!(NEXT[row.status] as VendorReturnStatus[]).includes(input.status)) {
        throw new ApiError('INVALID_TRANSITION', `Vendor return cannot move from ${row.status} to ${input.status}`, { status: row.status, allowed: NEXT[row.status] });
      }
      if (input.status === 'CREDITED' && input.creditAmount == null && row.creditAmount == null) {
        throw ApiError.validation([{ field: 'creditAmount', message: 'Enter the amount credited by the vendor' }]);
      }
      const now = this.clock.now();
      const sentAt = input.sentAt ? new Date(input.sentAt) : input.status === 'SENT' ? now : row.sentAt;
      const creditedAt = input.creditedAt ? new Date(input.creditedAt) : input.status === 'CREDITED' ? now : row.creditedAt;
      if ((input.creditedAt && input.status !== 'CREDITED') || (sentAt && sentAt > now) || (creditedAt && (creditedAt > now || (sentAt && creditedAt < sentAt)))) {
        throw ApiError.validation([{ field: 'creditedAt', message: 'Credit must be recorded on or after sending, without future dates' }]);
      }
      const proof = await this.db.attachment.findFirst({ where: { ownerType: 'VENDOR_RETURN', ownerId: id }, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], select: { id: true } });
      const next = await this.db.vendorReturn.update({
        where: { id },
        data: {
          status: input.status,
          debitNoteRef: input.debitNoteRef ?? row.debitNoteRef,
          creditAmount: input.creditAmount ?? row.creditAmount,
          sentAt,
          creditedAt,
          ...(proof && { debitNoteAttachmentId: proof.id }),
        },
      });
      await this.support.record(
        {
          action: input.status === 'CLOSED' ? 'vendorreturn.close' : 'vendorreturn.update',
          entityType: 'VendorReturn',
          entityId: id,
          before: { status: row.status, debitNoteRef: row.debitNoteRef, creditAmount: row.creditAmount },
          after: { status: next.status, debitNoteRef: next.debitNoteRef, creditAmount: next.creditAmount, sentAt, creditedAt },
        },
        actorId,
      );
    });
    return this.reader.vendorReturn(id);
  }
}
