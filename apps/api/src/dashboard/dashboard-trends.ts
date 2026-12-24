import { Injectable } from '@nestjs/common';
import type { TrendSeries } from '@outfitted/shared';
import { ticketScopeWhere } from '../maintenance/tickets-query.service';
import { PrismaService } from '../prisma/prisma.service';
import { type DashboardContext, DAY, ownerWhere } from './dashboard-context';

/** Number of weekly buckets on a trend chart. The newest bucket is the current week. */
export const TREND_WEEKS = 8;
const MAX_ROWS = 20_000;

/** Monday (UTC) of the week of a date, as YYYY-MM-DD. */
export function weekStartOf(date: Date): string {
  const day = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7));
  return day.toISOString().slice(0, 10);
}

/** The last `count` week starts, oldest first. */
export function recentWeeks(now: Date, count = TREND_WEEKS): string[] {
  const current = new Date(`${weekStartOf(now)}T00:00:00Z`).getTime();
  return Array.from({ length: count }, (_, i) => new Date(current - (count - 1 - i) * 7 * DAY).toISOString().slice(0, 10));
}

type Keys = TrendSeries['keys'];

/** Counts events into weekly buckets. Dates outside the window are ignored. */
export function bucket(weeks: string[], keys: Keys, events: { key: string; at: Date | string | null; amount?: number }[]): TrendSeries['points'] {
  const points = weeks.map((week) => ({ week, values: Object.fromEntries(keys.map((k) => [k.key, 0])) as Record<string, number> }));
  const index = new Map(points.map((p) => [p.week, p]));
  for (const event of events) {
    if (!event.at) continue;
    const point = index.get(weekStartOf(new Date(event.at)));
    if (point && event.key in point.values) point.values[event.key] += event.amount ?? 1;
  }
  return points;
}

type Row = { week: Date; key: string; amount: string };
const fromRows = (rows: Row[]) => rows.map((row) => ({ key: row.key, at: row.week, amount: Number(row.amount) }));

@Injectable()
export class DashboardTrends {
  constructor(private readonly prisma: PrismaService) {}

  /** Every series the caller may see. A series is left out, not empty, when the caller has no right to its data. */
  async forCaller(ctx: DashboardContext): Promise<TrendSeries[]> {
    const weeks = recentWeeks(ctx.now);
    const since = new Date(`${weeks[0]}T00:00:00Z`);
    const built = await Promise.all([
      this.faults(ctx, weeks, since),
      this.requests(ctx, weeks, since),
      this.consumption(ctx, weeks, since),
      this.spend(ctx, weeks, since),
      this.people(ctx, weeks, since),
      this.audit(ctx, weeks, since),
    ]);
    return built.filter((s): s is TrendSeries => !!s);
  }

  private async faults(ctx: DashboardContext, weeks: string[], since: Date): Promise<TrendSeries | null> {
    const scope = ctx.scope('tickets.read');
    if (!scope || !ctx.has('tickets.manage')) return null;
    const where = ticketScopeWhere(scope, ctx.principal.userId);
    const select = { openedAt: true, closedAt: true };
    const rows = await this.prisma.client.maintenanceTicket.findMany({ where: { ...where, OR: [{ openedAt: { gte: since } }, { closedAt: { gte: since } }] }, select, take: MAX_ROWS });
    const keys = [
      { key: 'opened', label: 'Opened' },
      { key: 'closed', label: 'Closed' },
    ];
    return {
      id: 'faults',
      title: 'Faults per week',
      unit: 'count',
      keys,
      href: '/tickets',
      points: bucket(
        weeks,
        keys,
        rows.flatMap((r) => [
          { key: 'opened', at: r.openedAt },
          { key: 'closed', at: r.closedAt },
        ]),
      ),
    };
  }

  private async requests(ctx: DashboardContext, weeks: string[], since: Date): Promise<TrendSeries | null> {
    const scope = ctx.scope('requests.read');
    if (!scope || scope === 'OWN' || !(ctx.has('requests.fulfil') || ctx.has('approvals.decide.any') || scope === 'TEAM')) return null;
    const where = ownerWhere(ctx, 'requests.read', 'requesterId', 'requester');
    const rows = await this.prisma.client.request.findMany({
      where: { ...where, OR: [{ submittedAt: { gte: since } }, { completedAt: { gte: since } }] },
      select: { submittedAt: true, completedAt: true },
      take: MAX_ROWS,
    });
    const keys = [
      { key: 'submitted', label: 'Submitted' },
      { key: 'completed', label: 'Completed' },
    ];
    return {
      id: 'requests',
      title: scope === 'TEAM' ? 'Team requests per week' : 'Requests per week',
      unit: 'count',
      keys,
      points: bucket(
        weeks,
        keys,
        rows.flatMap((r) => [
          { key: 'submitted', at: r.submittedAt },
          { key: 'completed', at: r.completedAt },
        ]),
      ),
    };
  }

