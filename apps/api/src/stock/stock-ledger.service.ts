import { Injectable } from '@nestjs/common';
import { Prisma, StockMovementType } from '@prisma/client';
import { ApiError } from '../common/api-error';
import { ClockService } from '../common/clock.service';
import { RequestContext } from '../common/request-context.service';
import { PrismaService } from '../prisma/prisma.service';
import { StockNotifier } from './stock-notifier.service';
import { quantityProblem, weightedAverage } from './stock-math';

const D = (v: Prisma.Decimal | string | number) => new Prisma.Decimal(v);

export interface StockableItem {
  id: string;
  name: string;
  unit: string;
  packSize: number;
  currency: string;
  reorderPoint: Prisma.Decimal | null;
  defaultUnitCost: Prisma.Decimal | null;
}

export interface MoveInput {
  itemModelId: string;
  stockLocationId: string;
  type: StockMovementType;
  /** Signed: negative for ISSUE, BULK_ISSUE, TRANSFER_OUT; positive for RECEIVE, TRANSFER_IN, RETURN; either for ADJUST. */
  quantity: Prisma.Decimal;
  /** Cost of the units that come in. Outgoing movements and adjustments use the average at that moment. */
  unitCost?: Prisma.Decimal | null;
  /** Original purchase cost for compensating a goods receipt. */
  reverseReceiptUnitCost?: Prisma.Decimal | null;
  reasonCode?: Prisma.StockMovementUncheckedCreateInput['reasonCode'];
  reference?: string | null;
  counterpartId?: string | null;
  reversesMovementId?: string | null;
  goodsReceiptLineId?: string | null;
  stockCountLineId?: string | null;
  stockAdjustmentId?: string | null;
  requestId?: string | null;
  vendorId?: string | null;
  approvalId?: string | null;
  performedById?: string;
  recipientUserId?: string | null;
  recipientName?: string | null;
  occurredAt?: Date;
  note?: string | null;
  /** Audit action of the refused attempt when the level does not cover it. */
  deniedAction?: string;
  /** Seed only: leave the low-stock alert state of the level as it is. */
  skipLowStockCheck?: boolean;
}

export interface MovementResult {
  id: string;
  itemModelId: string;
  stockLocationId: string;
  type: StockMovementType;
  quantity: Prisma.Decimal;
  balanceAfter: Prisma.Decimal;
  unitCost: Prisma.Decimal | null;
  occurredAt: Date;
}

interface LevelRow {
  id: string;
  quantity: string;
  avg: string;
}

/**
 * The one writer of StockLevel and StockMovement (SRS 3.8, 4.6.2). A level and its ledger row always change in the
 * same transaction, so the level equals the sum of the movements. Every method joins the transaction of the caller
 * (PrismaService.runInTx) and never opens one of its own that would outlive the caller's.
 */
