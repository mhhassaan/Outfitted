import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ApiError } from '../common/api-error';
import { Page, PageParams, parseFilters, parsePagination, parseSort, toPage } from '../common/pagination';
import type { Principal } from '../common/permissions';
import { FlatQuery } from '../assets/flat-query';
import type { CsvColumn } from '../master/csv/csv';
import { PrismaService } from '../prisma/prisma.service';
import { MOVEMENT_INCLUDE, MovementView, toMovementView } from './stock-view';
import { MOVEMENT_TYPES, StockPerm } from './stock-permissions';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TZ_OFFSET = '+05:00'; // Asia/Karachi has no daylight saving

function uuids(f: Record<string, string[]>, key: string): string[] | undefined {
  const v = f[key];
  if (!v) return undefined;
  for (const x of v) if (!UUID.test(x)) throw new ApiError('INVALID_FILTER', `filter[${key}] must be a UUID`, { field: `filter[${key}]` });
  return v;
}

function dateBound(f: Record<string, string[]>, key: string, end: boolean): Date | undefined {
  const v = f[key]?.[0];
  if (v === undefined) return undefined;
  if (!DATE.test(v) || Number.isNaN(Date.parse(`${v}T00:00:00Z`))) throw new ApiError('INVALID_FILTER', `filter[${key}] must be YYYY-MM-DD`, { field: `filter[${key}]` });
  const start = new Date(`${v}T00:00:00${TZ_OFFSET}`);
  return end ? new Date(start.getTime() + 86_400_000) : start;
}

function floors(f: Record<string, string[]>): number[] | undefined {
  if (!f.floor) return undefined;
  return f.floor.map((x) => {
    if (!/^\d{1,3}$/.test(x)) throw new ApiError('INVALID_FILTER', 'filter[floor] is a floor number', { field: 'filter[floor]' });
    return Number(x);
  });
}

export const MOVEMENT_FILTERS = ['type', 'itemModelId', 'stockLocationId', 'actorId', 'floor', 'from', 'to', 'requestId'] as const;
export const LEVEL_FILTERS = ['stockLocationId', 'itemModelId', 'categoryId', 'belowReorder', 'kind'] as const;
const LEVEL_SORT = ['item', 'location', 'quantity', 'value', 'lastMovement'] as const;

interface LevelSqlRow {
  id: string;
  item_model_id: string;
  item_name: string;
  unit: string;
  sku: string | null;
  category_id: string;
  category_name: string;
  stock_location_id: string;
  location_name: string;
  kind: 'STORE' | 'PANTRY';
  floor_number: number | null;
  quantity: string;
  avg_unit_cost: string;
  reorder_point: string | null;
  reorder_source: 'LOCATION' | 'ITEM' | null;
  last_movement_at: Date | null;
  total: bigint;
}

export function toLevelView(r: LevelSqlRow) {
  const qty = new Prisma.Decimal(r.quantity);
  const avg = new Prisma.Decimal(r.avg_unit_cost);
  return {
    id: r.id,
    itemModel: { id: r.item_model_id, name: r.item_name, unit: r.unit, sku: r.sku, categoryId: r.category_id, categoryName: r.category_name },
    stockLocation: { id: r.stock_location_id, name: r.location_name, kind: r.kind, floor: r.floor_number },
    quantity: qty.toString(),
    reorderPoint: r.reorder_point === null ? null : new Prisma.Decimal(r.reorder_point).toString(),
    reorderPointSource: r.reorder_source,
    belowReorder: r.reorder_point !== null && qty.lte(r.reorder_point),
    avgUnitCost: avg.toDecimalPlaces(2).toString(),
    value: qty.mul(avg).toDecimalPlaces(2).toString(),
    lastMovementAt: r.last_movement_at?.toISOString() ?? null,
  };
}
export type LevelView = ReturnType<typeof toLevelView>;

/** Stock levels and the movement history (SRS FR-STK-020, FR-STK-021, 5.2.2 Stock). Read only. */
@Injectable()
export class StockQueryService {
  constructor(private readonly prisma: PrismaService) {}

  private get db() {
    return this.prisma.client;
  }

