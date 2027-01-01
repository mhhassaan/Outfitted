import { financialYearOfDate, parseFinancialYear } from '../common/financial-year';
import { Injectable } from '@nestjs/common';
import { ApprovalSubject, DisposalMethod, DisposalStatus, EmploymentType, Prisma, PurchaseRequestStatus, RequestStatus, TicketType } from '@prisma/client';
import { isUUID } from 'class-validator';
import { localYmd, workingDaysBetween } from '../approvals/working-days';
import { scopeSql, scopeWhere } from '../auth/scope';
import { ApiError } from '../common/api-error';
import { ClockService } from '../common/clock.service';
import type { Principal, Scope } from '../common/permissions';
import { LIVE_LOAN_STATUSES } from '../employees/holdings.port';
import { addDays, licenseCost, noticeStatus, rollForward, usageDate } from '../licenses/license-math';
import { reclaimSeatWhere, seatScopeWhere } from '../licenses/licenses.service';
import { ticketScopeWhere } from '../maintenance/tickets-query.service';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import type { ReportColumn, ReportData, ReportDefinition, ReportFilter, ReportProvider, ReportRow } from './report.types';

const filter = (key: string, label: string, type: ReportFilter['type'] = 'text', options?: string[]): ReportFilter => ({ key, label, type, options });
const select = (key: string, label: string, options: string[]) => filter(key, label, 'select', options);
const column = (key: string, label: string, type: ReportColumn['type'] = 'text', cost?: boolean): ReportColumn => ({ key, label, type, cost });
const period = [filter('from', 'From', 'date'), filter('to', 'To', 'date')];
const vendor = filter('vendorId', 'Vendor ID');
const category = filter('categoryId', 'Category ID');
const department = filter('departmentId', 'Department ID');
const financialYear = filter('financialYear', 'Financial year (YYYY-YY, for example 2025-26)');
const subject = select('subject', 'Subject', Object.values(ApprovalSubject));
const approver = filter('approverId', 'Approver ID');
const license = filter('licenseId', 'License ID');
const currency = column('currency', 'Currency');
const employmentTypes = Object.values(EmploymentType).filter((value) => value !== 'EMPLOYEE');
const spendKinds = ['purchases', 'licenses', 'repairs'];

export const FINANCE_REPORTS: ReportDefinition[] = [
  {
    id: 'tickets',
    code: 'R19',
    title: 'Maintenance and repair cost',
    area: 'Maintenance',
    filters: [filter('assetId', 'Asset ID'), category, vendor, ...period, select('ticketType', 'Ticket type', Object.values(TicketType))],
    columns: [
      column('tag', 'Asset tag'),
      column('ticket', 'Ticket', 'number'),
      column('opened', 'Opened', 'datetime'),
      column('closed', 'Closed', 'datetime'),
      column('cost', 'Cost', 'money', true),
      currency,
      column('downtimeHours', 'Downtime hours', 'number'),
      column('vendor', 'Vendor'),
      column('warrantyClaim', 'Warranty claim', 'boolean'),
    ],
  },
  {
    id: 'repeat-faults',
    code: 'R20',
    title: 'Repeat faults',
    area: 'Maintenance',
    filters: [...period, { ...filter('minimumCount', 'Minimum count', 'number'), defaultValue: '2' }],
    columns: [column('tag', 'Asset tag'), column('model', 'Model'), column('faultCount', 'Fault count', 'number'), column('totalCost', 'Total cost', 'money', true), currency],
  },
  {
    id: 'approvals-turnaround',
    code: 'R21',
    title: 'Approval turnaround',
    area: 'Approvals',
    filters: [subject, approver, department, ...period],
    columns: [
      column('approver', 'Approver'),
      column('steps', 'Decided steps', 'number'),
      column('medianHours', 'Median hours', 'number'),
      column('withinTwoWorkingDaysPercent', 'Within two working days (%)', 'number'),
      column('escalations', 'Escalations', 'number'),
    ],
  },
  {
    id: 'urgent-requests',
    code: 'R22',
    title: 'Urgent requests',
    area: 'Approvals',
    filters: [filter('requesterId', 'Requester ID'), approver, ...period, select('outcome', 'Outcome', Object.values(RequestStatus))],
    columns: [
      column('requester', 'Requester'),
      column('request', 'Request', 'number'),
      column('value', 'Estimated value', 'money', true),
      currency,
      column('urgentReason', 'Urgent reason'),
      column('fulfilledBeforeApproval', 'Fulfilled before approval', 'boolean'),
      column('outcome', 'Outcome'),
    ],
  },
  {
    id: 'purchase-spend',
    code: 'R23',
    title: 'Purchases',
    area: 'Finance',
    filters: [
      select('status', 'Status', Object.values(PurchaseRequestStatus)),
      vendor,
      category,
      ...period,
      financialYear,
      filter('includeCommitments', 'Include requests not yet received, rejected, cancelled or draft (default: no, spend only)', 'boolean'),
    ],
    columns: [
      column('request', 'Request', 'number'),
      column('vendor', 'Vendor'),
      column('net', 'Net', 'money'),
      column('salesTax', 'Sales tax', 'money'),
      column('gross', 'Gross', 'money'),
      currency,
      column('status', 'Status'),
      column('approvers', 'Approvers'),
      column('receivedPercent', 'Received (%)', 'number'),
      column('shortClosedQuantity', 'Short-closed quantity', 'number'),
      column('openVendorReturns', 'Open vendor returns', 'number'),
    ],
  },
  {
    id: 'disposals',
    code: 'R24',
    title: 'Disposals',
    area: 'Finance',
    filters: [select('method', 'Method', Object.values(DisposalMethod)), ...period, select('status', 'Status', Object.values(DisposalStatus))],
    columns: [
      column('tag', 'Asset tag'),
      column('method', 'Method'),
      column('bookValueAtDisposal', 'Book value at disposal', 'money', true),
      column('proceeds', 'Proceeds', 'money', true),
      column('gainLoss', 'Gain or loss', 'money', true),
      currency,
      column('wipe', 'Wipe method'),
      column('approvedBy', 'Approved by'),
    ],
  },
  {
    id: 'executive-overrides',
    code: 'R27',
    title: 'Executive overrides',
    area: 'Approvals',
    filters: [subject, filter('superAdminId', 'Super Admin ID'), ...period],
    columns: [
      column('date', 'Date', 'datetime'),
      column('subject', 'Subject'),
      column('number', 'Number'),
      column('superAdmin', 'Super Admin'),
      column('skippedApprovers', 'Skipped approvers'),
      column('reason', 'Reason'),
      column('outcome', 'Outcome'),
    ],
  },
  {
    id: 'department-spend',
    code: 'R31',
    title: 'Department spend',
    area: 'Finance',
    filters: [department, financialYear, select('kind', 'Kind', spendKinds)],
    columns: [
      column('department', 'Department'),
      column('purchases', 'Purchases', 'money'),
      column('licenseCost', 'License cost', 'money'),
      column('repairCost', 'Repair cost', 'money'),
      column('total', 'Total', 'money'),
      currency,
    ],
  },
  {
    id: 'seat-reclaim-candidates',
    code: 'R34',
    title: 'Seat reclaim candidates',
    area: 'Licenses',
    filters: [license, filter('days', 'Days unused', 'number'), select('noticeStatus', 'Notice status', ['NONE', 'NOTICE_OPEN', 'REPLIED', 'TASK_OPEN'])],
    columns: [
      column('license', 'License'),
      column('user', 'Holder'),
      column('lastUsed', 'Last used', 'datetime'),
      column('seatCost', 'Seat cost', 'money', true),
      currency,
      column('noticeStatus', 'Notice status'),
    ],
  },
  {
    id: 'contracts-ending',
    code: 'R35',
    title: 'Contracts ending',
    area: 'People',
    filters: [filter('days', 'Days ahead', 'number'), select('employmentType', 'Employment type', employmentTypes)],
    columns: [
      column('person', 'Person'),
      column('employmentType', 'Employment type'),
      column('contractEnd', 'Contract end', 'date'),
      column('itemsHeld', 'Items held', 'number'),
      column('eventStatus', 'Leaver event status'),
    ],
  },
  {
    id: 'purchase-exceptions',
    code: 'R36',
    title: 'Purchase exceptions',
    area: 'Finance',
    filters: [...period, vendor],
    columns: [
      column('vendor', 'Vendor'),
      column('shortClosedPos', 'Short-closed POs', 'number'),
      column('reversedReceipts', 'Reversed receipts', 'number'),
      column('rejectedGoods', 'Rejected quantity', 'number'),
      column('openVendorReturns', 'Open vendor returns', 'number'),
      column('withholdingTaxTotal', 'Withholding tax total', 'money'),
      currency,
      column('quoteExceptionReasons', 'Quote exception reasons'),
    ],
  },
];

