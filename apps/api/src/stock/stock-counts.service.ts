import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditAction } from '../audit/audit-actions';
import { AuditService } from '../audit/audit.service';
import { ApiError } from '../common/api-error';
import { ClockService } from '../common/clock.service';
import { Page, parseFilters, parsePagination, toPage } from '../common/pagination';
import type { Principal } from '../common/permissions';
import { PrismaService } from '../prisma/prisma.service';
import { FlatQuery } from '../assets/flat-query';
import { CreateCountBody, PutCountLinesBody } from './stock.dto';
import { StockAdjustmentsService } from './stock-adjustments.service';
import { StockLedgerService } from './stock-ledger.service';
import { COUNT_STATUSES } from './stock-permissions';
import { monthStart } from './stock-math';

const D = (v: Prisma.Decimal | string | number) => new Prisma.Decimal(v);

const COUNT_INCLUDE = {
  stockLocation: { select: { id: true, name: true, kind: true } },
  countedBy: { select: { id: true, name: true } },
} satisfies Prisma.StockCountInclude;
type CountRow = Prisma.StockCountGetPayload<{ include: typeof COUNT_INCLUDE }>;

function monthOf(d: Date): string {
  return d.toISOString().slice(0, 7);
}

function toCountView(c: CountRow) {
  return {
    id: c.id,
    stockLocation: c.stockLocation,
    month: monthOf(c.periodMonth),
    status: c.status,
    countedBy: c.countedBy,
    startedAt: c.startedAt.toISOString(),
    submittedAt: c.submittedAt?.toISOString() ?? null,
    appliedAt: c.appliedAt?.toISOString() ?? null,
    note: c.note,
  };
}