  /** The levels list: quantity, effective reorder point, last movement and value at the weighted average cost. */
  async levels(q: FlatQuery, opts: { unpaged?: boolean; paging?: PageParams } = {}): Promise<Page<LevelView>> {
    const paging = opts.paging ?? (opts.unpaged ? { page: 1, pageSize: 5000, skip: 0, take: 5000 } : parsePagination(q));
    const f = parseFilters(q as unknown as Record<string, unknown>, LEVEL_FILTERS);
    const sort = parseSort(q.sort, LEVEL_SORT, [
      { field: 'item', direction: 'asc' },
      { field: 'location', direction: 'asc' },
    ]);
    const conds: Prisma.Sql[] = [Prisma.sql`m.archived_at IS NULL`];
    const ids = (key: string, col: Prisma.Sql) => {
      const v = uuids(f, key);
      if (v) conds.push(Prisma.sql`${col} IN (${Prisma.join(v.map((x) => Prisma.sql`${x}::uuid`))})`);
    };
    ids('stockLocationId', Prisma.sql`l.stock_location_id`);
    ids('itemModelId', Prisma.sql`l.item_model_id`);
    ids('categoryId', Prisma.sql`m.category_id`);
    if (f.kind) {
      for (const k of f.kind) if (k !== 'STORE' && k !== 'PANTRY') throw new ApiError('INVALID_FILTER', 'filter[kind] is STORE or PANTRY', { field: 'filter[kind]' });
      conds.push(Prisma.sql`s.kind IN (${Prisma.join(f.kind.map((k) => Prisma.sql`${k}::stock_location_kind`))})`);
    }
    if (f.belowReorder) {
      const v = f.belowReorder[0];
      if (v !== 'true' && v !== 'false') throw new ApiError('INVALID_FILTER', 'filter[belowReorder] must be true or false', { field: 'filter[belowReorder]' });
      const below = Prisma.sql`COALESCE(l.reorder_point, m.reorder_point) IS NOT NULL AND l.quantity <= COALESCE(l.reorder_point, m.reorder_point)`;
      conds.push(v === 'true' ? below : Prisma.sql`NOT (${below})`);
    }
    if (q.q) conds.push(Prisma.sql`(m.name ILIKE ${'%' + q.q.trim() + '%'} OR m.sku ILIKE ${'%' + q.q.trim() + '%'})`);
    const orderCols: Record<string, Prisma.Sql> = {
      item: Prisma.sql`m.name`,
      location: Prisma.sql`s.name`,
      quantity: Prisma.sql`l.quantity`,
      value: Prisma.sql`(l.quantity * l.avg_unit_cost)`,
      lastMovement: Prisma.sql`last_movement_at`,
    };
    const order = Prisma.join(sort.map((s) => Prisma.sql`${orderCols[s.field]} ${s.direction === 'desc' ? Prisma.sql`DESC` : Prisma.sql`ASC`} NULLS LAST`));
    const rows = await this.db.$queryRaw<LevelSqlRow[]>`
      SELECT l.id::text AS id, l.item_model_id::text AS item_model_id, m.name AS item_name, m.unit, m.sku,
             c.id::text AS category_id, c.name AS category_name,
             l.stock_location_id::text AS stock_location_id, s.name AS location_name, s.kind::text AS kind, loc.floor_number,
             l.quantity::text AS quantity, l.avg_unit_cost::text AS avg_unit_cost,
             COALESCE(l.reorder_point, m.reorder_point)::text AS reorder_point,
             CASE WHEN l.reorder_point IS NOT NULL THEN 'LOCATION' WHEN m.reorder_point IS NOT NULL THEN 'ITEM' END AS reorder_source,
             (SELECT max(x.occurred_at) FROM stock_movements x WHERE x.item_model_id = l.item_model_id AND x.stock_location_id = l.stock_location_id) AS last_movement_at,
             count(*) OVER() AS total
        FROM stock_levels l
        JOIN item_models m ON m.id = l.item_model_id
        JOIN categories c ON c.id = m.category_id
        JOIN stock_locations s ON s.id = l.stock_location_id
        LEFT JOIN locations loc ON loc.id = s.location_id
       WHERE ${Prisma.join(conds, ' AND ')}
       ORDER BY ${order}, l.id
       LIMIT ${paging.take} OFFSET ${paging.skip}`;
    return toPage(rows.map(toLevelView), rows.length ? Number(rows[0].total) : await this.levelCountWhenEmptyPage(conds, paging.skip), paging);
  }

  private async levelCountWhenEmptyPage(conds: Prisma.Sql[], skip: number): Promise<number> {
    if (skip === 0) return 0;
    const r = await this.db.$queryRaw<{ n: bigint }[]>`
      SELECT count(*)::bigint AS n FROM stock_levels l JOIN item_models m ON m.id = l.item_model_id
        JOIN stock_locations s ON s.id = l.stock_location_id WHERE ${Prisma.join(conds, ' AND ')}`;
    return Number(r[0].n);
  }

