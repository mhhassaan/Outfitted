import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { flatQuery } from '../assets/flat-query';
import { ApiError } from '../common/api-error';
import { parseFilters, parsePagination, toPage } from '../common/pagination';
import { PrismaService } from '../prisma/prisma.service';

export interface VendorMonth {
  vendorId: string;
  vendorName: string;
  month: string;
  receiptCount: number;
  invoiceSubtotal: string;
  invoiceTaxAmount: string;
  withholdingTaxAmount: string;
  netPayable: string;
}

const FILTERS = ['vendorId', 'from', 'to'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function reportDate(filters: Record<string, string[]>, key: string) {
  const values = filters[key];
  if (!values) return undefined;
  const [value] = values;
  const parsed = new Date(`${value}T00:00:00Z`);
  if (values.length !== 1 || !/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    throw new ApiError('INVALID_FILTER', `${key} must be a date (YYYY-MM-DD)`, { field: key });
  }
  return value;
}

@Injectable()
export class WithholdingReport {
  constructor(private readonly prisma: PrismaService) {}

  async get(raw: Record<string, unknown>) {
    const input = Object.fromEntries(Object.entries(raw).map(([k, v]) => [FILTERS.includes(k) ? `filter[${k}]` : k, v]));
    const query = flatQuery(input);
    if (query.customFields || query.q || query.sort) throw new ApiError('INVALID_FILTER', 'Filter the withholding report by vendor or receipt date');
    const filters = parseFilters({ filter: query.filter }, FILTERS);
    const paging = parsePagination(query);
    const from = reportDate(filters, 'from');
    const to = reportDate(filters, 'to');
    const vendorIds = filters.vendorId;
    if (vendorIds?.some((id) => !UUID.test(id))) throw new ApiError('INVALID_FILTER', 'vendorId must be a UUID', { field: 'vendorId' });
    if (from && to && from > to) throw new ApiError('INVALID_FILTER', 'from must be on or before to', { field: 'from' });
    const localDate = Prisma.sql`(r.received_at AT TIME ZONE 'Asia/Karachi')::date`;
    const rows = await this.prisma.client.$queryRaw<{ items: VendorMonth[]; total: number }[]>`
      WITH report AS (
        SELECT v.id AS "vendorId", v.name AS "vendorName", to_char(${localDate}, 'YYYY-MM') AS month,
          count(*)::int AS "receiptCount", coalesce(sum(r.invoice_subtotal), 0)::text AS "invoiceSubtotal",
          coalesce(sum(r.invoice_tax_amount), 0)::text AS "invoiceTaxAmount", sum(r.withholding_tax_amount)::text AS "withholdingTaxAmount",
          sum(r.net_payable)::text AS "netPayable"
        FROM goods_receipts r JOIN purchase_orders o ON o.id = r.purchase_order_id JOIN vendors v ON v.id = o.vendor_id
        WHERE r.status = 'POSTED' ${from ? Prisma.sql`AND ${localDate} >= ${from}::date` : Prisma.empty}
          ${to ? Prisma.sql`AND ${localDate} <= ${to}::date` : Prisma.empty}
          ${vendorIds ? Prisma.sql`AND v.id IN (${Prisma.join(vendorIds.map((id) => Prisma.sql`${id}::uuid`))})` : Prisma.empty}
        GROUP BY v.id, v.name, month
      ), page AS (
        SELECT * FROM report ORDER BY month DESC, "vendorName", "vendorId" OFFSET ${paging.skip} LIMIT ${paging.take}
      )
      SELECT coalesce(jsonb_agg(page ORDER BY month DESC, "vendorName", "vendorId"), '[]'::jsonb) AS items,
        (SELECT count(*)::int FROM report) AS total FROM page`;
    return toPage(rows[0].items, rows[0].total, paging);
  }
}