/** Monthly stock counts (SRS FR-STK-014, FR-STK-015, BR-087, BR-088). */
@Injectable()
export class StockCountsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly clock: ClockService,
    private readonly ledger: StockLedgerService,
    private readonly adjustments: StockAdjustmentsService,
  ) {}

  private get db() {
    return this.prisma.client;
  }

  private async load(id: string): Promise<CountRow> {
    const c = await this.db.stockCount.findUnique({ where: { id }, include: COUNT_INCLUDE });
    if (!c) throw ApiError.notFound('Stock count');
    return c;
  }

  async list(q: FlatQuery): Promise<Page<ReturnType<typeof toCountView> & { lines: number; counted: number; varianceValue: string }>> {
    const paging = parsePagination(q);
    const f = parseFilters(q as unknown as Record<string, unknown>, ['stockLocationId', 'month', 'status']);
    for (const s of f.status ?? []) if (!(COUNT_STATUSES as readonly string[]).includes(s)) throw new ApiError('INVALID_FILTER', `unknown status ${s}`, { field: 'filter[status]' });
    for (const m of f.month ?? []) if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(m)) throw new ApiError('INVALID_FILTER', 'filter[month] is YYYY-MM', { field: 'filter[month]' });
    const where: Prisma.StockCountWhereInput = {
      ...(f.stockLocationId && { stockLocationId: { in: f.stockLocationId } }),
      ...(f.status && { status: { in: f.status as never[] } }),
      ...(f.month && { periodMonth: { in: f.month.map((m) => new Date(`${m}-01T00:00:00Z`)) } }),
    };
    const [rows, total] = await Promise.all([
      this.db.stockCount.findMany({ where, include: COUNT_INCLUDE, orderBy: [{ periodMonth: 'desc' }, { startedAt: 'desc' }], skip: paging.skip, take: paging.take }),
      this.db.stockCount.count({ where }),
    ]);
    const items = [];
    for (const c of rows) {
      const lines = await this.db.stockCountLine.findMany({ where: { stockCountId: c.id }, select: { itemModelId: true, countedQty: true, expectedQty: true } });
      const levels = await this.db.stockLevel.findMany({ where: { stockLocationId: c.stockLocationId }, select: { itemModelId: true, avgUnitCost: true } });
      const avg = new Map(levels.map((l) => [l.itemModelId, l.avgUnitCost]));
      let value = D(0);
      for (const l of lines)
        if (l.countedQty)
          value = value.plus(
            l.countedQty
              .minus(l.expectedQty)
              .abs()
              .mul(avg.get(l.itemModelId) ?? 0),
          );
      items.push({ ...toCountView(c), lines: lines.length, counted: lines.filter((l) => l.countedQty !== null).length, varianceValue: value.toDecimalPlaces(2).toString() });
    }
    return toPage(items, total, paging);
  }

  async get(id: string) {
    const c = await this.load(id);
    const lines = await this.db.stockCountLine.findMany({
      where: { stockCountId: id },
      include: { itemModel: { select: { id: true, name: true, unit: true } }, stockAdjustmentsByStockCountLine: { select: { id: true, status: true, number: true } } },
      orderBy: { itemModel: { name: 'asc' } },
    });
    // BR-088: the expected quantity is frozen at the start; later movements are shown, not folded in.
    const moved = await this.db.stockMovement.groupBy({
      by: ['itemModelId'],
      where: { stockLocationId: c.stockLocationId, occurredAt: { gte: c.startedAt }, stockCountLineId: null, itemModelId: { in: lines.map((l) => l.itemModelId) } },
      _sum: { quantity: true },
      _count: true,
    });
    const movedBy = new Map(moved.map((m) => [m.itemModelId, m]));
    const levels = await this.db.stockLevel.findMany({ where: { stockLocationId: c.stockLocationId }, select: { itemModelId: true, avgUnitCost: true } });
    const avg = new Map(levels.map((l) => [l.itemModelId, l.avgUnitCost]));
    return {
      ...toCountView(c),
      lines: lines.map((l) => ({
        id: l.id,
        itemModel: l.itemModel,
        expectedQty: l.expectedQty.toString(),
        countedQty: l.countedQty?.toString() ?? null,
        variance: l.countedQty ? l.countedQty.minus(l.expectedQty).toString() : null,
        varianceValue: l.countedQty
          ? l.countedQty
              .minus(l.expectedQty)
              .abs()
              .mul(avg.get(l.itemModelId) ?? 0)
              .toDecimalPlaces(2)
              .toString()
          : null,
        note: l.note,
        movedDuringCount: { movements: movedBy.get(l.itemModelId)?._count ?? 0, quantity: (movedBy.get(l.itemModelId)?._sum.quantity ?? D(0)).toString() },
        adjustment: l.stockAdjustmentsByStockCountLine[0] ?? null,
      })),
    };
  }

  /** POST /stock/counts: one open count per location and one per month (409), lines prefilled from the levels. */
  async create(body: CreateCountBody, principal: Pick<Principal, 'userId'>) {
    return this.prisma.runInTx(async () => {
      const loc = await this.ledger.activeLocation(body.stockLocationId);
      const month = body.month ?? monthStart(this.clock.now()).slice(0, 7);
      const periodMonth = new Date(`${month}-01T00:00:00Z`);
      const clash = await this.db.stockCount.findFirst({
        where: { stockLocationId: loc.id, OR: [{ status: 'OPEN' }, { periodMonth, status: { not: 'CANCELLED' } }] },
        select: { id: true, status: true },
      });
      if (clash) throw ApiError.conflict(clash.status === 'OPEN' ? 'This location already has an open count' : `This location already has a count for ${month}`, { stockCountId: clash.id });
      const levels = await this.db.stockLevel.findMany({ where: { stockLocationId: loc.id, itemModel: { archivedAt: null } }, select: { itemModelId: true, quantity: true } });
      const count = await this.db.stockCount.create({
        data: {
          stockLocationId: loc.id,
          periodMonth,
          countedById: principal.userId,
          startedAt: this.clock.now(),
          note: body.note ?? null,
          stockCountLinesByStockCount: { create: levels.map((l) => ({ itemModelId: l.itemModelId, expectedQty: l.quantity })) },
        },
        select: { id: true },
      });
      await this.audit.record({
        action: AuditAction.MASTER_CREATE,
        entityType: 'stock_count',
        entityId: count.id,
        after: { stockLocationId: loc.id, month, lines: levels.length },
      });
      return this.get(count.id);
    });
  }

  /** PUT /stock/counts/{id}/lines: record counted quantities while the count is OPEN. */
  async putLines(id: string, body: PutCountLinesBody) {
    await this.prisma.runInTx(async () => {
      const c = await this.load(id);
      if (c.status !== 'OPEN') throw ApiError.conflict(`The count is ${c.status} and can no longer be edited`, { status: c.status });
      const lines = await this.db.stockCountLine.findMany({ where: { stockCountId: id }, include: { itemModel: { select: { unit: true } } } });
      const byId = new Map(lines.map((l) => [l.id, l]));
      for (const [i, l] of body.lines.entries()) {
        const line = byId.get(l.lineId);
        if (!line) throw ApiError.validation([{ field: `lines.${i}.lineId`, message: 'line does not belong to this count' }]);
        if (!D(l.countedQty).isZero()) this.ledger.assertQuantity(line.itemModel, l.countedQty, `lines.${i}.countedQty`);
      }
      for (const l of body.lines) await this.db.stockCountLine.update({ where: { id: l.lineId }, data: { countedQty: l.countedQty, note: l.note ?? null } });
      await this.audit.record({
        action: AuditAction.MASTER_UPDATE,
        entityType: 'stock_count',
        entityId: id,
        before: body.lines.map((l) => ({ lineId: l.lineId, countedQty: byId.get(l.lineId)!.countedQty?.toString() ?? null })),
        after: body.lines.map((l) => ({ lineId: l.lineId, countedQty: l.countedQty })),
      });
    });
    return this.get(id);
  }

  /** POST /stock/counts/{id}/submit: one COUNT_CORRECTION adjustment per non-zero variance (FR-STK-015). */
  async submit(id: string, principal: Pick<Principal, 'userId'>) {
    await this.prisma.runInTx(async () => {
      const c = await this.load(id);
      if (c.status !== 'OPEN') throw ApiError.conflict(`The count is ${c.status} and cannot be submitted`, { status: c.status });
      const lines = await this.db.stockCountLine.findMany({ where: { stockCountId: id }, include: { itemModel: { select: { name: true } } }, orderBy: { itemModel: { name: 'asc' } } });
      const missing = lines.filter((l) => l.countedQty === null);
      if (missing.length) throw ApiError.businessRule('COUNT_INCOMPLETE', `${missing.length} line(s) have no counted quantity`, { missing: missing.map((m) => m.itemModel.name).slice(0, 20) });
      const month = monthOf(c.periodMonth);
      const raised: { lineId: string; adjustmentId: string; status: string }[] = [];
      for (const l of lines) {
        const variance = l.countedQty!.minus(l.expectedQty);
        if (variance.isZero()) continue;
        const adj = await this.adjustments.createInternal({
          stockLocationId: c.stockLocationId,
          itemModelId: l.itemModelId,
          delta: variance,
          reasonCode: 'COUNT_CORRECTION',
          note: `Count ${month} at ${c.stockLocation.name}: counted ${l.countedQty!.toString()}, expected ${l.expectedQty.toString()}${l.note ? `. ${l.note}` : ''}`.slice(0, 1000),
          requestedById: principal.userId,
          stockCountLineId: l.id,
          audit: 'REQUEST',
        });
        raised.push({ lineId: l.id, adjustmentId: adj.id, status: adj.status });
      }
      // Status changes after the adjustments exist, so an adjustment that applies at once cannot close the count early.
      await this.db.stockCount.update({ where: { id }, data: { status: 'SUBMITTED', submittedAt: this.clock.now() } });
      await this.audit.record({
        action: AuditAction.STOCKCOUNT_SUBMIT,
        entityType: 'stock_count',
        entityId: id,
        before: { status: 'OPEN' },
        after: { status: 'SUBMITTED', lines: lines.length, adjustments: raised },
      });
      await this.adjustments.completeCount(id);
    });
    return this.get(id);
  }
}
