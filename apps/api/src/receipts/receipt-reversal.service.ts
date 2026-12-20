import { Injectable } from '@nestjs/common';
import { Asset, Prisma, StockMovement } from '@prisma/client';
import { AssetLifecycle } from '../assets/asset-lifecycle.service';
import { ApiError } from '../common/api-error';
import { ClockService } from '../common/clock.service';
import { PrismaService } from '../prisma/prisma.service';
import { StockLedgerService } from '../stock/stock-ledger.service';
import { dec, displayNumber, ReceiptSupport } from './receipt-support';

interface BlockingRecord {
  kind: string;
  id: string;
  assetId?: string;
  itemModelId?: string;
  stockLocationId?: string;
}

@Injectable()
export class ReceiptReversal {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: ClockService,
    private readonly support: ReceiptSupport,
    private readonly assets: AssetLifecycle,
    private readonly stock: StockLedgerService,
  ) {}

  private get db() {
    return this.prisma.client;
  }

  async reverse(id: string, reason: string, actorId: string) {
    const now = this.clock.now();
    reason = reason.trim();
    if (reason.length < 10 || reason.length > 500) throw ApiError.validation([{ field: 'reason', message: 'Enter a reason between 10 and 500 characters' }]);
    await this.prisma.runInTx(async () => {
      const found = await this.db.goodsReceipt.findUnique({ where: { id }, select: { purchaseOrderId: true } });
      if (!found) throw ApiError.notFound('Goods receipt');
      const order = await this.support.lockOrder(found.purchaseOrderId);
      await this.support.assertNoShortClose(order.id);
      const receipt = await this.db.goodsReceipt.findUniqueOrThrow({
        where: { id },
        include: {
          goodsReceiptLinesByGoodsReceipt: {
            include: {
              purchaseOrderLine: true,
              assetsByGoodsReceiptLine: { select: { id: true } },
              stockMovementsByGoodsReceiptLine: { where: { type: 'RECEIVE' } },
              vendorReturnsByGoodsReceiptLine: { select: { id: true } },
            },
          },
        },
      });
      if (receipt.status !== 'POSTED') throw new ApiError('INVALID_TRANSITION', 'Only a posted receipt can be reversed', { status: receipt.status });
      const lines = receipt.goodsReceiptLinesByGoodsReceipt;
      const assets = lines.flatMap((l) => l.assetsByGoodsReceiptLine.map((a) => a.id));
      const moves = lines.flatMap((l) => l.stockMovementsByGoodsReceiptLine);
      const modelIds = [...new Set(lines.flatMap((l) => l.purchaseOrderLine.itemModelId ?? []))];
      const licenseDeltas = new Map<string, number>();
      for (const line of lines) {
        const licenseId = line.purchaseOrderLine.softwareLicenseId;
        if (licenseId) licenseDeltas.set(licenseId, (licenseDeltas.get(licenseId) ?? 0) + line.quantityReceived.minus(line.quantityRejected).toNumber());
      }
      await this.support.lockLicenses([...licenseDeltas.keys()]);
      await this.support.lockModels(modelIds);
      await this.stock.lockLevels(moves);
      const lockedAssets = assets.length ? await this.assets.lockMany(assets) : [];
      const returnIds = lines.flatMap((l) => l.vendorReturnsByGoodsReceiptLine.map((v) => v.id));
      if (returnIds.length) await this.db.$queryRaw`SELECT id FROM vendor_returns WHERE id = ANY(${returnIds}::uuid[]) ORDER BY id FOR UPDATE`;
      const returns = await this.db.vendorReturn.findMany({ where: { id: { in: returnIds } }, select: { id: true, status: true, stockMovementId: true, sentAt: true } });
      const blockers: BlockingRecord[] = returns.filter((v) => v.stockMovementId || v.sentAt || !['OPEN', 'CLOSED'].includes(v.status)).map((v) => ({ kind: 'VENDOR_RETURN', id: v.id }));
      blockers.push(...(await this.assetBlockers(lockedAssets)));
      blockers.push(...(await this.stockBlockers(moves)));
      blockers.push(...(await this.seatBlockers(licenseDeltas)));
      if (blockers.length)
        throw new ApiError('RECEIPT_IN_USE', 'This receipt has goods or license seats that are already in use', { blockers }).withDenied({
          action: 'receipt.reverse',
          entityType: 'GoodsReceipt',
          entityId: id,
          input: { blockers },
        });
      if (assets.length) {
        await this.db.asset.updateMany({
          where: { id: { in: assets } },
          data: {
            status: 'ORDERED',
            goodsReceiptLineId: null,
            serial: null,
            locationId: null,
            purchaseDate: null,
            purchaseCost: 0,
            taxAmount: 0,
            salvageValue: 0,
            invoiceRef: null,
            warrantyEnd: null,
            inServiceDate: null,
            statusChangedAt: now,
            version: { increment: 1 },
          },
        });
        await this.db.assetHistory.createMany({
          data: lockedAssets.map((a) => ({
            assetId: a.id,
            eventType: 'STATUS_CHANGE',
            fromStatus: 'IN_STOCK',
            toStatus: 'ORDERED',
            fromLocationId: a.locationId,
            reason,
            actorId,
            occurredAt: now,
            refType: 'GOODS_RECEIPT',
            refId: id,
          })),
        });
      }
      const moveIds: string[] = [];
      for (const move of moves) {
        const compensation = await this.stock.move({
          itemModelId: move.itemModelId,
          stockLocationId: move.stockLocationId,
          quantity: move.quantity.neg(),
          type: 'ADJUST',
          reasonCode: 'RECEIPT_ERROR',
          reversesMovementId: move.id,
          reference: displayNumber('GR', receipt.number),
          note: reason,
          performedById: actorId,
          occurredAt: now,
          deniedAction: 'receipt.reverse',
          reverseReceiptUnitCost: move.unitCost,
        });
        moveIds.push(compensation.id);
      }
      for (const [licenseId, delta] of licenseDeltas) {
        if (delta > 0) await this.db.softwareLicense.update({ where: { id: licenseId }, data: { seatsBought: { decrement: delta }, version: { increment: 1 } } });
      }
      for (const line of lines)
        await this.db.purchaseOrderLine.update({
          where: { id: line.purchaseOrderLineId },
          data: {
            quantityReceived: { decrement: line.quantityReceived.minus(line.quantityRejected) },
          },
        });
      const closedReturns = returns.filter((v) => v.status === 'OPEN').map((v) => v.id);
      if (closedReturns.length) await this.db.vendorReturn.updateMany({ where: { id: { in: closedReturns } }, data: { status: 'CLOSED', note: reason } });
      await this.db.goodsReceipt.update({ where: { id }, data: { status: 'REVERSED', reversedAt: now, reversedById: actorId, reversalReason: reason } });
      await this.support.updateStatuses(order);
      for (const modelId of modelIds) await this.refreshPrice(modelId);
      for (const asset of lockedAssets)
        await this.support.record(
          {
            action: 'asset.status.change',
            entityType: 'Asset',
            entityId: asset.id,
            reason,
            before: { status: asset.status, goodsReceiptLineId: asset.goodsReceiptLineId },
            after: { status: 'ORDERED', tag: asset.tag, goodsReceiptLineId: null },
          },
          actorId,
        );
      for (const returnId of closedReturns)
        await this.support.record(
          { action: 'vendorreturn.close', entityType: 'VendorReturn', entityId: returnId, before: { status: 'OPEN' }, after: { status: 'CLOSED', goodsReceiptId: id }, reason },
          actorId,
        );
      await this.support.record(
        {
          action: 'receipt.reverse',
          entityType: 'GoodsReceipt',
          entityId: id,
          before: { status: 'POSTED' },
          after: { status: 'REVERSED', purchaseOrderId: order.id, assetIds: assets, movementIds: moveIds, closedVendorReturnIds: closedReturns },
          reason,
        },
        actorId,
      );
    });
  }

  private async assetBlockers(assets: Asset[]): Promise<BlockingRecord[]> {
    if (!assets.length) return [];
    const ids = assets.map((a) => a.id);
    const [assignments, loans, tickets, moves, scans] = await Promise.all([
      this.db.assignment.findMany({ where: { assetId: { in: ids } }, select: { id: true, assetId: true } }),
      this.db.loan.findMany({ where: { assetId: { in: ids } }, select: { id: true, assetId: true } }),
      this.db.maintenanceTicket.findMany({ where: { OR: [{ assetId: { in: ids } }, { loanerAssetId: { in: ids } }] }, select: { id: true, assetId: true, loanerAssetId: true } }),
      this.db.assetHistory.findMany({ where: { assetId: { in: ids }, eventType: 'LOCATION_CHANGE' }, select: { id: true, assetId: true } }),
      this.db.assetAuditScan.findMany({ where: { assetId: { in: ids } }, select: { id: true, assetId: true } }),
    ]);
    return [
      ...assets.filter((a) => a.status !== 'IN_STOCK' || a.currentHolderId || a.disposalPending || a.lossReviewPending).map((a) => ({ kind: 'ASSET_STATE', id: a.id, assetId: a.id })),
      ...assignments.map((r) => ({ kind: 'ASSIGNMENT', ...r })),
      ...loans.map((r) => ({ kind: 'LOAN', ...r })),
      ...tickets.map((r) => ({ kind: 'TICKET', id: r.id, assetId: ids.includes(r.assetId) ? r.assetId : (r.loanerAssetId ?? undefined) })),
      ...moves.map((r) => ({ kind: 'MOVE', ...r })),
      ...scans.map((r) => ({ kind: 'AUDIT_SCAN', id: r.id, assetId: r.assetId ?? undefined })),
    ];
  }

  private async stockBlockers(moves: StockMovement[]): Promise<BlockingRecord[]> {
    const grouped = new Map<string, StockMovement[]>();
    for (const move of moves) {
      const key = `${move.itemModelId}/${move.stockLocationId}`;
      grouped.set(key, [...(grouped.get(key) ?? []), move]);
    }
    const blockers: BlockingRecord[] = [];
    for (const group of grouped.values()) {
      const first = group.reduce((a, b) => (a.createdAt <= b.createdAt ? a : b));
      const { itemModelId, stockLocationId } = first;
      const quantity = group.reduce((sum, m) => sum.plus(m.quantity), dec(0));
      const { quantity: available } = await this.stock.levelOf(itemModelId, stockLocationId);
      const used = await this.db.stockMovement.findFirst({
        where: {
          itemModelId,
          stockLocationId,
          OR: [{ reversesMovementId: { in: group.map((m) => m.id) } }, { createdAt: { gte: first.createdAt }, quantity: { lt: 0 }, balanceAfter: { lt: quantity } }],
        },
        select: { id: true },
      });
      if (available.lt(quantity) || used) blockers.push({ kind: 'STOCK_MOVEMENT', id: used?.id ?? first.id, itemModelId, stockLocationId });
    }
    return blockers;
  }

  private async seatBlockers(deltas: Map<string, number>): Promise<BlockingRecord[]> {
    if (!deltas.size) return [];
    const licenses = await this.db.softwareLicense.findMany({ where: { id: { in: [...deltas.keys()] } }, select: { id: true, seatsAssigned: true, seatsBought: true } });
    const blockers: BlockingRecord[] = [];
    for (const l of licenses) {
      if (l.seatsBought - deltas.get(l.id)! >= l.seatsAssigned) continue;
      const assigned = await this.db.licenseSeat.findMany({ where: { licenseId: l.id, revokedAt: null }, select: { id: true } });
      blockers.push({ kind: 'LICENSE', id: l.id }, ...assigned.map(({ id }) => ({ kind: 'LICENSE_SEAT', id })));
    }
    return blockers;
  }

  private async refreshPrice(itemModelId: string) {
    const latest = await this.db.$queryRaw<{ unit_cost: Prisma.Decimal; received_at: Date }[]>`
      SELECT l.unit_cost, r.received_at FROM goods_receipt_lines l
      JOIN goods_receipts r ON r.id = l.goods_receipt_id
      JOIN purchase_order_lines o ON o.id = l.purchase_order_line_id
      WHERE o.item_model_id = ${itemModelId}::uuid AND r.status = 'POSTED' AND l.quantity_received > l.quantity_rejected
      ORDER BY r.received_at DESC, r.number DESC, l.created_at DESC, l.id DESC LIMIT 1`;
    await this.db.itemModel.update({ where: { id: itemModelId }, data: { lastUnitPrice: latest[0]?.unit_cost ?? null, lastUnitPriceAt: latest[0]?.received_at ?? null } });
  }
}
