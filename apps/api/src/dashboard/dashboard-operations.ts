import { Injectable } from '@nestjs/common';
import type { DashboardPanel } from '@outfitted/shared';
import type { Prisma } from '@prisma/client';
import { canManageCategory, assetScopeWhere } from '../assets/asset-scope';
import { dateOnly } from '../assets/asset-view';
import { ticketScopeWhere } from '../maintenance/tickets-query.service';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { type DashboardContext, ownerWhere, PREVIEW } from './dashboard-context';
import { OPEN_REQUESTS } from './dashboard-people';

@Injectable()
export class DashboardOperations {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
  ) {}

  private async managedCategories(ctx: DashboardContext): Promise<string[]> {
    const categories = await this.prisma.client.category.findMany({
      select: { id: true, parentId: true, managedByRole: { select: { code: true } } },
    });
    const byId = new Map(categories.map((row) => [row.id, row]));
    return categories
      .filter((category) => {
        let current: (typeof categories)[number] | undefined = category;
        const visited = new Set<string>();
        while (current && !visited.has(current.id)) {
          if (current.managedByRole) return canManageCategory(ctx.principal, current.managedByRole.code);
          visited.add(current.id);
          current = current.parentId ? byId.get(current.parentId) : undefined;
        }
        return !current;
      })
      .map((category) => category.id);
  }

  async assets(ctx: DashboardContext): Promise<DashboardPanel[]> {
    const assets = ctx.scope('assets.read');
    if (!assets || !(ctx.has('assets.update') || ctx.has('approvals.decide.any') || ctx.has('jobs.run'))) return [];
    const db = this.prisma.client;
    const isManagement = ctx.has('approvals.decide.any') || ctx.has('jobs.run');
    const categories = isManagement ? null : await this.managedCategories(ctx);
    const where: Prisma.AssetWhereInput = {
      ...assetScopeWhere(assets, ctx.principal.userId),
      ...(categories !== null ? { itemModel: { categoryId: { in: categories } } } : {}),
    };
    const warranty = { ...where, warrantyEnd: { gte: ctx.day, lte: ctx.daysFromToday(30) }, status: { notIn: ['DISPOSED', 'RETIRED', 'LOST'] } } satisfies Prisma.AssetWhereInput;
    const [statuses, warranties, warrantyCount] = await Promise.all([
      db.asset.groupBy({ by: ['status'], where, _count: { _all: true }, orderBy: { status: 'asc' } }),
      db.asset.findMany({
        where: warranty,
        select: { id: true, tag: true, warrantyEnd: true, itemModel: { select: { name: true } } },
        orderBy: [{ warrantyEnd: 'asc' }, { id: 'asc' }],
        take: PREVIEW,
      }),
      db.asset.count({ where: warranty }),
    ]);
    return [
      {
        id: 'assets',
        title: 'Asset status',
        href: '/assets',
        metrics: [
          { label: 'Total assets', value: statuses.reduce((sum, status) => sum + status._count._all, 0) },
          ...statuses.map(({ status, _count }) => ({ label: status, value: _count._all, href: `/assets?filter[status]=${status}` })),
        ],
      },
      {
        id: 'warranties',
        title: 'Warranty ending',
        href: '/assets',
        metrics: [{ label: 'Expiring in 30 days', value: warrantyCount }],
        rows: warranties.map((row) => ({ id: row.id, label: row.tag, detail: row.itemModel.name, date: dateOnly(row.warrantyEnd), href: `/assets/${row.id}` })),
        empty: 'No warranties end in the next 30 days.',
      },
    ];
  }

  async requests(ctx: DashboardContext): Promise<DashboardPanel[]> {
    if (!ctx.scope('requests.read') || !(ctx.has('requests.fulfil') || ctx.has('approvals.decide.any'))) return [];
    const db = this.prisma.client;
    const where = ownerWhere(ctx, 'requests.read', 'requesterId', 'requester');
    const [queue, urgent] = await Promise.all([
      ctx.has('requests.fulfil')
        ? db.request.groupBy({
            by: ['status'],
            where: { ...where, status: { in: ['APPROVED', 'IN_FULFILMENT'] }, kind: { notIn: ['LOAN', 'FAULT'] } },
            _count: { _all: true },
            orderBy: { status: 'asc' },
          })
        : null,
      ctx.has('approvals.decide.any') ? db.request.count({ where: { ...where, urgent: true, status: { in: OPEN_REQUESTS } } }) : null,
    ]);
    return [
      {
        id: 'request-queue',
        title: 'Request queue',
        href: queue === null ? undefined : '/fulfilment',
        metrics: [
          ...(queue === null
            ? []
            : [
                { label: 'Ready to fulfil', value: queue.find((row) => row.status === 'APPROVED')?._count._all ?? 0 },
                { label: 'In fulfilment', value: queue.find((row) => row.status === 'IN_FULFILMENT')?._count._all ?? 0 },
              ]),
          ...(urgent === null ? [] : [{ label: 'Open urgent requests', value: urgent, attention: urgent > 0 }]),
        ],
      },
    ];
  }

  async ticketsAndLoans(ctx: DashboardContext): Promise<DashboardPanel[]> {
    const db = this.prisma.client;
    const [tickets, loans, lostReview] = await Promise.all([
      ctx.has('tickets.manage') && ctx.scope('tickets.read')
        ? db.maintenanceTicket.groupBy({
            by: ['priority'],
            where: { ...ticketScopeWhere(ctx.scope('tickets.read')!, ctx.principal.userId), status: { in: ['OPEN', 'IN_PROGRESS', 'WAITING_VENDOR'] } },
            _count: { _all: true },
            orderBy: { priority: 'desc' },
          })
        : null,
      ctx.scope('loans.manage')
        ? db.loan.groupBy({
            by: ['status'],
            where: {
              ...ownerWhere(ctx, 'loans.manage', 'borrowerId', 'borrower'),
              status: { in: ['ACTIVE', 'EXTENDED', 'OVERDUE'] },
              dueAt: { lte: ctx.daysFromToday(7) },
              returnedAt: null,
            },
            _count: { _all: true },
            orderBy: { status: 'asc' },
          })
        : null,
      ctx.scope('loans.manage') && ctx.scope('assets.read')
        ? db.loan.count({
            where: {
              ...ownerWhere(ctx, 'loans.manage', 'borrowerId', 'borrower'),
              status: 'OVERDUE',
              asset: { ...assetScopeWhere(ctx.scope('assets.read')!, ctx.principal.userId), lossReviewPending: true },
            },
          })
        : null,
    ]);
    const overdue = loans?.find((row) => row.status === 'OVERDUE')?._count._all ?? 0;
    return [
      ...(tickets === null
        ? []
        : [
            {
              id: 'tickets',
              title: 'Open tickets',
              href: '/tickets',
              metrics: ['URGENT', 'HIGH', 'MEDIUM', 'LOW'].map((priority) => ({
                label: priority,
                value: tickets.find((row) => row.priority === priority)?._count._all ?? 0,
              })),
            },
          ]),
      ...(loans === null
        ? []
        : [
            {
              id: 'loans',
              title: 'Pool loans',
              href: '/loans',
              metrics: [
                { label: 'Due within 7 days', value: loans.reduce((sum, row) => sum + row._count._all, 0) - overdue },
                { label: 'Overdue', value: overdue, attention: overdue > 0 },
                ...(lostReview === null ? [] : [{ label: 'Flagged for lost review', value: lostReview, href: '/loans/lost-review' }]),
              ],
            },
          ]),
    ];
  }

  async licenses(ctx: DashboardContext): Promise<DashboardPanel[]> {
    if (ctx.scope('licenses.read') !== 'ALL' || !(ctx.has('licenses.assign') || ctx.has('reports.finance'))) return [];
    const db = this.prisma.client;
    const where: Prisma.SoftwareLicenseWhereInput = { archivedAt: null, status: 'ACTIVE' };
    const cutoff = ctx.has('licenses.assign') ? ctx.daysAgo(await this.settings.get<number>('license.reclaimDays')) : null;
    const renewing = { ...where, renewalDate: { gte: ctx.day, lte: ctx.daysFromToday(60) } };
    const [seats, renewals, candidates] = await Promise.all([
      db.$queryRaw<{ bought: number; unused: number }[]>`
        SELECT COALESCE(SUM(seats_bought), 0)::int AS bought,
               COALESCE(SUM(GREATEST(seats_bought - seats_assigned, 0)), 0)::int AS unused
        FROM software_licenses
        WHERE archived_at IS NULL AND status = 'ACTIVE' AND license_type <> 'USAGE_BASED'
      `,
      db.softwareLicense.count({ where: renewing }),
      cutoff
        ? db.licenseSeat.count({
            where: {
              revokedAt: null,
              license: where,
              OR: [{ user: { status: 'INACTIVE' } }, { lastUsedAt: { lt: cutoff } }, { lastUsedAt: null, assignedAt: { lt: cutoff } }],
            },
          })
        : null,
    ]);
    const { bought, unused } = seats[0];
    const share = bought ? (unused * 100) / bought : 0;
    return [
      {
        id: 'software',
        title: 'Software licenses',
        href: '/licenses',
        metrics: [
          { label: 'Renewing in 60 days', value: renewals },
          { label: 'Unused seats', value: unused },
          { label: 'Unused seat share (5% target)', value: share, format: 'percent', attention: share > 5 },
          ...(candidates === null ? [] : [{ label: 'Reclaim candidates', value: candidates, href: '/licenses/reclaim' }]),
        ],
      },
    ];
  }

  async stock(ctx: DashboardContext): Promise<DashboardPanel[]> {
    if (ctx.scope('stock.read') !== 'ALL' || !(ctx.has('stock.issue') || ctx.has('stock.adjust'))) return [];
    const db = this.prisma.client;
    const [low, pantry, recent, adjustments] = await Promise.all([
      db.$queryRaw<{ count: number }[]>`
        SELECT COUNT(*)::int AS count FROM stock_levels AS level
        JOIN item_models AS item ON item.id = level.item_model_id
        JOIN stock_locations AS location ON location.id = level.stock_location_id
        WHERE item.archived_at IS NULL AND location.archived_at IS NULL
          AND level.quantity <= COALESCE(level.reorder_point, item.reorder_point)
      `,
      db.$queryRaw<{ id: string; name: string; stocked: number; low: number }[]>`
        SELECT pantry.id, pantry.name, COUNT(level.id) FILTER (WHERE level.quantity > 0)::int AS stocked,
               COUNT(level.id) FILTER (WHERE level.quantity <= COALESCE(level.reorder_point, item.reorder_point))::int AS low
        FROM stock_locations AS pantry
        LEFT JOIN stock_levels AS level ON level.stock_location_id = pantry.id
        LEFT JOIN item_models AS item ON item.id = level.item_model_id
        WHERE pantry.kind = 'PANTRY' AND pantry.archived_at IS NULL AND item.archived_at IS NULL
        GROUP BY pantry.id, pantry.name ORDER BY pantry.name, pantry.id
      `,
      db.stockMovement.findMany({
        where: { type: 'BULK_ISSUE' },
        select: { id: true, quantity: true, occurredAt: true, itemModel: { select: { name: true, unit: true } } },
        orderBy: [{ occurredAt: 'desc' }, { id: 'asc' }],
        take: PREVIEW,
      }),
      ctx.has('stock.adjust') ? db.stockAdjustment.count({ where: { status: 'PENDING_APPROVAL' } }) : null,
    ]);
    return [
      {
        id: 'stock',
        title: 'Stock',
        href: '/stock',
        metrics: [
          { label: 'Lines at or below reorder point', value: low[0].count, attention: low[0].count > 0, href: '/stock?filter[belowReorder]=true' },
          ...(adjustments === null ? [] : [{ label: 'Adjustments awaiting approval', value: adjustments, href: '/stock/adjustments' }]),
        ],
      },
      {
        id: 'pantry',
        title: 'Pantry by location',
        href: '/stock?filter[kind]=PANTRY',
        rows: pantry.map((row) => ({ id: row.id, label: row.name, detail: `${row.stocked} stocked lines · ${row.low} at or below reorder point`, href: `/stock?filter[stockLocationId]=${row.id}` })),
        empty: 'No pantry locations are configured.',
      },
      {
        id: 'bulk-issues',
        title: 'Recent bulk issues',
        href: '/stock/movements?filter[type]=BULK_ISSUE',
        rows: recent.map((row) => ({
          id: row.id,
          label: row.itemModel.name,
          detail: `${row.quantity.abs().toString()} ${row.itemModel.unit}`,
          date: row.occurredAt.toISOString(),
        })),
        empty: 'No stock has been issued in bulk.',
      },
    ];
  }
}
