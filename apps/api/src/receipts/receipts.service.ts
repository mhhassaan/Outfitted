import { Inject, Injectable } from '@nestjs/common';
import { Asset, Prisma } from '@prisma/client';
import { AssetLifecycle } from '../assets/asset-lifecycle.service';
import { TAG_ALLOCATOR, TagAllocator } from '../assets/ports';
import { ApiError } from '../common/api-error';
import { ClockService } from '../common/clock.service';
import { PrismaService } from '../prisma/prisma.service';
import { StockLedgerService } from '../stock/stock-ledger.service';
import { dayKey, toPieces } from '../stock/stock-math';
import { PostGoodsReceiptDto, PostGoodsReceiptLineDto } from './receipts.dto';
import { dec, displayNumber, money, percentOf, receiptHref, ReceiptSupport, ReceivingOrder } from './receipt-support';
import { ReceiptReversal } from './receipt-reversal.service';
import { ReceiptReader } from './receipt-reader.service';
import { VendorReturnsService } from './vendor-returns.service';

type OrderLine = ReceivingOrder['purchaseOrderLinesByPurchaseOrder'][number];
interface PreparedLine {
  orderLine: OrderLine;
  input: PostGoodsReceiptLineDto;
  received: Prisma.Decimal;
  rejected: Prisma.Decimal;
  accepted: Prisma.Decimal;
  unitCost: Prisma.Decimal;
  net: Prisma.Decimal;
  tax: Prisma.Decimal;
  kind: 'ASSET' | 'CONSUMABLE' | 'SEAT';
  serials: string[];
}

function fail(field: string, message: string): never {
  throw ApiError.validation([{ field, message }]);
}