  private movementWhere(q: FlatQuery): { where: Prisma.StockMovementWhereInput; orderBy: Prisma.StockMovementOrderByWithRelationInput[] } {
    const f = parseFilters(q as unknown as Record<string, unknown>, MOVEMENT_FILTERS);
    for (const t of f.type ?? []) if (!(MOVEMENT_TYPES as readonly string[]).includes(t)) throw new ApiError('INVALID_FILTER', `unknown movement type ${t}`, { field: 'filter[type]' });
    const from = dateBound(f, 'from', false);
    const to = dateBound(f, 'to', true);
    const fl = floors(f);
    const sort = parseSort(q.sort, ['occurredAt', 'quantity'], [{ field: 'occurredAt', direction: 'desc' }]);
    const and: Prisma.StockMovementWhereInput[] = [];
    const sl = uuids(f, 'stockLocationId');
    const im = uuids(f, 'itemModelId');
    const actor = uuids(f, 'actorId');
    const req = uuids(f, 'requestId');
    if (f.type) and.push({ type: { in: f.type as never[] } });
    if (sl) and.push({ stockLocationId: { in: sl } });
    if (im) and.push({ itemModelId: { in: im } });
    if (actor) and.push({ performedById: { in: actor } });
    if (req) and.push({ requestId: { in: req } });
    if (fl) and.push({ stockLocation: { location: { floorNumber: { in: fl } } } });
    if (from || to) and.push({ occurredAt: { ...(from && { gte: from }), ...(to && { lt: to }) } });
    if (q.q)
      and.push({
        OR: [
          { itemModel: { name: { contains: q.q.trim(), mode: 'insensitive' } } },
          { reference: { contains: q.q.trim(), mode: 'insensitive' } },
          { recipientName: { contains: q.q.trim(), mode: 'insensitive' } },
        ],
      });
    return {
      where: and.length ? { AND: and } : {},
      orderBy: [...sort.map((s) => ({ [s.field]: s.direction }) as Prisma.StockMovementOrderByWithRelationInput), { createdAt: 'desc' }, { id: 'desc' }],
    };
  }

  /** The movement history per item and location with filters by type, floor, actor and date (FR-STK-021). */
  async movements(q: FlatQuery, paging: PageParams = parsePagination(q)): Promise<Page<MovementView>> {
    const { where, orderBy } = this.movementWhere(q);
    const [rows, total] = await Promise.all([
      this.db.stockMovement.findMany({ where, include: MOVEMENT_INCLUDE, orderBy, skip: paging.skip, take: paging.take }),
      this.db.stockMovement.count({ where }),
    ]);
    return toPage(rows.map(toMovementView), total, paging);
  }

  async movementRows(q: FlatQuery, limit: number): Promise<MovementView[]> {
    const { where, orderBy } = this.movementWhere(q);
    const rows = await this.db.stockMovement.findMany({ where, include: MOVEMENT_INCLUDE, orderBy, take: limit + 1 });
    return rows.map(toMovementView);
  }

  // ---- reports (stock only; they live here until a reports module exists) --------------------------------------------

  private requireReports(p: Pick<Principal, 'permissions'>): void {
    if (!p.permissions.has(StockPerm.REPORTS_VIEW)) throw ApiError.forbidden('Missing permission', { required: [StockPerm.REPORTS_VIEW] });
  }

  /** GET /reports/stock-levels: levels with the reorder flag, and the value at the average cost. */
  async reportLevels(q: FlatQuery, p: Pick<Principal, 'permissions'>) {
    this.requireReports(p);
    const page = await this.levels(q, { unpaged: true });
    const totalValue = page.items.reduce((s, r) => s.plus(r.value), new Prisma.Decimal(0));
    return { items: page.items, total: page.total, summary: { totalValue: totalValue.toDecimalPlaces(2).toString(), belowReorder: page.items.filter((i) => i.belowReorder).length } };
  }

  private reportBounds(q: FlatQuery) {
    const f = parseFilters(q as unknown as Record<string, unknown>, ['from', 'to', 'floor']);
    const from = dateBound(f, 'from', false);
    const to = dateBound(f, 'to', true);
    return { from: from ?? null, to: to ?? null, floors: floors(f) ?? null };
  }

