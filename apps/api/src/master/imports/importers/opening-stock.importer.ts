import { Injectable } from '@nestjs/common';
import { AuditAction } from '../../../audit/audit-actions';
import { AuditService } from '../../../audit/audit.service';
import { PrismaService } from '../../../prisma/prisma.service';
import { ImportApplyContext, ImportApplyResult, ImportColumn, ImportPlan, ImportRow, Importer, RowErrors } from '../import.types';

const QTY_RE = /^\d{1,9}(\.\d{1,3})?$/;
const COST_RE = /^\d{1,12}(\.\d{1,2})?$/;
export const OPENING_REFERENCE = 'opening balance';

interface StockOp {
  row: number;
  itemModelId: string;
  stockLocationId: string;
  quantity: string;
  unitCost: string;
  currency: string;
}

/**
 * Opening stock balances (FR-MDS-024): one RECEIVE movement per row with the reference "opening balance" and the
 * batch id, in the one transaction of the run. An item and location that already has a movement is rejected;
 * corrections use a stock adjustment.
 */
@Injectable()
export class OpeningStockImporter implements Importer {
  readonly entity = 'opening-stock' as const;
  readonly columns: readonly ImportColumn[] = [
    { name: 'item_model', required: true, example: 'PAPER-A4-80', description: 'SKU, or the exact model name when it is unique' },
    { name: 'stock_location', required: true, example: 'Main Store', description: 'Name of an active stock location' },
    { name: 'quantity', required: true, example: '100', description: 'Greater than 0, up to 3 decimals' },
    { name: 'unit_cost', required: true, example: '450.00', description: '0 or more, two decimals' },
  ];

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async validate(rows: ImportRow[]): Promise<ImportPlan> {
    const errors = new RowErrors();
    const db = this.prisma.client;
    const [models, locations] = await Promise.all([
      db.itemModel.findMany({ where: { archivedAt: null }, select: { id: true, name: true, sku: true, currency: true, isSerialised: true, category: { select: { kind: true } } } }),
      db.stockLocation.findMany({ where: { archivedAt: null }, select: { id: true, name: true } }),
    ]);
    const bySku = new Map(models.filter((m) => m.sku).map((m) => [(m.sku as string).toLowerCase(), m]));
    const byName = new Map<string, typeof models>();
    for (const m of models) byName.set(m.name.toLowerCase(), [...(byName.get(m.name.toLowerCase()) ?? []), m]);
    const locByName = new Map(locations.map((l) => [l.name.toLowerCase(), l]));
    const seen = new Map<string, number>();
    const ops: StockOp[] = [];
    for (const r of rows) {
      const v = r.values;
      const before = errors.list.length;
      const ref = (v.item_model ?? '').trim();
      let model = ref ? bySku.get(ref.toLowerCase()) : undefined;
      if (!model && ref) {
        const named = byName.get(ref.toLowerCase()) ?? [];
        if (named.length > 1) errors.add(r.number, 'item_model', 'AMBIGUOUS', 'several models have this name; use the SKU', ref);
        else model = named[0];
      }
      if (!ref) errors.add(r.number, 'item_model', 'REQUIRED', 'item_model is required');
      else if (!model && errors.list.length === before) errors.add(r.number, 'item_model', 'NOT_FOUND', 'no active item model with this SKU or name', ref);
      else if (model && (model.isSerialised || model.category.kind !== 'CONSUMABLE')) errors.add(r.number, 'item_model', 'NOT_STOCKED', 'only consumable, non-serialised models hold stock', ref);
      const loc = locByName.get((v.stock_location ?? '').trim().toLowerCase());
      if (!(v.stock_location ?? '').trim()) errors.add(r.number, 'stock_location', 'REQUIRED', 'stock_location is required');
      else if (!loc) errors.add(r.number, 'stock_location', 'NOT_FOUND', 'no active stock location with this name', v.stock_location);
      const qty = (v.quantity ?? '').trim();
      if (!QTY_RE.test(qty) || Number(qty) <= 0) errors.add(r.number, 'quantity', 'INVALID', 'a number greater than 0 with at most 3 decimals', qty);
      const cost = (v.unit_cost ?? '').trim();
      if (!COST_RE.test(cost)) errors.add(r.number, 'unit_cost', 'INVALID', 'a number of 0 or more with at most 2 decimals', cost);
      if (errors.list.length > before || !model || !loc) continue;
      const key = `${model.id}|${loc.id}`;
      if (seen.has(key)) {
        errors.add(r.number, 'item_model', 'DUPLICATE_IN_FILE', `this item and location also appear on row ${seen.get(key)}`, ref);
        continue;
      }
      seen.set(key, r.number);
      ops.push({ row: r.number, itemModelId: model.id, stockLocationId: loc.id, quantity: qty, unitCost: cost, currency: model.currency });
    }
    if (ops.length) {
      const has = await db.stockMovement.findMany({
        where: { OR: ops.map((o) => ({ itemModelId: o.itemModelId, stockLocationId: o.stockLocationId })) },
        select: { itemModelId: true, stockLocationId: true },
        distinct: ['itemModelId', 'stockLocationId'],
      });
      const used = new Set(has.map((h) => `${h.itemModelId}|${h.stockLocationId}`));
      for (const o of ops) {
        if (used.has(`${o.itemModelId}|${o.stockLocationId}`))
          errors.add(o.row, 'item_model', 'HAS_MOVEMENTS', 'this item and location already have stock movements; correct it with a stock adjustment');
      }
    }
    return { toCreate: ops.length, toUpdate: 0, errors: errors.list, data: ops };
  }

  async apply(plan: ImportPlan, ctx: ImportApplyContext): Promise<ImportApplyResult> {
    const db = this.prisma.client;
    const ops = plan.data as StockOp[];
    for (const o of ops) {
      const level = await db.stockLevel.findUnique({ where: { itemModelId_stockLocationId: { itemModelId: o.itemModelId, stockLocationId: o.stockLocationId } } });
      const balance = (level ? level.quantity.plus(o.quantity) : o.quantity).toString();
      const mv = await db.stockMovement.create({
        data: {
          itemModelId: o.itemModelId,
          stockLocationId: o.stockLocationId,
          type: 'RECEIVE',
          quantity: o.quantity,
          balanceAfter: balance,
          unitCost: o.unitCost,
          currency: o.currency,
          reference: OPENING_REFERENCE,
          note: `import batch ${ctx.batchId}`,
          performedById: ctx.principal.userId,
        },
      });
      if (level) await db.stockLevel.update({ where: { id: level.id }, data: { quantity: balance } });
      else await db.stockLevel.create({ data: { itemModelId: o.itemModelId, stockLocationId: o.stockLocationId, quantity: balance } });
      await this.audit.record({
        action: AuditAction.STOCK_RECEIVE,
        entityType: 'stock_movement',
        entityId: mv.id,
        after: {
          itemModelId: o.itemModelId,
          stockLocationId: o.stockLocationId,
          type: 'RECEIVE',
          quantity: o.quantity,
          unitCost: o.unitCost,
          balanceAfter: balance,
          reference: OPENING_REFERENCE,
          importBatchId: ctx.batchId,
        },
      });
    }
    return { created: ops.length, updated: 0 };
  }
}