type Filters = Readonly<Record<string, string>>;
type Query = { f: Filters; principal: Principal; scope: Scope; limit: number; offset: number };
type Period = { gte?: Date; lt?: Date };
const DAY = 86_400_000;
const PKT = 'Asia/Karachi';
const OPEN_RETURN = ['OPEN', 'SENT'] as const;
const iso = (value: Date | null) => value?.toISOString() ?? null;
const round = (value: number) => Math.round(value * 100) / 100;

function invalid(key: string, expected: string): never {
  throw new ApiError('INVALID_FILTER', `filter[${key}] ${expected}`, { field: `filter[${key}]` });
}

function id(f: Filters, key: string): string | undefined {
  const value = f[key];
  if (value && !isUUID(value)) invalid(key, 'must be a UUID');
  return value;
}

function integer(f: Filters, key: string, fallback: number, max = 3650): number {
  if (!f[key]) return fallback;
  const value = Number(f[key]);
  if (!Number.isInteger(value) || value < 1 || value > max) invalid(key, `must be between 1 and ${max}`);
  return value;
}

function option<T extends string>(f: Filters, key: string, values: readonly T[]): T | undefined {
  const value = f[key];
  if (!value) return undefined;
  if (!values.includes(value as T)) invalid(key, 'has an unsupported value');
  return value as T;
}

function dates(f: Filters, dateOnly = false): Period {
  const boundary = (key: 'from' | 'to') => {
    if (!f[key]) return undefined;
    const value = new Date(`${f[key]}T00:00:00Z`);
    if (Number.isNaN(value.getTime()) || value.toISOString().slice(0, 10) !== f[key]) invalid(key, 'must be a valid YYYY-MM-DD date');
    return new Date(value.getTime() + (key === 'to' ? DAY : 0) - (dateOnly ? 0 : 5 * 3_600_000));
  };
  const gte = boundary('from');
  const lt = boundary('to');
  if (gte && lt && gte >= lt) invalid('to', 'must be on or after the start date');
  return { gte, lt };
}

/** R23 lists real spend unless the caller names a status or asks for commitments (draft, rejected, cancelled, not yet received). */
export const isSpendOnly = (status: string | undefined, includeCommitments: string | undefined) => !status && includeCommitments !== 'true';

function fiscalYear(f: Filters): Period {
  if (!f.financialYear) return {};
  const year = parseFinancialYear(f.financialYear);
  if (!year) invalid('financialYear', 'must use YYYY-YY, for example 2025-26');
  return { gte: year.start, lt: year.next };
}

function sqlPeriod(column: Prisma.Sql, { gte, lt }: Period): Prisma.Sql {
  return Prisma.sql`${gte ? Prisma.sql` AND ${column} >= ${gte}` : Prisma.empty}${lt ? Prisma.sql` AND ${column} < ${lt}` : Prisma.empty}`;
}

