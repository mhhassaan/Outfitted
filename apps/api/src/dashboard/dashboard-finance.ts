import { Injectable } from '@nestjs/common';
import type { DashboardPanel } from '@outfitted/shared';
import { Prisma } from '@prisma/client';
import { workingDaysBetween } from '../approvals/working-days';
import { assetScopeWhere } from '../assets/asset-scope';
import { ASSET_INCLUDE, depreciationOf, WRITTEN_OFF_STATUSES } from '../assets/asset-view';
import { money } from '../assets/depreciation';
import { licenseCost } from '../licenses/license-math';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { type DashboardContext, ownerWhere, PREVIEW } from './dashboard-context';

const SLA_TARGET = 95;

@Injectable()
export class DashboardFinance {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
  ) {}

  async values(ctx: DashboardContext): Promise<DashboardPanel[]> {
    const finance = ctx.scope('reports.finance') === 'ALL';
    const assets = ctx.scope('assets.read');
    const assetCost = ctx.has('assets.cost.read') || finance;
    if (!assetCost) return [];
    const db = this.prisma.client;
    const [book, licenses, purchase] = await Promise.all([
      assets
        ? db.asset.findMany({
            where: { AND: [assetScopeWhere(assets, ctx.principal.userId), { status: { notIn: [...WRITTEN_OFF_STATUSES] } }] },
            select: {
              status: true,
              purchaseCost: true,
              salvageValue: true,
              inServiceDate: true,
              usefulLifeMonthsOverride: true,
              statusChangedAt: true,
              itemModel: { select: { category: { select: { usefulLifeMonths: true, parent: { select: { usefulLifeMonths: true } } } } } },
              disposalsByAsset: ASSET_INCLUDE.disposalsByAsset,
            },
          })
        : null,
      finance && ctx.scope('licenses.read') === 'ALL'
        ? db.softwareLicense.findMany({
            where: { archivedAt: null, status: 'ACTIVE', startDate: { lte: ctx.day } },
            select: { licenseType: true, billingCycle: true, seatsBought: true, costPerSeat: true, currency: true, exchangeRateToPkr: true },
          })
        : null,
      finance && ctx.scope('purchases.read') === 'ALL'
        ? db.$queryRaw<{ gross: string }[]>`
            SELECT COALESCE(SUM(ROUND((line.quantity_received - line.quantity_rejected) * line.unit_cost, 2) + line.tax_amount), 0)::text AS gross
            FROM goods_receipt_lines AS line
            JOIN goods_receipts AS receipt ON receipt.id = line.goods_receipt_id
            JOIN purchase_orders AS po ON po.id = receipt.purchase_order_id
            WHERE receipt.status = 'POSTED' AND line.quantity_received > line.quantity_rejected AND po.currency = 'PKR'
              AND COALESCE(receipt.invoice_date, (receipt.received_at AT TIME ZONE 'Asia/Karachi')::date) BETWEEN ${ctx.monthStart}::date AND ${ctx.day}::date
          `
        : null,
    ]);
    if (book === null && licenses === null && purchase === null) return [];
    return [
      {
        id: 'portfolio',
        title: 'Portfolio value and spend',
        metrics: [
          ...(book === null
            ? []
            : [
                {
                  label: 'Total book value',
                  value: money(book.reduce((sum, asset) => sum.add(depreciationOf(asset, ctx.day).bookValue), new Prisma.Decimal(0))),
                  format: 'money' as const,
                  href: '/assets',
                },
              ]),
          ...(licenses === null
            ? []
            : [
                {
                  label: 'Monthly license spend',
                  value: money(
                    licenses.reduce(
                      (sum, row) =>
                        sum.add(
                          licenseCost({
                            ...row,
                            costPerSeat: row.costPerSeat.toString(),
                            exchangeRateToPkr: row.exchangeRateToPkr.toString(),
                          }).monthlyCostPkr,
                        ),
                      new Prisma.Decimal(0),
                    ),
                  ),
                  format: 'money' as const,
                  href: '/licenses',
                },
              ]),
          ...(purchase === null
            ? []
            : [
                {
                  label: 'PKR purchases this month',
                  value: money(purchase[0].gross),
                  format: 'money' as const,
                  href: '/purchases/spend',
                },
              ]),
        ],
      },
    ];
  }

  async approvals(ctx: DashboardContext): Promise<DashboardPanel[]> {
    if (ctx.scope('reports.finance') !== 'ALL') return [];
    const db = this.prisma.client;
    const [steps, weekend, holidays, purchases, disposals] = await Promise.all([
      db.approval.findMany({
        where: { status: { in: ['APPROVED', 'REJECTED'] }, decidedAt: { gte: ctx.daysAgo(90), lte: ctx.now }, activatedAt: { not: null } },
        select: { activatedAt: true, decidedAt: true },
      }),
      this.settings.get<string[]>('calendar.weekend'),
      this.settings.get<string[]>('calendar.holidays'),
      ctx.scope('purchases.read') ? db.purchaseRequest.count({ where: { ...ownerWhere(ctx, 'purchases.read', 'requesterId', 'requester'), status: 'PENDING_APPROVAL' } }) : null,
      ctx.scope('disposals.read') ? db.disposal.count({ where: { ...ownerWhere(ctx, 'disposals.read', 'proposedById', 'proposedBy'), status: 'PROPOSED' } }) : null,
    ]);
    const withinSla = steps.filter((step) => step.activatedAt && step.decidedAt && workingDaysBetween(step.activatedAt, step.decidedAt, { weekend, holidays }) <= 2).length;
    const share = steps.length ? (withinSla * 100) / steps.length : null;
    return [
      {
        id: 'finance-approvals',
        title: 'Approval turnaround',
        metrics: [
          { label: 'Within 2 working days (95% target)', value: share, format: 'percent', attention: share !== null && share < SLA_TARGET },
          { label: 'Decisions in 90 days', value: steps.length },
          ...(purchases === null ? [] : [{ label: 'Purchases awaiting approval', value: purchases, href: '/purchases/requests?filter[status]=PENDING_APPROVAL' }]),
          ...(disposals === null ? [] : [{ label: 'Disposals awaiting approval', value: disposals, href: '/disposals?filter[status]=PROPOSED' }]),
        ],
      },
    ];
  }

  async exceptions(ctx: DashboardContext): Promise<DashboardPanel[]> {
    const scope = ctx.scope('purchases.read');
    if (!scope) return [];
    const db = this.prisma.client;
    const manageReturns = ctx.has('purchases.receive');
    const finance = ctx.scope('reports.finance') === 'ALL';
    if (!manageReturns && !finance) return [];
    const purchaseRequest = ownerWhere(ctx, 'purchases.read', 'requesterId', 'requester');
    const orderScope = scope === 'ALL' ? {} : { purchaseRequest };
    const returnsWhere: Prisma.VendorReturnWhereInput = { status: { in: ['OPEN', 'SENT'] }, ...(scope === 'ALL' ? {} : { goodsReceiptLine: { goodsReceipt: { purchaseOrder: orderScope } } }) };
    const [returns, shortClosed, withholding] = await Promise.all([
      db.vendorReturn.count({ where: returnsWhere }),
      db.purchaseOrder.count({ where: { ...orderScope, status: 'SHORT_CLOSED' } }),
      finance
        ? db.goodsReceipt.count({
            where: { status: 'POSTED', purchaseOrder: orderScope, withholdingTaxRate: { gt: 0 }, vendorTaxNumberMissing: true },
          })
        : null,
    ]);
    return [
      {
        id: 'purchase-exceptions',
        title: 'Purchase exceptions',
        href: '/purchases',
        metrics: [
          { label: 'Open vendor returns', value: returns, href: '/purchases/vendor-returns' },
          { label: 'Short-closed orders', value: shortClosed, href: '/purchases/orders?filter[status]=SHORT_CLOSED' },
          ...(withholding === null ? [] : [{ label: 'Withholding receipts missing vendor NTN', value: withholding, attention: withholding > 0, href: '/purchases/withholding' }]),
        ],
      },
    ];
  }

  async overrides(ctx: DashboardContext): Promise<DashboardPanel[]> {
    if (ctx.scope('approvals.decide.any') !== 'ALL' || ctx.scope('audit.read') !== 'ALL') return [];
    const db = this.prisma.client;
    const where: Prisma.AuditLogWhereInput = { action: 'approval.override', outcome: 'SUCCESS', createdAt: { gte: ctx.daysAgo(90), lte: ctx.now } };
    const [total, rows] = await Promise.all([
      db.auditLog.count({ where }),
      db.auditLog.findMany({
        where,
        select: { id: true, actorName: true, reason: true, createdAt: true, entityType: true, entityId: true },
        orderBy: { sequence: 'desc' },
        take: PREVIEW,
      }),
    ]);
    return [
      {
        id: 'executive-overrides',
        title: 'Executive overrides',
        href: '/audit?filter[action]=approval.override',
        metrics: [{ label: 'Overrides in 90 days', value: total }],
        rows: rows.map((row) => ({
          id: row.id,
          label: row.actorName,
          detail: row.reason ?? undefined,
          date: row.createdAt.toISOString(),
          href: row.entityId ? `/audit/entities/${row.entityType}/${row.entityId}` : undefined,
        })),
        empty: 'No overrides have been recorded in the last 90 days.',
      },
    ];
  }
}
