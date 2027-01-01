import { Controller, Get, Query } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags, ApiOkResponse, ApiQuery } from '@nestjs/swagger';
import { Prisma } from '@prisma/client';
import { isUUID } from 'class-validator';
import { AuditAction } from '../audit/audit-actions';
import { AuditService } from '../audit/audit.service';
import { CurrentPrincipal } from '../auth/current-principal.decorator';
import { parseListQuery } from '../approvals/list-query';
import { formatFinancialYear, parseFinancialYear } from '../common/financial-year';
import { ApiError } from '../common/api-error';
import { ApiErrorResponses } from '../common/api-docs';
import { toPage } from '../common/pagination';
import { Principal, RequirePermission } from '../common/permissions';
import { requireReportScope } from '../reports/report-access';
import { PrismaService } from '../prisma/prisma.service';

interface SpendRow {
  vendorId: string;
  vendorName: string;
  categoryId: string;
  categoryName: string;
  financialYear: string;
  currency: string;
  net: string;
  tax: string;
  gross: string;
}

@ApiTags('purchases')
@ApiCookieAuth()
@Controller('reports/purchase-spend')
export class PurchaseSpendController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}
  @Get()
  @RequirePermission('reports.view')
  @ApiOperation({ summary: 'Posted purchases by vendor, category and July–June financial year, using invoice date or receipt date' })
  @ApiQuery({ name: 'financialYear', required: false, description: 'Financial year such as 2025-26. The older `year` parameter (starting year, 2025) is still accepted' })
  @ApiQuery({ name: 'vendorId', required: false })
  @ApiOkResponse({ description: 'Page of net, sales tax and gross accepted spend in each order currency' })
  @ApiErrorResponses(400, 401, 403)
  async list(@Query() raw: Record<string, unknown>, @CurrentPrincipal() principal: Principal) {
    requireReportScope('purchase-spend', principal, 'ALL');
    const { page, filter } = parseListQuery(raw, ['financialYear', 'year', 'vendorId']);
    const text = filter.financialYear?.[0] ?? filter.year?.[0],
      vendor = filter.vendorId?.[0];
    const year = text ? parseFinancialYear(text) : null;
    if (text && !year) throw new ApiError('INVALID_FILTER', 'Use a financial year such as 2025-26', { field: 'filter[financialYear]' });
    if (vendor && !isUUID(vendor)) throw new ApiError('INVALID_FILTER', 'Invalid vendor');
    const groups = Prisma.sql`
 SELECT v.id AS "vendorId",v.name AS "vendorName",c.id AS "categoryId",c.name AS "categoryName",p.currency,
 extract(year FROM coalesce(g.invoice_date,(g.received_at AT TIME ZONE 'Asia/Karachi')::date) - interval '6 months')::int AS year,
 sum(round((l.quantity_received-l.quantity_rejected)*l.unit_cost,2)) AS net,sum(l.tax_amount) AS tax
 FROM goods_receipt_lines l JOIN goods_receipts g ON g.id=l.goods_receipt_id
 JOIN purchase_order_lines o ON o.id=l.purchase_order_line_id
 JOIN purchase_orders p ON p.id=g.purchase_order_id JOIN vendors v ON v.id=p.vendor_id
 LEFT JOIN item_models m ON m.id=o.item_model_id LEFT JOIN software_licenses s ON s.id=o.software_license_id
 JOIN categories c ON c.id=coalesce(m.category_id,s.category_id)
 WHERE g.status='POSTED' AND l.quantity_received>l.quantity_rejected
 ${vendor ? Prisma.sql`AND v.id=${vendor}::uuid` : Prisma.empty}
 GROUP BY v.id,c.id,p.currency,year`;
    const filtered = Prisma.sql`FROM (${groups}) grouped ${year ? Prisma.sql`WHERE year=${year.startYear}` : Prisma.empty}`;
    const db = this.prisma.client;
    const [items, [count]] = await Promise.all([
      db.$queryRaw<
        (Omit<SpendRow, 'financialYear'> & { year: number })[]
      >`SELECT "vendorId","vendorName","categoryId","categoryName",currency,year,net::text,tax::text,(net+tax)::text AS gross ${filtered}
 ORDER BY year DESC,"vendorName","categoryName","vendorId","categoryId",currency LIMIT ${page.take} OFFSET ${page.skip}`,
      db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n ${filtered}`,
    ]);
    await this.audit.record({ action: AuditAction.REPORT_VIEW_SENSITIVE, entityType: 'report', after: { report: 'purchase-spend', filters: filter } });
    return toPage(
      items.map(({ year: startYear, ...row }) => ({ ...row, financialYear: formatFinancialYear(startYear) })),
      count.n,
      page,
    );
  }
}