/** These joins mirror the approval-subject owners and supply the stable report number and current outcome. */
const approvalSubjects = Prisma.sql`
  LEFT JOIN requests req ON a.subject_type = 'REQUEST' AND req.id = a.subject_id
  LEFT JOIN users requester ON requester.id = req.requester_id
  LEFT JOIN purchase_requests purchase ON a.subject_type = 'PURCHASE' AND purchase.id = a.subject_id
  LEFT JOIN disposals disposal ON a.subject_type IN ('DISPOSAL', 'WRITE_OFF') AND disposal.id = a.subject_id
  LEFT JOIN assets disposed_asset ON disposed_asset.id = disposal.asset_id
  LEFT JOIN users loss_holder ON loss_holder.id = disposal.loss_holder_id
  LEFT JOIN users proposer ON proposer.id = disposal.proposed_by_id
  LEFT JOIN stock_adjustments adjustment ON a.subject_type = 'STOCK_ADJUSTMENT' AND adjustment.id = a.subject_id
  LEFT JOIN users adjuster ON adjuster.id = adjustment.requested_by_id
  LEFT JOIN license_renewals renewal ON a.subject_type = 'LICENSE_RENEWAL' AND renewal.id = a.subject_id
  LEFT JOIN software_licenses lic ON lic.id = renewal.license_id
  LEFT JOIN users renewal_requester ON renewal_requester.id = renewal.requested_by_id
  LEFT JOIN purchase_orders short_close ON a.subject_type = 'PO_SHORT_CLOSE' AND short_close.id = a.subject_id
  LEFT JOIN purchase_requests short_close_request ON short_close_request.id = short_close.purchase_request_id`;