@Injectable()
export class StockLedgerService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: ClockService,
    private readonly ctx: RequestContext,
    private readonly notifier: StockNotifier,
  ) {}

  private get db() {
    return this.prisma.client;
  }

  /** Acting user: the explicit id, else the verified principal of the request (never a request body). */
  actorId(explicit?: string | null): string {
    const id = explicit ?? this.ctx.actor?.id ?? null;
    if (!id) throw ApiError.internal('Stock movements need an acting user');
    return id;
  }

  /** A consumable, non-serialised, active item model, the only kind that holds stock (FR-STK-002). */
  async stockableItem(itemModelId: string): Promise<StockableItem> {
    const m = await this.db.itemModel.findUnique({
      where: { id: itemModelId },
      select: {
        id: true,
        name: true,
        unit: true,
        packSize: true,
        currency: true,
        reorderPoint: true,
        defaultUnitCost: true,
        isSerialised: true,
        archivedAt: true,
        category: { select: { kind: true } },
      },
    });
    if (!m) throw ApiError.validation([{ field: 'itemModelId', message: 'item model not found' }]);
    if (m.archivedAt) throw ApiError.validation([{ field: 'itemModelId', message: 'item model is archived' }]);
    if (m.isSerialised || m.category.kind !== 'CONSUMABLE') throw ApiError.validation([{ field: 'itemModelId', message: 'only consumable, non-serialised item models hold stock' }]);
    return m;
  }

  async activeLocation(stockLocationId: string, field = 'stockLocationId') {
    const l = await this.db.stockLocation.findUnique({ where: { id: stockLocationId }, select: { id: true, name: true, kind: true, archivedAt: true } });
    if (!l) throw ApiError.validation([{ field, message: 'stock location not found' }]);
    if (l.archivedAt) throw ApiError.validation([{ field, message: 'stock location is archived' }]);
    return l;
  }

  /** Validates a movement quantity against the unit of the item (whole numbers for pieces, packs and boxes). */
  assertQuantity(item: Pick<StockableItem, 'unit'>, qty: Prisma.Decimal.Value, field = 'quantity'): void {
    const problem = quantityProblem(qty, item.unit);
    if (problem) throw ApiError.validation([{ field, message: problem }]);
  }

  /**
   * Creates the missing level rows and locks every level of the operation in one fixed order (item, then location),
   * so two operations over the same rows, even in opposite directions, queue instead of deadlocking.
   */
  async lockLevels(pairs: { itemModelId: string; stockLocationId: string }[]): Promise<void> {
    const unique = [...new Map(pairs.map((p) => [`${p.itemModelId}|${p.stockLocationId}`, p])).values()].sort((a, b) =>
      a.itemModelId === b.itemModelId ? a.stockLocationId.localeCompare(b.stockLocationId) : a.itemModelId.localeCompare(b.itemModelId),
    );
    for (const p of unique) {
      await this.db.$executeRaw`
        INSERT INTO stock_levels (item_model_id, stock_location_id, quantity)
        VALUES (${p.itemModelId}::uuid, ${p.stockLocationId}::uuid, 0) ON CONFLICT (item_model_id, stock_location_id) DO NOTHING`;
    }
    for (const p of unique) {
      await this.db.$queryRaw`SELECT id FROM stock_levels WHERE item_model_id = ${p.itemModelId}::uuid AND stock_location_id = ${p.stockLocationId}::uuid FOR UPDATE`;
    }
  }

  /** Current quantity and average cost of one pair, without locking. Zero when there is no row. */
  async levelOf(itemModelId: string, stockLocationId: string): Promise<{ quantity: Prisma.Decimal; avgUnitCost: Prisma.Decimal }> {
    const l = await this.db.stockLevel.findUnique({ where: { itemModelId_stockLocationId: { itemModelId, stockLocationId } }, select: { quantity: true, avgUnitCost: true } });
    return { quantity: l?.quantity ?? D(0), avgUnitCost: l?.avgUnitCost ?? D(0) };
  }

  /**
   * Applies one signed movement: updates the level and appends the ledger row. An outgoing quantity runs
   * `UPDATE ... WHERE quantity + delta >= 0` (4.6.2); no row means 409 INSUFFICIENT_STOCK and the level is untouched.
   * The movement stores the level after the change as `balanceAfter` and the unit cost it moved at.
   */
  async move(input: MoveInput): Promise<MovementResult> {
    if (input.quantity.isZero()) throw ApiError.validation([{ field: 'quantity', message: 'quantity must not be 0' }]);
    return this.prisma.runInTx(async () => {
      const { itemModelId, stockLocationId } = input;
      const qty = input.quantity;
      let row: LevelRow | undefined;
      let cost: Prisma.Decimal;
      if (qty.isNegative()) {
        const rows = await this.db.$queryRaw<LevelRow[]>`
          UPDATE stock_levels SET quantity = quantity + ${qty.toString()}::numeric, updated_at = now()
           WHERE item_model_id = ${itemModelId}::uuid AND stock_location_id = ${stockLocationId}::uuid
             AND quantity + ${qty.toString()}::numeric >= 0
          RETURNING id::text AS id, quantity::text AS quantity, avg_unit_cost::text AS avg`;
        row = rows[0];
        if (!row) throw await this.insufficient(input);
        cost = D(row.avg);
        if (input.reverseReceiptUnitCost != null) {
          const remaining = D(row.quantity);
          const priorValue = remaining.minus(qty).mul(cost);
          const remainingValue = priorValue.plus(qty.mul(input.reverseReceiptUnitCost));
          const avg = remaining.isZero() ? D(0) : Prisma.Decimal.max(remainingValue, 0).div(remaining).toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP);
          await this.db.stockLevel.update({ where: { id: row.id }, data: { avgUnitCost: avg } });
          cost = input.reverseReceiptUnitCost;
        }
      } else {
        await this.lockLevels([{ itemModelId, stockLocationId }]);
        const cur = (
          await this.db.$queryRaw<LevelRow[]>`
            SELECT id::text AS id, quantity::text AS quantity, avg_unit_cost::text AS avg FROM stock_levels
             WHERE item_model_id = ${itemModelId}::uuid AND stock_location_id = ${stockLocationId}::uuid`
        )[0];
        const incoming = input.unitCost ?? D(cur.avg);
        const avg = input.unitCost ? weightedAverage(cur.quantity, cur.avg, qty, input.unitCost) : D(cur.avg);
        const updated = await this.db.$queryRaw<LevelRow[]>`
          UPDATE stock_levels SET quantity = quantity + ${qty.toString()}::numeric, avg_unit_cost = ${avg.toString()}::numeric, updated_at = now()
           WHERE id = ${cur.id}::uuid
          RETURNING id::text AS id, quantity::text AS quantity, avg_unit_cost::text AS avg`;
        row = updated[0];
        cost = incoming;
      }
      const occurredAt = input.occurredAt ?? this.clock.now();
      const unitCost = cost.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
      const m = await this.db.stockMovement.create({
        data: {
          itemModelId,
          stockLocationId,
          type: input.type,
          quantity: qty,
          balanceAfter: row.quantity,
          unitCost,
          reasonCode: input.reasonCode ?? null,
          reference: input.reference ?? null,
          counterpartId: input.counterpartId ?? null,
          reversesMovementId: input.reversesMovementId ?? null,
          goodsReceiptLineId: input.goodsReceiptLineId ?? null,
          stockCountLineId: input.stockCountLineId ?? null,
          stockAdjustmentId: input.stockAdjustmentId ?? null,
          requestId: input.requestId ?? null,
          vendorId: input.vendorId ?? null,
          approvalId: input.approvalId ?? null,
          performedById: this.actorId(input.performedById),
          recipientUserId: input.recipientUserId ?? null,
          recipientName: input.recipientName ?? null,
          occurredAt,
          note: input.note ?? null,
        },
        select: { id: true, itemModelId: true, stockLocationId: true, type: true, quantity: true, balanceAfter: true, unitCost: true, occurredAt: true },
      });
      if (!input.skipLowStockCheck) await this.notifier.evaluateLevel(row.id);
      return m;
    });
  }

  private async insufficient(input: MoveInput): Promise<ApiError> {
    const lvl = await this.levelOf(input.itemModelId, input.stockLocationId);
    const requested = input.quantity.abs();
    const [item, loc] = await Promise.all([
      this.db.itemModel.findUnique({ where: { id: input.itemModelId }, select: { name: true, unit: true } }),
      this.db.stockLocation.findUnique({ where: { id: input.stockLocationId }, select: { name: true } }),
    ]);
    const err = new ApiError('INSUFFICIENT_STOCK', `Not enough ${item?.name ?? 'stock'} at ${loc?.name ?? 'the location'}: ${lvl.quantity.toString()} on hand, ${requested.toString()} needed`, {
      itemModelId: input.itemModelId,
      stockLocationId: input.stockLocationId,
      available: lvl.quantity.toString(),
      requested: requested.toString(),
    });
    return err.withDenied({
      action: input.deniedAction ?? 'stock.issue',
      entityType: 'stock_level',
      input: { itemModelId: input.itemModelId, stockLocationId: input.stockLocationId, available: lvl.quantity.toString(), requested: requested.toString() },
    });
  }
}