@Injectable()
export class ReceiptsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: ClockService,
    private readonly support: ReceiptSupport,
    private readonly assets: AssetLifecycle,
    private readonly stock: StockLedgerService,
    private readonly reader: ReceiptReader,
    private readonly reversal: ReceiptReversal,
    private readonly vendorReturns: VendorReturnsService,
    @Inject(TAG_ALLOCATOR) private readonly tags: TagAllocator,
  ) {}

  private get db() {
    return this.prisma.client;
  }

  async post(input: PostGoodsReceiptDto, actorId: string) {
    const now = this.clock.now();
    let id: string;
    try {
      id = await this.prisma.runInTx(async () => {
        const order = await this.support.lockOrder(input.purchaseOrderId);
        if (!['ORDERED', 'PARTIALLY_RECEIVED', 'RECEIVED'].includes(order.purchaseRequest.status) || order.status === 'DRAFT') {
          throw new ApiError('NOT_FULLY_APPROVED', 'Issue an approved purchase order before receiving goods');
        }
        if (order.status !== 'ISSUED' && order.status !== 'PARTIALLY_RECEIVED' && order.status !== 'RECEIVED') {
          throw new ApiError('INVALID_TRANSITION', 'Only issued or partially received purchases accept deliveries', { status: order.status });
        }
        await this.support.assertNoShortClose(order.id);
        const lines = this.prepare(order, input, now);
        if (order.status === 'RECEIVED') throw new ApiError('INVALID_TRANSITION', 'This purchase order is already fully received', { status: order.status });
        const stockLines = lines.filter((line) => line.kind === 'CONSUMABLE' && line.accepted.gt(0));
        const assets = lines.filter((line) => line.kind === 'ASSET' && line.accepted.gt(0));
        const stockLocationId = input.stockLocationId;
        if (stockLines.length && !stockLocationId) fail('stockLocationId', 'Choose a stock location for received consumables');
        if (stockLocationId) await this.stock.activeLocation(stockLocationId);
        for (const locationId of new Set(assets.map((l) => l.input.locationId).filter((id): id is string => !!id))) await this.assets.activeLocation(locationId);
        await this.support.lockLicenses(lines.flatMap((l) => l.orderLine.softwareLicenseId ?? []));
        await this.support.lockModels(lines.flatMap((l) => l.orderLine.itemModelId ?? []));
        if (stockLocationId) {
          await this.stock.lockLevels(stockLines.map((l) => ({ itemModelId: l.orderLine.itemModelId!, stockLocationId })));
        }
        const tags = await this.allocateTags(assets);
        const invoiceSubtotal = lines.reduce((sum, l) => sum.plus(l.net), dec(0));
        const invoiceTaxAmount = lines.reduce((sum, l) => sum.plus(l.tax), dec(0));
        const gross = invoiceSubtotal.plus(invoiceTaxAmount);
        const withholdingTaxRate = dec(input.withholdingTaxRate ?? order.vendor.withholdingRate);
        const withholdingTaxAmount = input.withholdingTaxAmount === undefined ? percentOf(invoiceSubtotal, withholdingTaxRate) : dec(input.withholdingTaxAmount);
        if (gross.gt('999999999999.99')) fail('lines', 'The invoice total exceeds the supported maximum');
        if (withholdingTaxAmount.gt(gross)) fail('withholdingTaxAmount', 'Withholding cannot exceed the gross invoice amount');
        const invoiceDate = input.invoiceDate ? new Date(input.invoiceDate) : undefined;
        const receipt = await this.db.goodsReceipt.create({
          data: {
            purchaseOrderId: order.id,
            receivedById: actorId,
            receivedAt: now,
            invoiceRef: input.invoiceRef,
            invoiceDate,
            stockLocationId,
            invoiceSubtotal,
            invoiceTaxAmount,
            withholdingTaxRate,
            withholdingTaxAmount,
            netPayable: gross.minus(withholdingTaxAmount),
            vendorTaxNumberMissing: !order.vendor.taxNumber?.trim(),
            note: input.note,
          },
        });
        const assetEntries: { asset: Asset; reused: boolean }[] = [];
        const returnIds: string[] = [];
        const movementIds: string[] = [];
        for (const line of lines) {
          const row = await this.db.goodsReceiptLine.create({
            data: {
              goodsReceiptId: receipt.id,
              purchaseOrderLineId: line.orderLine.id,
              quantityReceived: line.received,
              quantityRejected: line.rejected,
              rejectionReason: line.rejected.gt(0) ? (line.input.rejectionReason ?? 'Rejected at receipt') : undefined,
              unitCost: money(line.unitCost),
              taxRate: line.orderLine.taxRate,
              taxAmount: line.tax,
              locationId: line.input.locationId,
              serials: line.serials,
              warrantyEnd: line.input.warrantyEnd ? new Date(line.input.warrantyEnd) : undefined,
            },
          });
          if (line.accepted.gt(0)) {
            if (line.kind === 'ASSET') {
              assetEntries.push(
                ...(await this.receiveAssets(line, tags.get(line.orderLine.id)!, {
                  id: receipt.id,
                  lineId: row.id,
                  invoiceRef: input.invoiceRef,
                  invoiceDate,
                  vendorId: order.vendorId,
                  currency: order.currency,
                  now,
                  actorId,
                })),
              );
            } else if (line.kind === 'CONSUMABLE') {
              const movement = await this.stock.move({
                itemModelId: line.orderLine.itemModelId!,
                stockLocationId: stockLocationId!,
                type: 'RECEIVE',
                quantity: line.accepted,
                unitCost: line.unitCost,
                goodsReceiptLineId: row.id,
                reference: displayNumber('GR', receipt.number),
                performedById: actorId,
                occurredAt: now,
              });
              movementIds.push(movement.id);
            } else {
              const license = await this.db.softwareLicense.findUniqueOrThrow({
                where: { id: line.orderLine.softwareLicenseId! },
                select: { id: true, archivedAt: true, licenseType: true, seatsBought: true },
              });
              if (license.archivedAt || license.licenseType !== 'PER_SEAT') fail('lines', 'The selected license does not accept seat purchases');
              if (license.seatsBought + line.accepted.toNumber() > 2147483647) fail('lines', 'The resulting seat count exceeds the supported maximum');
              await this.db.softwareLicense.update({ where: { id: license.id }, data: { seatsBought: { increment: line.accepted.toNumber() }, version: { increment: 1 } } });
            }
            await this.db.purchaseOrderLine.update({ where: { id: line.orderLine.id }, data: { quantityReceived: { increment: line.accepted } } });
            if (line.orderLine.itemModelId) await this.db.itemModel.update({ where: { id: line.orderLine.itemModelId }, data: { lastUnitPrice: money(line.unitCost), lastUnitPriceAt: now } });
          }
          if (line.rejected.gt(0)) {
            const opened = await this.vendorReturns.open(
              { goodsReceiptLineId: row.id, vendorId: order.vendorId, quantity: line.rejected, reason: row.rejectionReason!, debitNoteRef: line.input.debitNoteRef, createdById: actorId },
              order,
            );
            returnIds.push(opened.id);
          }
        }
        await this.support.updateStatuses(order);
        const accepted = lines.reduce((sum, l) => sum.plus(l.accepted), dec(0));
        await this.support.notify('GOODS_RECEIVED', [order.purchaseRequest.requesterId], {
          id: receipt.id,
          entity: 'GoodsReceipt',
          title: 'Goods receipt posted',
          message: `${accepted} units accepted from ${displayNumber('PO', order.number)}.`,
          link: receiptHref(receipt.id),
        });
        for (const { asset, reused } of assetEntries) {
          await this.support.record(
            {
              action: reused ? 'asset.status.change' : 'asset.create',
              entityType: 'Asset',
              entityId: asset.id,
              ...(reused && { reason: 'Received against a corrected goods receipt', before: { status: 'ORDERED' } }),
              after: { tag: asset.tag, status: asset.status, goodsReceiptId: receipt.id, goodsReceiptLineId: asset.goodsReceiptLineId },
            },
            actorId,
          );
        }
        for (const returnId of returnIds) await this.vendorReturns.auditOpen(returnId, actorId, { goodsReceiptId: receipt.id });
        await this.support.record(
          {
            action: 'receipt.post',
            entityType: 'GoodsReceipt',
            entityId: receipt.id,
            after: {
              purchaseOrderId: order.id,
              invoiceRef: receipt.invoiceRef,
              invoiceSubtotal,
              invoiceTaxAmount,
              withholdingTaxAmount,
              netPayable: receipt.netPayable,
              accepted: accepted.toString(),
              assetIds: assetEntries.map((a) => a.asset.id),
              movementIds,
              vendorReturnIds: returnIds,
            },
          },
          actorId,
        );
        return receipt.id;
      });
    } catch (error) {
      if (error instanceof ApiError && error.code === 'RECEIPT_EXCEEDS_ORDER' && !this.prisma.inTx) await this.support.flagExcess(error, actorId);
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002' && String(error.meta?.target).match(/serial|item_model_id/)) {
        throw ApiError.conflict('An asset with this serial already exists for the item model', { field: 'serials' });
      }
      throw error;
    }
    return this.reader.receipt(id);
  }

  private prepare(order: ReceivingOrder, input: PostGoodsReceiptDto, now: Date): PreparedLine[] {
    if (!input.lines.length || input.lines.length > 100) fail('lines', 'Enter between 1 and 100 receipt lines');
    const byId = new Map(order.purchaseOrderLinesByPurchaseOrder.map((line) => [line.id, line]));
    const lineIds = new Set<string>();
    const serialKeys = new Set<string>();
    let assetCount = 0;
    return input.lines.map((line, index) => {
      const field = `lines.${index}`;
      const orderLine = byId.get(line.purchaseOrderLineId);
      if (!orderLine || lineIds.has(orderLine.id)) fail(`${field}.purchaseOrderLineId`, 'Choose a purchase order line and enter it only once');
      lineIds.add(orderLine.id);
      const model = orderLine.itemModel;
      const kind = orderLine.softwareLicenseId ? 'SEAT' : model?.category.kind;
      if (kind !== 'SEAT' && kind !== 'ASSET' && kind !== 'CONSUMABLE') fail(`${field}.purchaseOrderLineId`, 'The order line has no receivable item');
      if (kind === 'CONSUMABLE' && (model?.isSerialised || model?.archivedAt)) fail(`${field}.purchaseOrderLineId`, 'The consumable must be an active item model without serial tracking');
      if (kind === 'ASSET' && (!model?.category.tagPrefix || model.archivedAt)) fail(`${field}.purchaseOrderLineId`, 'The asset must be an active item model with a tag prefix');
      if (line.inPacks && kind !== 'CONSUMABLE') fail(`${field}.inPacks`, 'Packs are only supported for consumable stock');
      const packSize = line.inPacks ? model!.packSize : 1;
      const rawReceived = dec(line.quantityReceived);
      const rawRejected = dec(line.quantityRejected ?? 0);
      if (rawReceived.lte(0) || rawRejected.isNegative() || rawRejected.gt(rawReceived)) fail(`${field}.quantityRejected`, 'Rejected quantity must be between zero and the delivered quantity');
      if (rawRejected.gt(0) && (line.rejectionReason?.trim().length ?? 0) < 10) fail(`${field}.rejectionReason`, 'A reason is required for the rejected units. Use at least 10 characters.');
      if (line.inPacks && (!rawReceived.isInteger() || !rawRejected.isInteger())) fail(`${field}.quantityReceived`, 'Receive and reject whole packs');
      const received = rawReceived.mul(packSize);
      const rejected = rawRejected.mul(packSize);
      const accepted = received.minus(rejected);
      if (received.gt('999999999.999')) fail(`${field}.quantityReceived`, 'Delivered quantity exceeds the supported maximum');
      if (kind === 'CONSUMABLE') {
        this.stock.assertQuantity(model!, received, `${field}.quantityReceived`);
        if (rejected.gt(0)) this.stock.assertQuantity(model!, rejected, `${field}.quantityRejected`);
      } else if (!received.isInteger() || !rejected.isInteger()) fail(`${field}.quantityReceived`, 'Assets and license seats require whole quantities');
      const excess = accepted.plus(orderLine.quantityReceived).minus(orderLine.quantityOrdered);
      if (excess.gt(0))
        throw new ApiError('RECEIPT_EXCEEDS_ORDER', 'Accepted delivery quantity exceeds the purchase order', {
          purchaseOrderId: order.id,
          purchaseOrderLineId: orderLine.id,
          excess: excess.toString(),
          ordered: orderLine.quantityOrdered.toString(),
          previouslyReceived: orderLine.quantityReceived.toString(),
          attempted: accepted.toString(),
        });
      if (kind === 'ASSET') {
        assetCount += accepted.toNumber();
        if (assetCount > 1000) fail('lines', 'Receive at most 1,000 assets per receipt');
      }
      const serials = line.serials?.map((s) => s.trim()) ?? [];
      if ((kind !== 'ASSET' && serials.length) || ((model?.isSerialised || serials.length) && serials.length !== accepted.toNumber())) {
        fail(`${field}.serials`, 'Enter one serial number per accepted asset');
      }
      for (const serial of serials) {
        const key = `${model!.id}|${serial}`;
        if (!serial || serialKeys.has(key)) fail(`${field}.serials`, 'Serial numbers for the same item model must be unique');
        serialKeys.add(key);
      }
      if (line.warrantyEnd && line.warrantyEnd < dayKey(now)) fail(`${field}.warrantyEnd`, 'Warranty end must be on or after the receipt date');
      if (kind !== 'ASSET' && (line.locationId || line.warrantyEnd)) fail(`${field}.locationId`, 'Location and warranty apply to assets only');
      const unitCost = line.inPacks ? toPieces({ quantity: rawReceived, unitCost: line.unitCost, packSize, unit: 'PACK' }).unitCost : dec(line.unitCost);
      const net = money(rawReceived.minus(rawRejected).mul(line.unitCost));
      return { orderLine, input: line, received, rejected, accepted, unitCost, net, tax: percentOf(net, orderLine.taxRate), kind, serials };
    });
  }

  private async allocateTags(lines: PreparedLine[]) {
    const lineIds = lines.map((l) => l.orderLine.id);
    const ordered = await this.db.asset.findMany({ where: { purchaseOrderLineId: { in: lineIds }, goodsReceiptLineId: null, status: 'ORDERED' }, orderBy: { tag: 'asc' } });
    const locked = ordered.length ? await this.assets.lockMany(ordered.map((a) => a.id)) : [];
    const counts = new Map<string, number>();
    const plan = new Map<string, { reusable: Asset[]; newTags: string[] }>();
    for (const l of lines) {
      const reusable = locked
        .filter((a) => a.purchaseOrderLineId === l.orderLine.id && a.goodsReceiptLineId === null && a.status === 'ORDERED')
        .sort((a, b) => a.tag.localeCompare(b.tag))
        .slice(0, l.accepted.toNumber());
      plan.set(l.orderLine.id, { reusable, newTags: [] });
      const prefix = l.orderLine.itemModel!.category.tagPrefix!;
      counts.set(prefix, (counts.get(prefix) ?? 0) + l.accepted.toNumber() - reusable.length);
    }
    const pools = new Map<string, string[]>();
    for (const [prefix, count] of [...counts].sort(([a], [b]) => a.localeCompare(b))) pools.set(prefix, count ? await this.tags.allocate(prefix, count) : []);
    for (const l of lines) {
      const entry = plan.get(l.orderLine.id)!;
      entry.newTags = pools.get(l.orderLine.itemModel!.category.tagPrefix!)!.splice(0, l.accepted.toNumber() - entry.reusable.length);
    }
    return plan;
  }

  private async receiveAssets(
    line: PreparedLine,
    plan: { reusable: Asset[]; newTags: string[] },
    info: {
      id: string;
      lineId: string;
      invoiceRef: string;
      invoiceDate?: Date;
      vendorId: string;
      currency: string;
      now: Date;
      actorId: string;
    },
  ) {
    const { reusable, newTags } = plan;
    const makeData = (index: number) => ({
      itemModelId: line.orderLine.itemModelId!,
      serial: line.serials[index] ?? null,
      status: 'IN_STOCK' as const,
      goodsReceiptLineId: info.lineId,
      purchaseOrderLineId: line.orderLine.id,
      locationId: line.input.locationId ?? null,
      purchaseCost: money(line.unitCost),
      taxAmount: percentOf(line.unitCost, line.orderLine.taxRate),
      currency: info.currency,
      invoiceRef: info.invoiceRef,
      purchaseDate: info.invoiceDate ?? new Date(dayKey(info.now)),
      vendorId: info.vendorId,
      warrantyEnd: line.input.warrantyEnd ? new Date(line.input.warrantyEnd) : null,
      statusChangedAt: info.now,
    });
    const created = newTags.length ? await this.db.asset.createManyAndReturn({ data: newTags.map((tag, index) => ({ tag, ...makeData(reusable.length + index) })) }) : [];
    const updated: Asset[] = [];
    for (const [index, asset] of reusable.entries()) {
      updated.push(await this.db.asset.update({ where: { id: asset.id }, data: { ...makeData(index), version: { increment: 1 } } }));
    }
    await this.db.assetHistory.createMany({
      data: [...created, ...updated].map((asset, index) => ({
        assetId: asset.id,
        eventType: index < created.length ? 'CREATED' : 'STATUS_CHANGE',
        fromStatus: index < created.length ? null : 'ORDERED',
        toStatus: 'IN_STOCK',
        toLocationId: asset.locationId,
        toCondition: asset.condition,
        actorId: info.actorId,
        occurredAt: info.now,
        refType: 'GOODS_RECEIPT',
        refId: info.id,
      })),
    });
    return [...created.map((asset) => ({ asset, reused: false })), ...updated.map((asset) => ({ asset, reused: true }))];
  }

  async reverse(id: string, reason: string, actorId: string) {
    await this.reversal.reverse(id, reason, actorId);
    return this.reader.receipt(id);
  }
}