@Injectable()
export class FinanceReports implements ReportProvider {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: ClockService,
    private readonly settings: SettingsService,
  ) {}

  private get db() {
    return this.prisma.client;
  }

  async load(id: string, f: Filters, principal: Principal, scope: Scope, limit: number, offset: number): Promise<ReportData> {
    const q = { f, principal, scope, limit, offset };
    switch (id) {
      case 'tickets':
        return this.tickets(q);
      case 'repeat-faults':
        return this.repeatFaults(q);
      case 'approvals-turnaround':
        return this.turnaround(q);
      case 'urgent-requests':
        return this.urgentRequests(q);
      case 'purchase-spend':
        return this.purchases(q);
      case 'disposals':
        return this.disposals(q);
      case 'executive-overrides':
        return this.overrides(q);
      case 'department-spend':
        return this.departmentSpend(q);
      case 'seat-reclaim-candidates':
        return this.reclaim(q);
      case 'contracts-ending':
        return this.contracts(q);
      case 'purchase-exceptions':
        return this.purchaseExceptions(q);
      default:
        throw ApiError.notFound('Report');
    }
  }

  private async tickets({ f, principal, scope, limit, offset }: Query): Promise<ReportData> {
    const assetId = id(f, 'assetId');
    const categoryId = id(f, 'categoryId');
    const where: Prisma.MaintenanceTicketWhereInput = {
      AND: [ticketScopeWhere(scope, principal.userId)],
      assetId,
      asset: categoryId ? { itemModel: { categoryId } } : undefined,
      vendorId: id(f, 'vendorId'),
      openedAt: dates(f),
      type: option(f, 'ticketType', Object.values(TicketType)),
    };
    const [total, rows] = await Promise.all([
      this.db.maintenanceTicket.count({ where }),
      this.db.maintenanceTicket.findMany({
        where,
        include: { asset: { select: { tag: true } }, vendor: { select: { name: true } } },
        orderBy: [{ openedAt: 'desc' }, { id: 'asc' }],
        take: limit,
        skip: offset,
      }),
    ]);
    return {
      total,
      rows: rows.map((r) => ({
        tag: r.asset.tag,
        ticket: r.number,
        opened: iso(r.openedAt),
        closed: iso(r.closedAt),
        cost: r.partsCost.plus(r.labourCost).toFixed(2),
        currency: r.currency,
        downtimeHours: r.downtimeHours?.toNumber() ?? null,
        vendor: r.vendor?.name ?? null,
        warrantyClaim: r.warrantyClaim,
      })),
    };
  }

  private async repeatFaults({ f, principal, scope, limit, offset }: Query): Promise<ReportData> {
    const minimum = integer(f, 'minimumCount', 2, 50000);
    const where: Prisma.MaintenanceTicketWhereInput = {
      AND: [ticketScopeWhere(scope, principal.userId)],
      openedAt: dates(f),
      type: 'CORRECTIVE',
      status: { not: 'CANCELLED' },
    };
    const groups = await this.db.maintenanceTicket.groupBy({ by: ['assetId', 'currency'], where, _count: { _all: true }, _sum: { partsCost: true, labourCost: true } });
    const counts = new Map<string, number>();
    for (const group of groups) counts.set(group.assetId, (counts.get(group.assetId) ?? 0) + group._count._all);
    const eligible = groups.filter((group) => (counts.get(group.assetId) ?? 0) >= minimum);
    eligible.sort((a, b) => (counts.get(b.assetId) ?? 0) - (counts.get(a.assetId) ?? 0) || a.assetId.localeCompare(b.assetId) || a.currency.localeCompare(b.currency));
    const page = eligible.slice(offset, offset + limit);
    const ids = [...new Set(page.map((group) => group.assetId))];
    const assets = [];
    for (let start = 0; start < ids.length; start += 5000) {
      assets.push(...(await this.db.asset.findMany({ where: { id: { in: ids.slice(start, start + 5000) } }, select: { id: true, tag: true, itemModel: { select: { name: true } } } })));
    }
    const byId = new Map(assets.map((asset) => [asset.id, asset]));
    return {
      total: eligible.length,
      rows: page.map((r) => ({
        tag: byId.get(r.assetId)?.tag ?? null,
        model: byId.get(r.assetId)?.itemModel.name ?? null,
        faultCount: counts.get(r.assetId) ?? 0,
        totalCost: new Prisma.Decimal(r._sum.partsCost ?? 0).plus(r._sum.labourCost ?? 0).toFixed(2),
        currency: r.currency,
      })),
    };
  }

  private async turnaround({ f, principal, scope, limit, offset }: Query): Promise<ReportData> {
    const departmentId = id(f, 'departmentId');
    const approverId = id(f, 'approverId');
    const subjectType = option(f, 'subject', Object.values(ApprovalSubject));
    const [weekend, holidays, timeZone, steps] = await Promise.all([
      this.settings.get<string[]>('calendar.weekend'),
      this.settings.get<string[]>('calendar.holidays'),
      this.settings.get<string>('company.timeZone'),
      this.db.$queryRaw<{ approverId: string; approver: string; activatedAt: Date | null; decidedAt: Date | null; escalated: boolean }[]>`
        SELECT actor.id::text AS "approverId", actor.name AS approver, a.activated_at AS "activatedAt",
          CASE WHEN a.status IN ('APPROVED', 'REJECTED') THEN a.decided_at END AS "decidedAt", a.escalated_at IS NOT NULL AS escalated
        FROM approvals a JOIN users actor ON actor.id = a.approver_id
        ${departmentId ? approvalSubjects : Prisma.empty}
        WHERE ${scopeSql(scope, principal.userId, Prisma.sql`actor.id`)} AND (
          (a.status IN ('APPROVED', 'REJECTED') AND a.decided_at IS NOT NULL AND a.activated_at IS NOT NULL) OR a.escalated_at IS NOT NULL
        ) AND a.is_override = false
        ${sqlPeriod(Prisma.sql`CASE WHEN a.status IN ('APPROVED', 'REJECTED') THEN a.decided_at ELSE a.escalated_at END`, dates(f))}
        ${subjectType ? Prisma.sql`AND a.subject_type = ${subjectType}::approval_subject` : Prisma.empty}
        ${approverId ? Prisma.sql`AND actor.id = ${approverId}::uuid` : Prisma.empty}
        ${
          departmentId
            ? Prisma.sql`AND COALESCE(requester.department_id, purchase.department_id, loss_holder.department_id, proposer.department_id, adjuster.department_id,
          lic.cost_department_id, renewal_requester.department_id, short_close_request.department_id) = ${departmentId}::uuid`
            : Prisma.empty
        }
        ORDER BY actor.name, actor.id`,
    ]);
    const grouped = new Map<string, { approver: string; hours: number[]; within: number; escalations: number }>();
    for (const step of steps) {
      let aggregate = grouped.get(step.approverId);
      if (!aggregate) {
        aggregate = { approver: step.approver, hours: [], within: 0, escalations: 0 };
        grouped.set(step.approverId, aggregate);
      }
      if (step.escalated) aggregate.escalations++;
      if (step.decidedAt && step.activatedAt) {
        aggregate.hours.push((step.decidedAt.getTime() - step.activatedAt.getTime()) / 3_600_000);
        if (workingDaysBetween(step.activatedAt, step.decidedAt, { weekend, holidays }, timeZone) <= 2) aggregate.within++;
      }
    }
    const rows = [...grouped.values()].slice(offset, offset + limit).map((a) => {
      const hours = a.hours.sort((x, y) => x - y);
      const steps = hours.length;
      const mid = Math.floor(steps / 2);
      const median = steps ? (hours[Math.floor((steps - 1) / 2)] + hours[mid]) / 2 : null;
      return {
        approver: a.approver,
        steps,
        medianHours: median === null ? null : round(median),
        withinTwoWorkingDaysPercent: steps ? round((100 * a.within) / steps) : null,
        escalations: a.escalations,
      };
    });
    return { total: grouped.size, rows };
  }

  private async urgentRequests({ f, principal, scope, limit, offset }: Query): Promise<ReportData> {
    const approverId = id(f, 'approverId');
    const requesterId = id(f, 'requesterId');
    const outcome = option(f, 'outcome', Object.values(RequestStatus));
    const base = Prisma.sql`FROM requests r JOIN users requester ON requester.id = r.requester_id
      WHERE r.urgent = true AND ${scopeSql(scope, principal.userId, Prisma.sql`r.requester_id`)}
      ${sqlPeriod(Prisma.sql`coalesce(r.submitted_at, r.created_at)`, dates(f))}
      ${requesterId ? Prisma.sql`AND r.requester_id = ${requesterId}::uuid` : Prisma.empty}
      ${outcome ? Prisma.sql`AND r.status = ${outcome}::request_status` : Prisma.empty}
      ${
        approverId
          ? Prisma.sql`AND EXISTS (SELECT 1 FROM approvals a WHERE a.subject_type = 'REQUEST'
        AND a.subject_id = r.id AND (a.approver_id = ${approverId}::uuid OR a.decided_by_id = ${approverId}::uuid))`
          : Prisma.empty
      }`;
    const [rows, [count]] = await Promise.all([
      this.db.$queryRaw<ReportRow[]>`
        SELECT requester.name AS requester, r.number AS request, r.estimated_value::text AS value, r.currency,
          r.urgent_reason AS "urgentReason", r.fulfilled_before_approval AS "fulfilledBeforeApproval", r.status::text AS outcome
        ${base} ORDER BY coalesce(r.submitted_at, r.created_at) DESC, r.id LIMIT ${limit} OFFSET ${offset}`,
      this.db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n ${base}`,
    ]);
    return { total: count.n, rows };
  }

  private async disposals({ f, principal, scope, limit, offset }: Query): Promise<ReportData> {
    const where: Prisma.DisposalWhereInput = {
      AND: [scopeWhere(scope, principal.userId, { ownerIdField: 'proposedById', ownerRelation: 'proposedBy' })],
      completedAt: dates(f),
      method: option(f, 'method', Object.values(DisposalMethod)),
      status: option(f, 'status', Object.values(DisposalStatus)),
    };
    const [total, rows] = await Promise.all([
      this.db.disposal.count({ where }),
      this.db.disposal.findMany({
        where,
        include: { asset: { select: { tag: true } }, approvedBy: { select: { name: true } } },
        orderBy: [{ completedAt: { sort: 'desc', nulls: 'last' } }, { id: 'asc' }],
        take: limit,
        skip: offset,
      }),
    ]);
    return {
      total,
      rows: rows.map((r) => ({
        tag: r.asset.tag,
        method: r.method,
        bookValueAtDisposal: r.bookValueAtDisposal?.toFixed(2) ?? null,
        proceeds: r.proceeds.toFixed(2),
        // Proceeds minus book value at disposal; a negative figure is a loss. Empty when no book value was recorded.
        gainLoss: r.bookValueAtDisposal ? r.proceeds.minus(r.bookValueAtDisposal).toFixed(2) : null,
        currency: r.currency,
        wipe: r.dataWipeMethod,
        approvedBy: r.approvedBy?.name ?? null,
      })),
    };
  }

  private async overrides({ f, principal, scope, limit, offset }: Query): Promise<ReportData> {
    const superAdminId = id(f, 'superAdminId');
    const subjectType = option(f, 'subject', Object.values(ApprovalSubject));
    const base = Prisma.sql`FROM approvals a JOIN users actor ON actor.id = a.overridden_by_id
      WHERE a.is_override = true AND ${scopeSql(scope, principal.userId, Prisma.sql`actor.id`)}
      ${sqlPeriod(Prisma.sql`a.decided_at`, dates(f))}
      ${subjectType ? Prisma.sql`AND a.subject_type = ${subjectType}::approval_subject` : Prisma.empty}
      ${superAdminId ? Prisma.sql`AND actor.id = ${superAdminId}::uuid` : Prisma.empty}`;
    const [rows, [count]] = await Promise.all([
      this.db.$queryRaw<{ decidedAt: Date | null; subject: string; number: string; superAdmin: string; skippedApprovers: string | null; reason: string | null; outcome: string }[]>`
        SELECT a.decided_at AS "decidedAt", a.subject_type::text AS subject,
          COALESCE(req.number::text, purchase.number::text, disposed_asset.tag, adjustment.number::text,
            lic.name, short_close.number::text, a.subject_id::text) AS number,
          actor.name AS "superAdmin", skipped.names AS "skippedApprovers", a.override_reason AS reason,
          COALESCE(req.status::text, purchase.status::text, disposal.status::text, adjustment.status::text, renewal.status::text, short_close.status::text, a.status::text) AS outcome
        FROM (SELECT a.* ${base} ORDER BY a.decided_at DESC NULLS LAST, a.id LIMIT ${limit} OFFSET ${offset}) a
        JOIN users actor ON actor.id = a.overridden_by_id
        ${approvalSubjects}
        LEFT JOIN LATERAL (
          SELECT string_agg(u.name, ', ' ORDER BY s.step_order, s.attempt) AS names FROM approvals s
          JOIN users u ON u.id = s.approver_id WHERE s.override_approval_id = a.id
        ) skipped ON TRUE
        ORDER BY a.decided_at DESC NULLS LAST, a.id`,
      this.db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n ${base}`,
    ]);
    return { total: count.n, rows: rows.map(({ decidedAt, ...r }) => ({ ...r, date: iso(decidedAt) })) };
  }

  private async purchases({ f, principal, scope, limit, offset }: Query): Promise<ReportData> {
    const vendorId = id(f, 'vendorId');
    const categoryId = id(f, 'categoryId');
    const status = option(f, 'status', Object.values(PurchaseRequestStatus));
    // Spend only, by default: a request counts once goods are posted against its order. Asking for a status, or for commitments, lifts this.
    const spendOnly = isSpendOnly(status, f.includeCommitments);
    const year = fiscalYear(f);
    const period = dates(f, true);
    const purchaseDate = Prisma.sql`coalesce(g.invoice_date, (g.received_at AT TIME ZONE 'Asia/Karachi')::date)`;
    const base = Prisma.sql`FROM purchase_requests p
      LEFT JOIN LATERAL (
        SELECT o.* FROM purchase_orders o WHERE o.purchase_request_id = p.id AND o.status <> 'CANCELLED'
        ORDER BY o.created_at DESC, o.id LIMIT 1
      ) o ON TRUE
      LEFT JOIN vendors v ON v.id = coalesce(o.vendor_id, p.vendor_id)
      WHERE ${scopeSql(scope, principal.userId, Prisma.sql`p.requester_id`)}
      ${status ? Prisma.sql`AND p.status = ${status}::purchase_request_status` : Prisma.empty}
      ${
        spendOnly
          ? Prisma.sql`AND p.status NOT IN ('DRAFT', 'REJECTED', 'CANCELLED')
        AND EXISTS (SELECT 1 FROM goods_receipts g WHERE g.purchase_order_id = o.id AND g.status = 'POSTED')`
          : Prisma.empty
      }
      ${vendorId ? Prisma.sql`AND v.id = ${vendorId}::uuid` : Prisma.empty}
      ${
        categoryId
          ? Prisma.sql`AND EXISTS (
        SELECT 1 FROM purchase_request_lines l
        LEFT JOIN item_models m ON m.id = l.item_model_id
        LEFT JOIN software_licenses s ON s.id = l.software_license_id
        WHERE l.purchase_request_id = p.id AND coalesce(m.category_id, s.category_id) = ${categoryId}::uuid
      )`
          : Prisma.empty
      }
      ${
        year.gte || period.gte || period.lt
          ? Prisma.sql`AND EXISTS (
        SELECT 1 FROM goods_receipts g WHERE g.purchase_order_id = o.id AND g.status = 'POSTED'
        ${sqlPeriod(purchaseDate, year)} ${sqlPeriod(purchaseDate, period)}
      )`
          : Prisma.empty
      }`;
    const [rows, [count]] = await Promise.all([
      this.db.$queryRaw<ReportRow[]>`
        WITH page AS (
          SELECT p.id, p.number, p.status, p.created_at, v.name AS vendor, o.id AS order_id,
            coalesce(o.subtotal, p.subtotal_estimate) AS net, coalesce(o.tax_amount, p.tax_estimate) AS tax,
            coalesce(o.total, p.total_estimate) AS gross, coalesce(o.currency, p.currency) AS currency
          ${base} ORDER BY p.created_at DESC, p.id LIMIT ${limit} OFFSET ${offset}
        )
        SELECT p.number AS request, p.vendor, p.net::text, p.tax::text AS "salesTax", p.gross::text,
          p.currency, p.status::text, approvers.names AS approvers,
          coalesce(round(100 * items.received / nullif(items.ordered, 0), 2), 0)::float8 AS "receivedPercent",
          coalesce(items.short_closed, 0)::float8 AS "shortClosedQuantity", vendor_returns.count AS "openVendorReturns"
        FROM page p
        LEFT JOIN LATERAL (
          SELECT sum(l.quantity_received) AS received, sum(l.quantity_ordered) AS ordered, sum(l.quantity_short_closed) AS short_closed
          FROM purchase_order_lines l WHERE l.purchase_order_id = p.order_id
        ) items ON TRUE
        LEFT JOIN LATERAL (
          SELECT count(*)::int FROM vendor_returns r JOIN goods_receipt_lines l ON l.id = r.goods_receipt_line_id
          JOIN goods_receipts g ON g.id = l.goods_receipt_id WHERE g.purchase_order_id = p.order_id AND r.status IN ('OPEN', 'SENT')
        ) vendor_returns ON TRUE
        LEFT JOIN LATERAL (
          SELECT string_agg(DISTINCT u.name, ', ' ORDER BY u.name) AS names FROM approvals a
          JOIN users u ON u.id = coalesce(a.decided_by_id, a.approver_id) WHERE a.subject_type = 'PURCHASE' AND a.subject_id = p.id
        ) approvers ON TRUE
        ORDER BY p.created_at DESC, p.id`,
      this.db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n ${base}`,
    ]);
    return { total: count.n, rows };
  }

  private async departmentSpend({ f, principal, scope, limit, offset }: Query): Promise<ReportData> {
    const departmentId = id(f, 'departmentId');
    const kind = option(f, 'kind', spendKinds);
    const today = localYmd(this.clock.now(), PKT);
    const start = (fiscalYear(f).gte ?? financialYearOfDate(new Date(`${today}T00:00:00Z`)).start) as Date;
    const end = new Date(Date.UTC(start.getUTCFullYear() + 1, 6, 1));
    const year = { gte: start, lt: end };
    const purchaseDate = Prisma.sql`coalesce(g.invoice_date, (g.received_at AT TIME ZONE 'Asia/Karachi')::date)`;
    const billUntil = new Date(`${today}T00:00:00Z`);
    const [purchases, licenses, repairs] = await Promise.all([
      !kind || kind === 'purchases'
        ? this.db.$queryRaw<{ department: string; currency: string; value: Prisma.Decimal }[]>`
        SELECT d.name AS department, o.currency, sum(round((l.quantity_received - l.quantity_rejected) * l.unit_cost, 2)) AS value
        FROM goods_receipt_lines l JOIN goods_receipts g ON g.id = l.goods_receipt_id
        JOIN purchase_order_lines ol ON ol.id = l.purchase_order_line_id JOIN purchase_orders o ON o.id = g.purchase_order_id
        JOIN purchase_requests p ON p.id = o.purchase_request_id JOIN departments d ON d.id = p.department_id
        WHERE g.status = 'POSTED' AND l.quantity_received > l.quantity_rejected AND ol.software_license_id IS NULL
          AND ${scopeSql(scope, principal.userId, Prisma.sql`p.requester_id`)} ${sqlPeriod(purchaseDate, year)}
          ${departmentId ? Prisma.sql`AND d.id = ${departmentId}::uuid` : Prisma.empty}
        GROUP BY d.id, o.currency`
        : [],
      !kind || kind === 'licenses'
        ? this.db.softwareLicense.findMany({
            where: {
              AND: [scopeWhere(scope, principal.userId, { ownerIdField: 'ownerId', ownerRelation: 'owner' })],
              startDate: { lt: end, lte: billUntil },
              OR: departmentId ? [{ costDepartmentId: departmentId }, { costDepartmentId: null, owner: { departmentId } }] : undefined,
            },
            include: {
              costDepartment: { select: { name: true } },
              owner: { select: { department: { select: { name: true } } } },
              licenseRenewalsByLicense: { where: { status: 'APPLIED' }, orderBy: [{ appliedAt: 'asc' }, { id: 'asc' }] },
            },
          })
        : [],
      !kind || kind === 'repairs'
        ? this.db.$queryRaw<{ department: string; currency: string; value: Prisma.Decimal }[]>`
        SELECT coalesce(d.name, 'Unassigned') AS department, t.currency, sum(t.parts_cost + t.labour_cost) AS value
        FROM maintenance_tickets t JOIN users reporter ON reporter.id = t.reported_by_id LEFT JOIN departments d ON d.id = reporter.department_id
        WHERE t.status IN ('RESOLVED', 'CLOSED') AND ${scopeSql(scope, principal.userId, Prisma.sql`reporter.id`)}
          ${sqlPeriod(Prisma.sql`(coalesce(t.resolved_at, t.closed_at) AT TIME ZONE 'Asia/Karachi')::date`, year)}
          ${departmentId ? Prisma.sql`AND d.id = ${departmentId}::uuid` : Prisma.empty}
        GROUP BY d.id, t.currency`
        : [],
    ]);
    const results = new Map<string, { department: string; currency: string; purchases: Prisma.Decimal; licenseCost: Prisma.Decimal; repairCost: Prisma.Decimal }>();
    const add = (department: string, currency: string, key: 'purchases' | 'licenseCost' | 'repairCost', value: Prisma.Decimal) => {
      const group = `${department}\0${currency}`;
      const empty = new Prisma.Decimal(0);
      const row = results.get(group) ?? { department, currency, purchases: empty, licenseCost: empty, repairCost: empty };
      row[key] = row[key].plus(value);
      results.set(group, row);
    };
    for (const r of purchases) add(r.department, r.currency, 'purchases', r.value);
    for (const r of repairs) add(r.department, r.currency, 'repairCost', r.value);
    const startDay = start.toISOString().slice(0, 10);
    const lastDay = addDays(end.toISOString().slice(0, 10), -1);
    for (const r of licenses) {
      const department = r.costDepartment?.name ?? r.owner?.department?.name ?? 'Unassigned';
      const endDates = [lastDay, today];
      if (r.archivedAt) endDates.push(localYmd(r.archivedAt, PKT));
      if (r.renewalDate && r.billingCycle !== 'ONE_TIME') endDates.push(addDays(r.renewalDate.toISOString().slice(0, 10), -1));
      const until = endDates.sort()[0];
      const renewalBills = new Map(r.licenseRenewalsByLicense.flatMap((renewal) => (renewal.previousRenewalDate ? [[renewal.previousRenewalDate.toISOString().slice(0, 10), renewal] as const] : [])));
      // Billing starts on the license start date. Applied renewals replace the price from their billing date onward.
      let cost: Pick<typeof r, 'costPerSeat' | 'seatsBought' | 'currency' | 'exchangeRateToPkr'> = r;
      for (let day = r.startDate.toISOString().slice(0, 10); day <= until; day = rollForward(day, r.billingCycle)) {
        cost = renewalBills.get(day) ?? cost;
        if (day >= startDay) {
          const rate = cost.currency === 'PKR' ? new Prisma.Decimal(1) : cost.exchangeRateToPkr;
          const pkr = cost.costPerSeat
            .mul(rate)
            .mul(r.licenseType === 'USAGE_BASED' ? 1 : cost.seatsBought)
            .toDecimalPlaces(2);
          add(department, 'PKR', 'licenseCost', pkr);
        }
        if (r.billingCycle === 'ONE_TIME') break;
      }
    }
    const rows = [...results.values()].sort((a, b) => a.department.localeCompare(b.department) || a.currency.localeCompare(b.currency));
    return {
      total: rows.length,
      rows: rows.slice(offset, offset + limit).map((r) => ({
        department: r.department,
        currency: r.currency,
        purchases: r.purchases.toFixed(2),
        licenseCost: r.licenseCost.toFixed(2),
        repairCost: r.repairCost.toFixed(2),
        total: r.purchases.plus(r.licenseCost).plus(r.repairCost).toFixed(2),
      })),
    };
  }

  private async reclaim({ f, principal, scope, limit, offset }: Query): Promise<ReportData> {
    const now = this.clock.now();
    const days = f.days ? integer(f, 'days', 60) : await this.settings.get<number>('license.reclaimDays');
    const cutoff = new Date(now.getTime() - days * DAY);
    const wanted = option(f, 'noticeStatus', ['NONE', 'NOTICE_OPEN', 'REPLIED', 'TASK_OPEN'] as const);
    const where: Prisma.LicenseSeatWhereInput = { AND: [seatScopeWhere(scope, principal.userId), reclaimSeatWhere(cutoff)], licenseId: id(f, 'licenseId') };
    const rows = await this.db.licenseSeat.findMany({ where, include: { license: true, user: { select: { name: true } }, department: { select: { name: true } } } });
    const scoped = wanted ? rows.filter((r) => noticeStatus(r) === wanted) : rows;
    scoped.sort((a, b) => usageDate(a).getTime() - usageDate(b).getTime() || a.id.localeCompare(b.id));
    return {
      total: scoped.length,
      rows: scoped.slice(offset, offset + limit).map((r) => {
        const c = r.license;
        const rate = c.currency === 'PKR' ? new Prisma.Decimal(1) : c.exchangeRateToPkr;
        const monthly = licenseCost({ ...c, costPerSeat: c.costPerSeat.toString(), exchangeRateToPkr: c.exchangeRateToPkr.toString() }).monthlySeatCost;
        const unitCost = c.billingCycle === 'ONE_TIME' ? c.costPerSeat : new Prisma.Decimal(monthly);
        return {
          license: c.name,
          user: r.user?.name ?? r.department?.name ?? null,
          lastUsed: iso(r.lastUsedAt),
          seatCost: unitCost.mul(rate).toFixed(2),
          currency: 'PKR',
          noticeStatus: noticeStatus(r),
        };
      }),
    };
  }

  private async contracts({ f, principal, scope, limit, offset }: Query): Promise<ReportData> {
    const days = f.days ? integer(f, 'days', 30) : await this.settings.get<number>('contract.alertDays');
    const today = localYmd(this.clock.now(), await this.settings.get<string>('company.timeZone'));
    const where: Prisma.UserWhereInput = {
      AND: [scopeWhere(scope, principal.userId, { ownerIdField: 'id' })],
      employmentType: option(f, 'employmentType', employmentTypes) ?? { in: employmentTypes },
      status: { not: 'INACTIVE' },
      contractEndsAt: { lte: new Date(`${addDays(today, days)}T00:00:00Z`) },
    };
    const [total, rows] = await Promise.all([
      this.db.user.count({ where }),
      this.db.user.findMany({
        where,
        select: {
          name: true,
          employmentType: true,
          contractEndsAt: true,
          _count: {
            select: { assignmentsByUser: { where: { returnedAt: null } }, licenseSeatsByUser: { where: { revokedAt: null } }, loansByBorrower: { where: { status: { in: [...LIVE_LOAN_STATUSES] } } } },
          },
          employeeEventsByUser: { where: { type: 'LEAVER', status: { in: ['PLANNED', 'IN_PROGRESS'] } }, select: { status: true }, orderBy: [{ effectiveDate: 'desc' }, { id: 'asc' }], take: 1 },
        },
        orderBy: [{ contractEndsAt: 'asc' }, { name: 'asc' }, { id: 'asc' }],
        take: limit,
        skip: offset,
      }),
    ]);
    return {
      total,
      rows: rows.map((r) => ({
        person: r.name,
        employmentType: r.employmentType,
        contractEnd: iso(r.contractEndsAt)?.slice(0, 10) ?? null,
        itemsHeld: r._count.assignmentsByUser + r._count.licenseSeatsByUser + r._count.loansByBorrower,
        eventStatus: r.employeeEventsByUser[0]?.status ?? null,
      })),
    };
  }

  private async purchaseExceptions({ f, principal, scope, limit, offset }: Query): Promise<ReportData> {
    const vendorId = id(f, 'vendorId');
    const period = dates(f);
    const vendorClause = (column: Prisma.Sql) => (vendorId ? Prisma.sql`AND ${column} = ${vendorId}::uuid` : Prisma.empty);
    const requestScope = scopeSql(scope, principal.userId, Prisma.sql`p.requester_id`);
    const base = Prisma.sql`WITH events AS (
      SELECT o.vendor_id, o.currency, 1 AS short_closed, 0 AS reversed, 0::numeric AS rejected, 0 AS returns, 0::numeric AS withholding, NULL::text AS reason
      FROM purchase_orders o JOIN purchase_requests p ON p.id = o.purchase_request_id
      WHERE o.status = 'SHORT_CLOSED' AND ${requestScope} ${vendorClause(Prisma.sql`o.vendor_id`)} ${sqlPeriod(Prisma.sql`o.closed_short_at`, period)}
      UNION ALL
      SELECT o.vendor_id, o.currency, 0, (g.status = 'REVERSED')::int, 0, 0,
        CASE WHEN g.status = 'POSTED' THEN g.withholding_tax_amount ELSE 0 END, NULL
      FROM goods_receipts g JOIN purchase_orders o ON o.id = g.purchase_order_id JOIN purchase_requests p ON p.id = o.purchase_request_id
      WHERE (g.status = 'REVERSED' OR g.withholding_tax_amount <> 0) AND ${requestScope} ${vendorClause(Prisma.sql`o.vendor_id`)}
        ${sqlPeriod(Prisma.sql`coalesce(g.reversed_at, g.received_at)`, period)}
      UNION ALL
      SELECT o.vendor_id, o.currency, 0, 0, l.quantity_rejected, 0, 0, NULL
      FROM goods_receipt_lines l JOIN goods_receipts g ON g.id = l.goods_receipt_id
      JOIN purchase_orders o ON o.id = g.purchase_order_id JOIN purchase_requests p ON p.id = o.purchase_request_id
      WHERE l.quantity_rejected > 0 AND g.status = 'POSTED' AND ${requestScope} ${vendorClause(Prisma.sql`o.vendor_id`)}
        ${sqlPeriod(Prisma.sql`g.received_at`, period)}
      UNION ALL
      SELECT r.vendor_id, coalesce(o.currency, 'PKR'), 0, 0, 0, 1, 0, NULL
      FROM vendor_returns r LEFT JOIN goods_receipt_lines l ON l.id = r.goods_receipt_line_id
      LEFT JOIN goods_receipts g ON g.id = l.goods_receipt_id LEFT JOIN purchase_orders o ON o.id = g.purchase_order_id
      LEFT JOIN purchase_requests p ON p.id = o.purchase_request_id
      WHERE r.status IN (${Prisma.join(OPEN_RETURN.map((status) => Prisma.sql`${status}::vendor_return_status`))})
        AND ${scopeSql(scope, principal.userId, Prisma.sql`coalesce(p.requester_id, r.created_by_id)`)}
        ${vendorClause(Prisma.sql`r.vendor_id`)} ${sqlPeriod(Prisma.sql`r.created_at`, period)}
      UNION ALL
      SELECT p.vendor_id, p.currency, 0, 0, 0, 0, 0, p.number::text || ': ' || p.quote_exception_reason
      FROM purchase_requests p WHERE p.quote_exception_reason IS NOT NULL AND ${requestScope}
        ${vendorClause(Prisma.sql`p.vendor_id`)} ${sqlPeriod(Prisma.sql`coalesce(p.submitted_at, p.created_at)`, period)}
    ), grouped AS (
      SELECT e.vendor_id, coalesce(v.name, 'Unassigned') AS vendor, e.currency,
        sum(e.short_closed)::int AS "shortClosedPos", sum(e.reversed)::int AS "reversedReceipts", sum(e.rejected)::float8 AS "rejectedGoods",
        sum(e.returns)::int AS "openVendorReturns", sum(e.withholding)::text AS "withholdingTaxTotal",
        string_agg(e.reason, E'\n' ORDER BY e.reason) AS "quoteExceptionReasons"
      FROM events e LEFT JOIN vendors v ON v.id = e.vendor_id GROUP BY e.vendor_id, v.name, e.currency
    )`;
    const [rows, [count]] = await Promise.all([
      this.db.$queryRaw<
        ReportRow[]
      >`${base} SELECT vendor, currency, "shortClosedPos", "reversedReceipts", "rejectedGoods", "openVendorReturns", "withholdingTaxTotal", "quoteExceptionReasons" FROM grouped ORDER BY vendor, vendor_id, currency LIMIT ${limit} OFFSET ${offset}`,
      this.db.$queryRaw<{ n: number }[]>`${base} SELECT count(*)::int AS n FROM grouped`,
    ]);
    return { total: count.n, rows };
  }
}