  private async consumption(ctx: DashboardContext, weeks: string[], since: Date): Promise<TrendSeries | null> {
    if (ctx.scope('stock.read') !== 'ALL' || !(ctx.has('stock.issue') || ctx.has('stock.adjust'))) return null;
    const rows = await this.prisma.client.$queryRaw<Row[]>`
      SELECT date_trunc('week', occurred_at AT TIME ZONE 'UTC')::date AS week,
             CASE WHEN type IN ('ISSUE', 'BULK_ISSUE') THEN 'issued' ELSE 'received' END AS key,
             SUM(ABS(quantity))::text AS amount
      FROM stock_movements
      WHERE occurred_at >= ${since} AND type IN ('ISSUE', 'BULK_ISSUE', 'RECEIVE')
      GROUP BY 1, 2`;
    const keys = [
      { key: 'issued', label: 'Issued' },
      { key: 'received', label: 'Received' },
    ];
    return { id: 'consumption', title: 'Stock issued and received per week', unit: 'count', keys, href: '/stock', points: bucket(weeks, keys, fromRows(rows)) };
  }

  private async spend(ctx: DashboardContext, weeks: string[], since: Date): Promise<TrendSeries | null> {
    if (ctx.scope('reports.finance') !== 'ALL' || ctx.scope('purchases.read') !== 'ALL') return null;
    const rows = await this.prisma.client.$queryRaw<Row[]>`
      SELECT date_trunc('week', COALESCE(receipt.invoice_date, (receipt.received_at AT TIME ZONE 'Asia/Karachi')::date)::timestamp)::date AS week,
             'purchases' AS key,
             COALESCE(SUM(ROUND((line.quantity_received - line.quantity_rejected) * line.unit_cost, 2) + line.tax_amount), 0)::text AS amount
      FROM goods_receipt_lines AS line
      JOIN goods_receipts AS receipt ON receipt.id = line.goods_receipt_id
      JOIN purchase_orders AS po ON po.id = receipt.purchase_order_id
      WHERE receipt.status = 'POSTED' AND line.quantity_received > line.quantity_rejected AND po.currency = 'PKR'
        AND COALESCE(receipt.invoice_date, (receipt.received_at AT TIME ZONE 'Asia/Karachi')::date) >= ${since}::date
      GROUP BY 1`;
    const keys = [{ key: 'purchases', label: 'Purchases received' }];
    return { id: 'spend', title: 'Purchases per week', unit: 'pkr', keys, href: '/purchases/orders', points: bucket(weeks, keys, fromRows(rows)) };
  }

  private async people(ctx: DashboardContext, weeks: string[], since: Date): Promise<TrendSeries | null> {
    if (!ctx.has('employees.manage') || !ctx.scope('employees.read')) return null;
    const rows = await this.prisma.client.employeeEvent.findMany({
      where: { ...ownerWhere(ctx, 'employees.read', 'userId', 'user'), type: { in: ['JOINER', 'LEAVER'] }, effectiveDate: { gte: since } },
      select: { type: true, effectiveDate: true },
      take: MAX_ROWS,
    });
    const keys = [
      { key: 'joiners', label: 'Joiners' },
      { key: 'leavers', label: 'Leavers' },
    ];
    return {
      id: 'people',
      title: 'Joiners and leavers per week',
      unit: 'count',
      keys,
      href: '/employees/events',
      points: bucket(
        weeks,
        keys,
        rows.map((r) => ({ key: r.type === 'JOINER' ? 'joiners' : 'leavers', at: r.effectiveDate })),
      ),
    };
  }

  private async audit(ctx: DashboardContext, weeks: string[], since: Date): Promise<TrendSeries | null> {
    if (ctx.scope('audit.read') !== 'ALL' || !ctx.has('jobs.run')) return null;
    const rows = await this.prisma.client.$queryRaw<Row[]>`
      SELECT date_trunc('week', created_at AT TIME ZONE 'UTC')::date AS week,
             CASE WHEN outcome = 'DENIED' THEN 'denied' ELSE 'actions' END AS key,
             COUNT(*)::text AS amount
      FROM audit_logs WHERE created_at >= ${since} GROUP BY 1, 2`;
    const keys = [
      { key: 'actions', label: 'Actions' },
      { key: 'denied', label: 'Denied' },
    ];
    return { id: 'audit', title: 'Audit log entries per week', unit: 'count', keys, href: '/audit', points: bucket(weeks, keys, fromRows(rows)) };
  }
}