  /** GET /reports/stock-usage-by-floor: bulk issue quantity and value per floor pantry and month (FR-STK-026). */
  async reportUsageByFloor(q: FlatQuery, p: Pick<Principal, 'permissions'>) {
    this.requireReports(p);
    const { from, to, floors: fl } = this.reportBounds(q);
    const rows = await this.db.$queryRaw<{ month: string; floor_number: number | null; pantry: string; quantity: string; value: string }[]>`
      SELECT to_char(date_trunc('month', b.occurred_at AT TIME ZONE 'Asia/Karachi'), 'YYYY-MM') AS month,
             loc.floor_number, s.name AS pantry,
             sum(-b.quantity)::text AS quantity,
             sum(-b.quantity * coalesce(b.unit_cost, 0))::numeric(14,2)::text AS value
        FROM stock_movements b
        JOIN stock_movements t ON t.counterpart_id = b.id AND t.type = 'TRANSFER_IN'
        JOIN stock_locations s ON s.id = t.stock_location_id
        LEFT JOIN locations loc ON loc.id = s.location_id
       WHERE b.type = 'BULK_ISSUE'
         AND NOT EXISTS (SELECT 1 FROM stock_movements r WHERE r.reverses_movement_id = b.id)
         AND (${from}::timestamptz IS NULL OR b.occurred_at >= ${from}::timestamptz)
         AND (${to}::timestamptz IS NULL OR b.occurred_at < ${to}::timestamptz)
         AND (${fl}::int[] IS NULL OR loc.floor_number = ANY(${fl}::int[]))
       GROUP BY 1, 2, 3
       ORDER BY 1 DESC, 2 NULLS LAST`;
    return { items: rows.map((r) => ({ month: r.month, floor: r.floor_number, pantry: r.pantry, quantity: r.quantity, value: r.value })) };
  }

  /** GET /reports/shrinkage: value lost per item, floor and reason code (BR-095, FR-STK-024). */
  async reportShrinkage(q: FlatQuery, p: Pick<Principal, 'permissions'>) {
    this.requireReports(p);
    const { from, to, floors: fl } = this.reportBounds(q);
    const rows = await this.db.$queryRaw<{ item_model_id: string; item: string; floor_number: number | null; location: string; reason: string; quantity: string; value: string }[]>`
      SELECT m.item_model_id::text AS item_model_id, i.name AS item, loc.floor_number, s.name AS location, m.reason_code::text AS reason,
             sum(-m.quantity)::text AS quantity,
             sum(-m.quantity * coalesce(m.unit_cost, 0))::numeric(14,2)::text AS value
        FROM stock_movements m
        JOIN item_models i ON i.id = m.item_model_id
        JOIN stock_locations s ON s.id = m.stock_location_id
        LEFT JOIN locations loc ON loc.id = s.location_id
       WHERE m.type = 'ADJUST' AND m.quantity < 0 AND m.reverses_movement_id IS NULL
         AND (${from}::timestamptz IS NULL OR m.occurred_at >= ${from}::timestamptz)
         AND (${to}::timestamptz IS NULL OR m.occurred_at < ${to}::timestamptz)
         AND (${fl}::int[] IS NULL OR loc.floor_number = ANY(${fl}::int[]))
       GROUP BY 1, 2, 3, 4, 5
       ORDER BY sum(-m.quantity * coalesce(m.unit_cost, 0)) DESC, 2`;
    const items = rows.map((r) => ({ itemModelId: r.item_model_id, item: r.item, floor: r.floor_number, stockLocation: r.location, reasonCode: r.reason, quantity: r.quantity, value: r.value }));
    const sumBy = (key: 'reasonCode' | 'floor' | 'item') => {
      const m = new Map<string, Prisma.Decimal>();
      for (const i of items) m.set(String(i[key]), (m.get(String(i[key])) ?? new Prisma.Decimal(0)).plus(i.value));
      return [...m.entries()].map(([k, v]) => ({ [key]: k === 'null' ? null : k, value: v.toString() }));
    };
    return {
      items,
      byReason: sumBy('reasonCode'),
      byFloor: sumBy('floor'),
      byItem: sumBy('item'),
      total: items.reduce((s, i) => s.plus(i.value), new Prisma.Decimal(0)).toString(),
    };
  }
}

export const MOVEMENT_CSV_COLUMNS: CsvColumn<MovementView>[] = [
  { header: 'Date', value: (r) => r.occurredAt },
  { header: 'Type', value: (r) => r.type },
  { header: 'Item', value: (r) => r.itemModel.name },
  { header: 'Location', value: (r) => r.stockLocation.name },
  { header: 'Floor', value: (r) => r.stockLocation.floor, type: 'number' },
  { header: 'Quantity', value: (r) => r.quantity, type: 'number' },
  { header: 'Balance after', value: (r) => r.balanceAfter, type: 'number' },
  { header: 'Unit cost', value: (r) => r.unitCost, type: 'number' },
  { header: 'Value', value: (r) => r.value, type: 'number' },
  { header: 'Reason', value: (r) => r.reasonCode },
  { header: 'Reference', value: (r) => r.reference },
  { header: 'Recipient', value: (r) => r.recipient?.name },
  { header: 'By', value: (r) => r.performedBy.name },
  { header: 'Note', value: (r) => r.note },
];
