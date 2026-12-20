import { Injectable } from '@nestjs/common';
import { AdjustmentReason, EmployeeEventType, LoanStatus, Prisma, StockMovementType } from '@prisma/client';
import { isWorkingDay } from '../approvals/working-days';
import { scopeWhere } from '../auth/scope';
import { ApiError } from '../common/api-error';
import { ClockService } from '../common/clock.service';
import type { Principal, Scope } from '../common/permissions';
import { BLOCKING_LINE_STATUSES } from '../employees/clearance.service';
import { addDays, licenseCost, usageDate } from '../licenses/license-math';
import { companyDay, HELD_LOAN_STATUSES, overdueWorkingDays } from '../loans/loan-math';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { StockQueryService } from '../stock/stock-query.service';
import type { ReportColumn, ReportData, ReportDefinition, ReportFilter, ReportProvider, ReportRow } from './report.types';

const filter = (key: string, label: string, type?: ReportFilter['type']): ReportFilter => ({ key, label, type });
const select = (key: string, label: string, options: string[]): ReportFilter => ({ key, label, type: 'select', options });
const col = (key: string, label: string, type?: ReportColumn['type']): ReportColumn => ({ key, label, type });
const dateRange = [filter('from', 'From', 'date'), filter('to', 'To', 'date')];
const department = filter('departmentId', 'Department');
const item = filter('itemModelId', 'Item');
const floor = filter('floor', 'Floor', 'number');
const stockLocation = filter('stockLocationId', 'Stock location');
const license = filter('licenseId', 'License');

export const STOCK_REPORTS: ReportDefinition[] = [
  {
    id: 'loans-overdue',
    code: 'R8',
    title: 'Loans and overdue',
    area: 'Loans',
    filters: [select('status', 'Status', Object.values(LoanStatus)), filter('borrowerId', 'Borrower'), item, filter('daysOverdue', 'Minimum days overdue', 'number')],
    columns: [
      col('borrower', 'Borrower'),
      col('tag', 'Tag'),
      col('outDate', 'Out date', 'datetime'),
      col('dueDate', 'Due date', 'date'),
      col('daysOverdue', 'Days overdue', 'number'),
      col('ladderStep', 'Ladder step', 'number'),
      col('status', 'Status'),
    ],
  },
  {
    id: 'joiners-leavers',
    code: 'R9',
    title: 'Joiner and leaver',
    area: 'People',
    filters: [...dateRange, department, select('eventType', 'Event type', Object.values(EmployeeEventType))],
    columns: [
      col('employee', 'Employee'),
      col('event', 'Event'),
      col('effectiveDate', 'Effective date', 'date'),
      col('itemsHeld', 'Items held', 'number'),
      col('openLines', 'Open lines', 'number'),
      col('clearanceDate', 'Clearance date', 'datetime'),
      col('lastWorkingDay', 'Last working day', 'date'),
    ],
  },
  {
    id: 'clearance-status',
    code: 'R10',
    title: 'Clearance status',
    area: 'People',
    filters: [department, filter('daysToLastWorkingDay', 'Maximum days to last working day', 'number')],
    columns: [
      col('leaver', 'Leaver'),
      col('lastWorkingDay', 'Last working day', 'date'),
      col('openLines', 'Open lines', 'number'),
      col('seatsNotRevoked', 'Seats pending revocation', 'number'),
      col('itSignOff', 'IT sign-off', 'datetime'),
      col('adminSignOff', 'Admin sign-off', 'datetime'),
    ],
  },
  {
    id: 'stock-levels',
    code: 'R11',
    title: 'Stock levels',
    area: 'Stock',
    filters: [stockLocation, filter('categoryId', 'Category'), filter('belowReorder', 'Below reorder only', 'boolean')],
    columns: [col('item', 'Item'), col('location', 'Location'), col('quantity', 'Quantity', 'number'), col('reorderPoint', 'Reorder point', 'number'), col('value', 'Value (PKR)', 'money')],
  },
  {
    id: 'stock-movements',
    code: 'R12',
    title: 'Stock movements',
    area: 'Stock',
    filters: [stockLocation, item, select('type', 'Movement type', Object.values(StockMovementType)), ...dateRange, filter('actorId', 'Actor')],
    columns: [col('date', 'Date', 'datetime'), col('item', 'Item'), col('type', 'Type'), col('quantity', 'Quantity', 'number'), col('reference', 'Reference'), col('by', 'By')],
  },
  {
    id: 'shrinkage',
    code: 'R13',
    title: 'Shrinkage',
    area: 'Stock',
    filters: [floor, item, select('reasonCode', 'Reason code', Object.values(AdjustmentReason)), ...dateRange],
    columns: [col('item', 'Item'), col('floor', 'Floor', 'number'), col('reasonCode', 'Reason code'), col('quantityLost', 'Quantity lost', 'number'), col('valueLost', 'Value lost (PKR)', 'money')],
  },
  {
    id: 'stock-usage-by-floor',
    code: 'R14',
    title: 'Pantry usage per floor',
    area: 'Stock',
    filters: [floor, item, ...dateRange],
    columns: [col('floor', 'Floor', 'number'), col('item', 'Item'), col('bulkIssued', 'Bulk issued', 'number'), col('returned', 'Returned', 'number'), col('netUsage', 'Net usage', 'number')],
  },
  {
    id: 'license-spend',
    code: 'R15',
    title: 'License spend',
    area: 'Licenses',
    filters: [license, filter('vendorId', 'Vendor'), department, ...dateRange],
    columns: [
      col('license', 'License'),
      col('seats', 'Seats', 'number'),
      col('monthlyCostPkr', 'Monthly cost (PKR)', 'money'),
      col('annualCostPkr', 'Annual cost (PKR)', 'money'),
      col('oneOffCostPkr', 'One-off cost (PKR)', 'money'),
      col('costPerEmployee', 'Monthly cost per employee (PKR)', 'money'),
    ],
  },
  {
    id: 'license-unused-seats',
    code: 'R16',
    title: 'Unused seats',
    area: 'Licenses',
    filters: [license, department],
    columns: [
      col('license', 'License'),
      col('unusedSeats', 'Unused seats', 'number'),
      col('idleSeats', 'Assigned seats inactive or past usage threshold', 'number'),
      col('unusedPercent', 'Unused seats (%)', 'number'),
      col('aboveTarget', 'Above 5% target', 'boolean'),
      col('unitCostPkr', 'Monthly unit cost (PKR)', 'money'),
      col('wastedCostPkr', 'Monthly wasted cost (PKR)', 'money'),
      col('lastUsed', 'Last used', 'datetime'),
    ],
  },
  {
    id: 'license-renewals',
    code: 'R17',
    title: 'License renewals due',
    area: 'Licenses',
    filters: [{ ...filter('days', 'Days ahead', 'number'), defaultValue: '60' }],
    columns: [
      col('license', 'License'),
      col('renewalDate', 'Renewal date', 'date'),
      col('autoRenew', 'Auto-renew', 'boolean'),
      col('annualCostPkr', 'Annual cost (PKR)', 'money'),
      col('owner', 'Owner'),
    ],
  },
  {
    id: 'seat-history',
    code: 'R18',
    title: 'Seat history',
    area: 'Licenses',
    filters: [license, filter('userId', 'User'), ...dateRange],
    columns: [col('user', 'User'), col('seat', 'Seat'), col('license', 'License'), col('assignedAt', 'Assigned at', 'datetime'), col('by', 'By'), col('revokedAt', 'Revoked at', 'datetime')],
  },
];

type Filters = Readonly<Record<string, string>>;
type Paging = { take: number; skip: number };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const dbDate = (value: string) => new Date(`${value}T00:00:00Z`);
const dateOnly = (value: Date | null) => value?.toISOString().slice(0, 10) ?? null;
const datetime = (value: Date | null) => value?.toISOString() ?? null;

function invalid(key: string, message: string): never {
  throw new ApiError('INVALID_FILTER', `${key} ${message}`, { field: key });
}

function uuid(f: Filters, key: string) {
  const value = f[key];
  if (!value) return undefined;
  if (!UUID.test(value)) invalid(key, 'must be a UUID');
  return value;
}

function integer(f: Filters, key: string, min: number, max: number) {
  const value = f[key];
  if (!value) return undefined;
  const n = Number(value);
  if (!/^-?\d+$/.test(value) || n < min || n > max) invalid(key, `must be an integer from ${min} to ${max}`);
  return n;
}

function enumValue<T extends string>(f: Filters, key: string, values: T[]): T | undefined {
  const value = f[key];
  if (!value) return undefined;
  if (!values.includes(value as T)) invalid(key, 'is not a supported value');
  return value as T;
}

function dateRangeBounds(f: Filters, kind: 'date' | 'datetime') {
  const read = (key: string) => {
    const value = f[key];
    if (!value) return undefined;
    const date = dbDate(value);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(date.getTime()) || dateOnly(date) !== value) invalid(key, 'must be a valid YYYY-MM-DD date');
    return value;
  };
  const start = read('from');
  const end = read('to');
  if (start && end && start > end) invalid('to', 'must be on or after from');
  const startOfDay = (value: string) => (kind === 'date' ? dbDate(value) : new Date(`${value}T00:00:00+05:00`));
  const gte = start ? startOfDay(start) : undefined;
  const lt = end ? startOfDay(addDays(end, 1)) : undefined;
  return { gte, lt };
}

function wherePeriod(column: Prisma.Sql, { gte, lt }: ReturnType<typeof dateRangeBounds>) {
  return Prisma.sql`${gte ? Prisma.sql`AND ${column} >= ${gte}` : Prisma.empty} ${lt ? Prisma.sql`AND ${column} < ${lt}` : Prisma.empty}`;
}

function result<T>(rows: T[], total: number, map: (row: T) => ReportRow): ReportData {
  return { rows: rows.map(map), total };
}

const costInput = (license: {
  licenseType: Parameters<typeof licenseCost>[0]['licenseType'];
  billingCycle: Parameters<typeof licenseCost>[0]['billingCycle'];
  seatsBought: number;
  costPerSeat: Prisma.Decimal;
  currency: string;
  exchangeRateToPkr: Prisma.Decimal;
}) => ({ ...license, costPerSeat: license.costPerSeat.toString(), exchangeRateToPkr: license.exchangeRateToPkr.toString() });

@Injectable()
export class StockReports implements ReportProvider {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: ClockService,
    private readonly settings: SettingsService,
    private readonly stock: StockQueryService,
  ) {}

  private get db() {
    return this.prisma.client;
  }

  load(id: string, filters: Filters, principal: Principal, scope: Scope, limit: number, offset: number): Promise<ReportData> {
    const paging = { take: limit, skip: offset };
    switch (id) {
      case 'loans-overdue':
        return this.loans(filters, principal, scope, paging);
      case 'joiners-leavers':
      case 'clearance-status':
        return this.people(filters, principal, scope, paging, id === 'clearance-status');
      case 'seat-history':
        return this.seatHistory(filters, principal, scope, paging);
    }
    if (scope !== 'ALL') throw ApiError.forbidden('This report requires all-record access');
    switch (id) {
      case 'stock-levels':
        return this.stockLevels(filters, paging);
      case 'stock-movements':
        return this.stockMovements(filters, paging);
      case 'shrinkage':
        return this.shrinkage(filters, paging);
      case 'stock-usage-by-floor':
        return this.pantryUsage(filters, paging);
      case 'license-spend':
        return this.licenseSpend(filters, paging);
      case 'license-unused-seats':
        return this.unusedSeats(filters, paging);
      case 'license-renewals':
        return this.renewals(filters, paging);
      default:
        throw ApiError.notFound('Report');
    }
  }

  private async loans(f: Filters, p: Principal, scope: Scope, paging: Paging): Promise<ReportData> {
    const today = companyDay(this.clock.now());
    const [weekend, holidays] = await Promise.all([this.settings.get<string[]>('calendar.weekend'), this.settings.get<string[]>('calendar.holidays')]);
    const calendar = { weekend, holidays };
    const status = enumValue(f, 'status', Object.values(LoanStatus));
    const minimum = integer(f, 'daysOverdue', 0, 36_500) ?? 0;
    const borrowerId = uuid(f, 'borrowerId');
    const itemModelId = uuid(f, 'itemModelId');
    const and: Prisma.LoanWhereInput[] = [scopeWhere(scope, p.userId, { ownerIdField: 'borrowerId', ownerRelation: 'borrower' })];
    const pastDue: Prisma.LoanWhereInput = { status: { in: [...HELD_LOAN_STATUSES] }, dueAt: { lt: dbDate(today) } };
    if (status === 'OVERDUE') and.push({ OR: [{ status }, pastDue] });
    else if (status === 'ACTIVE' || status === 'EXTENDED') and.push({ status, OR: [{ dueAt: null }, { dueAt: { gte: dbDate(today) } }] });
    else if (status) and.push({ status });
    if (minimum > 0) {
      if (new Set(weekend).size === 7) return { rows: [], total: 0 };
      // A due date becomes N working days overdue immediately before the Nth working day counted backwards.
      let cutoff = today;
      for (let days = 0; days < minimum; cutoff = addDays(cutoff, -1)) {
        if (isWorkingDay(cutoff, calendar)) days += 1;
      }
      and.push({ status: { in: [...HELD_LOAN_STATUSES, 'LOST'] }, dueAt: { lte: dbDate(cutoff) } });
    }
    const where: Prisma.LoanWhereInput = { borrowerId, ...(itemModelId && { asset: { itemModelId } }), AND: and };
    const [rows, total] = await Promise.all([
      this.db.loan.findMany({
        where,
        ...paging,
        orderBy: [{ dueAt: 'asc' }, { id: 'asc' }],
        select: {
          borrower: { select: { name: true } },
          asset: { select: { tag: true } },
          loanedAt: true,
          dueAt: true,
          overdueStage: true,
          status: true,
        },
      }),
      this.db.loan.count({ where }),
    ]);
    const daysByDueDate = new Map<string, number>();
    return result(rows, total, (row) => {
      const dueDate = dateOnly(row.dueAt);
      const held = (HELD_LOAN_STATUSES as readonly string[]).includes(row.status);
      let daysOverdue = 0;
      if (dueDate && (held || row.status === 'LOST')) {
        daysOverdue = daysByDueDate.get(dueDate) ?? overdueWorkingDays(dueDate, today, calendar);
        daysByDueDate.set(dueDate, daysOverdue);
      }
      return {
        borrower: row.borrower.name,
        tag: row.asset.tag,
        outDate: row.loanedAt.toISOString(),
        dueDate,
        daysOverdue,
        ladderStep: row.overdueStage,
        status: held && dueDate && dueDate < today ? 'OVERDUE' : row.status,
      };
    });
  }

  private async people(f: Filters, p: Principal, scope: Scope, paging: Paging, clearance: boolean): Promise<ReportData> {
    const departmentId = uuid(f, 'departmentId');
    const type = clearance ? 'LEAVER' : enumValue(f, 'eventType', Object.values(EmployeeEventType));
    const days = integer(f, 'daysToLastWorkingDay', -36_500, 36_500);
    const effectiveDate = {
      ...dateRangeBounds(f, 'date'),
      lte: days === undefined ? undefined : dbDate(addDays(companyDay(this.clock.now()), days)),
    };
    const and: Prisma.EmployeeEventWhereInput[] = [scopeWhere(scope, p.userId, { ownerIdField: 'userId', ownerRelation: 'user' })];
    if (departmentId)
      and.push({
        OR: [
          { type: 'JOINER', toDepartmentId: departmentId },
          { type: 'LEAVER', fromDepartmentId: departmentId },
          { type: 'MOVER', OR: [{ fromDepartmentId: departmentId }, { toDepartmentId: departmentId }] },
          { fromDepartmentId: null, toDepartmentId: null, user: { departmentId } },
        ],
      });
    const where: Prisma.EmployeeEventWhereInput = { type, effectiveDate, AND: and, ...(clearance && { status: { not: 'CANCELLED' } }) };
    const [rows, total] = await Promise.all([
      this.db.employeeEvent.findMany({
        where,
        ...paging,
        orderBy: [{ effectiveDate: clearance ? 'asc' : 'desc' }, { id: 'asc' }],
        select: {
          type: true,
          effectiveDate: true,
          completedAt: true,
          itSignedAt: true,
          adminSignedAt: true,
          user: {
            select: {
              name: true,
              _count: {
                select: {
                  assignmentsByUser: { where: { returnedAt: null, voidedAt: null } },
                  loansByBorrower: { where: { OR: [{ status: { in: [...HELD_LOAN_STATUSES] } }, { status: 'LOST', lostConfirmedAt: null, asset: { lossReviewPending: true } }] } },
                  licenseSeatsByUser: { where: { revokedAt: null } },
                },
              },
            },
          },
          clearanceLinesByEmployeeEvent: {
            select: { status: true, licenseSeat: { select: { revokedAt: true } } },
          },
        },
      }),
      this.db.employeeEvent.count({ where }),
    ]);
    return result(rows, total, (row): ReportRow => {
      const date = dateOnly(row.effectiveDate);
      const openLines = row.clearanceLinesByEmployeeEvent.filter((line) => BLOCKING_LINE_STATUSES.includes(line.status)).length;
      if (clearance)
        return {
          leaver: row.user.name,
          lastWorkingDay: date,
          openLines,
          seatsNotRevoked: row.clearanceLinesByEmployeeEvent.filter((line) => line.licenseSeat?.revokedAt === null).length,
          itSignOff: datetime(row.itSignedAt),
          adminSignOff: datetime(row.adminSignedAt),
        };
      const counts = row.user._count;
      return {
        employee: row.user.name,
        event: row.type,
        effectiveDate: date,
        itemsHeld: row.type === 'LEAVER' ? row.clearanceLinesByEmployeeEvent.length : counts.assignmentsByUser + counts.loansByBorrower + counts.licenseSeatsByUser,
        openLines,
        clearanceDate: row.type === 'LEAVER' ? datetime(row.completedAt) : null,
        lastWorkingDay: row.type === 'LEAVER' ? date : null,
      };
    });
  }

  private async stockLevels(f: Filters, paging: Paging): Promise<ReportData> {
    const { items, total } = await this.stock.levels({ filter: f }, { paging: { ...paging, page: 1, pageSize: paging.take } });
    return result(items, total, (row) => ({
      item: row.itemModel.name,
      location: row.stockLocation.name,
      quantity: row.quantity,
      reorderPoint: row.reorderPoint,
      value: row.value,
    }));
  }

  private async stockMovements(f: Filters, paging: Paging): Promise<ReportData> {
    dateRangeBounds(f, 'datetime');
    const { items, total } = await this.stock.movements({ filter: f }, { ...paging, page: 1, pageSize: paging.take });
    return result(items, total, (row) => ({
      date: row.occurredAt,
      item: row.itemModel.name,
      type: row.type,
      quantity: row.quantity,
      reference: row.reference,
      by: row.performedBy.name,
    }));
  }

  private async aggregate(query: Prisma.Sql, order: Prisma.Sql, paging: Paging): Promise<ReportData> {
    const selected = await this.db.$queryRaw<(ReportRow & { total: bigint })[]>`
      SELECT *, count(*) OVER () AS total FROM (${query}) AS report
      ORDER BY ${order} LIMIT ${paging.take} OFFSET ${paging.skip}
    `;
    if (selected.length) return { total: Number(selected[0].total), rows: selected.map(({ total: _total, ...row }) => row) };
    if (!paging.skip) return { rows: [], total: 0 };
    const [count] = await this.db.$queryRaw<{ total: bigint }[]>`SELECT count(*) AS total FROM (${query}) AS report`;
    return { rows: [], total: Number(count.total) };
  }

  private shrinkage(f: Filters, paging: Paging) {
    const itemId = uuid(f, 'itemModelId');
    const floorNumber = integer(f, 'floor', -999, 999);
    const reason = enumValue(f, 'reasonCode', Object.values(AdjustmentReason));
    const period = wherePeriod(Prisma.sql`m.occurred_at`, dateRangeBounds(f, 'datetime'));
    return this.aggregate(
      Prisma.sql`
      SELECT i.id AS "itemId", i.name AS item, loc.floor_number AS floor, m.reason_code::text AS "reasonCode",
             sum(-m.quantity)::text AS "quantityLost",
             round(sum(-m.quantity * coalesce(m.unit_cost, 0)), 2)::text AS "valueLost"
      FROM stock_movements m
      JOIN item_models i ON i.id = m.item_model_id
      JOIN stock_locations s ON s.id = m.stock_location_id
      LEFT JOIN locations loc ON loc.id = s.location_id
      WHERE m.type = 'ADJUST' AND m.quantity < 0 AND m.reverses_movement_id IS NULL
        AND NOT EXISTS (SELECT 1 FROM stock_movements r WHERE r.reverses_movement_id = m.id)
        ${itemId ? Prisma.sql`AND i.id = ${itemId}::uuid` : Prisma.empty}
        ${floorNumber === undefined ? Prisma.empty : Prisma.sql`AND loc.floor_number = ${floorNumber}::int`}
        ${reason ? Prisma.sql`AND m.reason_code = ${reason}::adjustment_reason` : Prisma.empty}
        ${period}
      GROUP BY i.id, loc.floor_number, m.reason_code
    `,
      Prisma.sql`"valueLost"::numeric DESC, item, floor, "reasonCode", "itemId"`,
      paging,
    );
  }

  private pantryUsage(f: Filters, paging: Paging) {
    const itemId = uuid(f, 'itemModelId');
    const floorNumber = integer(f, 'floor', -999, 999);
    const period = wherePeriod(Prisma.sql`source.occurred_at`, dateRangeBounds(f, 'datetime'));
    return this.aggregate(
      Prisma.sql`
      SELECT i.id AS "itemId", i.name AS item, loc.floor_number AS floor,
             sum(CASE WHEN source.type = 'BULK_ISSUE' THEN -source.quantity ELSE 0 END)::text AS "bulkIssued",
             sum(CASE WHEN destination.type = 'RETURN' THEN -source.quantity ELSE 0 END)::text AS returned,
             sum(CASE WHEN source.type = 'BULK_ISSUE' THEN -source.quantity ELSE source.quantity END)::text AS "netUsage"
      FROM stock_movements source
      JOIN stock_movements destination ON destination.counterpart_id = source.id
      JOIN item_models i ON i.id = source.item_model_id
      JOIN stock_locations pantry ON pantry.id = CASE
        WHEN source.type = 'BULK_ISSUE' THEN destination.stock_location_id ELSE source.stock_location_id END
      JOIN locations loc ON loc.id = pantry.location_id
      WHERE pantry.kind = 'PANTRY'
        AND ((source.type = 'BULK_ISSUE' AND destination.type = 'TRANSFER_IN')
          OR (source.type = 'TRANSFER_OUT' AND destination.type = 'RETURN'))
        AND NOT EXISTS (
          SELECT 1 FROM stock_movements r WHERE r.reverses_movement_id IN (source.id, destination.id)
        )
        ${itemId ? Prisma.sql`AND i.id = ${itemId}::uuid` : Prisma.empty}
        ${floorNumber === undefined ? Prisma.empty : Prisma.sql`AND loc.floor_number = ${floorNumber}::int`}
        ${period}
      GROUP BY i.id, loc.floor_number
    `,
      Prisma.sql`floor, item, "itemId"`,
      paging,
    );
  }

  private async licenseSpend(f: Filters, paging: Paging): Promise<ReportData> {
    const id = uuid(f, 'licenseId');
    const vendorId = uuid(f, 'vendorId');
    const departmentId = uuid(f, 'departmentId');
    const { gte, lt } = dateRangeBounds(f, 'date');
    const { gte: start, lt: end } = dateRangeBounds(f, 'datetime');
    const now = this.clock.now();
    const activeAt = end && end <= now ? new Date(end.getTime() - 1) : now;
    const archiveFilter: Prisma.SoftwareLicenseWhereInput = start ? { OR: [{ archivedAt: null }, { archivedAt: { gte: start } }] } : end ? {} : { archivedAt: null };
    const licenses = await this.db.softwareLicense.findMany({
      where: {
        id,
        vendorId,
        startDate: lt ? { lt } : undefined,
        ...archiveFilter,
      },
      include: {
        licenseSeatsByLicense: {
          where: { assignedAt: { lte: activeAt }, OR: [{ revokedAt: null }, { revokedAt: { gt: activeAt } }] },
          select: { userId: true, departmentId: true, user: { select: { departmentId: true } } },
        },
        licenseRenewalsByLicense: {
          where: { status: 'APPLIED' },
          orderBy: [{ appliedAt: 'desc' }, { id: 'desc' }],
          select: { previousRenewalDate: true, appliedAt: true, seatsBought: true, costPerSeat: true, currency: true, exchangeRateToPkr: true },
        },
      },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
    });
    const rows: ReportRow[] = [];
    for (const row of licenses) {
      const currentSeatRows = row.licenseSeatsByLicense;
      const usageBased = row.licenseType === 'USAGE_BASED';
      const includedSeats = departmentId ? currentSeatRows.filter((seat) => (seat.user?.departmentId ?? seat.departmentId) === departmentId) : currentSeatRows;
      const costDepartment = !departmentId || row.costDepartmentId === departmentId;
      if (departmentId && !costDepartment && (usageBased || !includedSeats.length)) continue;
      const billing = gte || lt ? this.billingInPeriod(row, gte, lt) : undefined;
      if ((gte || lt) && !billing) continue;
      const rate = billing?.renewal ?? row;
      const purchasedSeats = rate.seatsBought;
      const seats = usageBased ? 0 : includedSeats.length;
      const paidSeats = departmentId ? seats + (costDepartment ? Math.max(purchasedSeats - currentSeatRows.length, 0) : 0) : purchasedSeats;
      const figures = licenseCost(
        costInput({
          ...rate,
          licenseType: row.licenseType,
          billingCycle: row.billingCycle,
          seatsBought: paidSeats,
        }),
      );
      const employees = new Set(includedSeats.flatMap((seat) => (seat.userId ? [seat.userId] : [])));
      rows.push({
        license: row.name,
        seats,
        monthlyCostPkr: figures.monthlyCostPkr,
        annualCostPkr: figures.annualCostPkr,
        oneOffCostPkr: figures.oneOffCostPkr,
        costPerEmployee: employees.size ? new Prisma.Decimal(figures.monthlyCostPkr).div(employees.size).toFixed(2) : null,
      });
    }
    return { rows: rows.slice(paging.skip, paging.skip + paging.take), total: rows.length };
  }

  /** Find the first billing date of the period and its recorded rate, when available. */
  private billingInPeriod<T extends { previousRenewalDate: Date | null; appliedAt: Date | null }>(
    row: { startDate: Date; renewalDate: Date | null; archivedAt: Date | null; autoRenew: boolean; billingCycle: 'MONTHLY' | 'YEARLY' | 'ONE_TIME'; licenseRenewalsByLicense: T[] },
    from: Date | undefined,
    until: Date | undefined,
  ): { renewal?: T } | undefined {
    const firstDay = dateOnly(row.startDate) as string;
    const earliest = from ? (dateOnly(from) as string) : firstDay;
    const end = until ? dateOnly(until) : null;
    const archived = row.archivedAt ? companyDay(row.archivedAt) : null;
    const renewalEnd = !row.autoRenew ? dateOnly(row.renewalDate) : null;
    const inPeriod = (date: string) => date >= earliest && (!end || date < end) && (!archived || date <= archived) && (!renewalEnd || date < renewalEnd);
    const recorded = row.licenseRenewalsByLicense
      .flatMap((renewal) => {
        const day = dateOnly(renewal.previousRenewalDate) ?? (renewal.appliedAt ? companyDay(renewal.appliedAt) : null);
        return day ? [{ day, renewal }] : [];
      })
      .sort((a, b) => a.day.localeCompare(b.day));
    const firstRecorded = recorded.find(({ day }) => inPeriod(day));
    if (row.billingCycle === 'ONE_TIME') return inPeriod(firstDay) ? {} : firstRecorded;
    const [year, month, day] = firstDay.split('-').map(Number);
    const [fromYear, fromMonth] = earliest.split('-').map(Number);
    const step = row.billingCycle === 'YEARLY' ? 12 : 1;
    const difference = (fromYear - year) * 12 + fromMonth - month;
    const candidate = (months: number) => {
      const date = new Date(row.startDate);
      date.setUTCDate(1);
      date.setUTCMonth(month - 1 + months + 1, 0);
      date.setUTCDate(Math.min(day, date.getUTCDate()));
      return dateOnly(date) as string;
    };
    let offset = Math.max(0, Math.floor(difference / step) * step);
    if (candidate(offset) < earliest) offset += step;
    const recurring = candidate(offset);
    if (firstRecorded && (!inPeriod(recurring) || firstRecorded.day <= recurring)) return firstRecorded;
    if (!inPeriod(recurring)) return undefined;
    return { renewal: recorded.filter(({ day: renewalDay }) => renewalDay <= recurring).at(-1)?.renewal };
  }

  private async unusedSeats(f: Filters, paging: Paging): Promise<ReportData> {
    const id = uuid(f, 'licenseId');
    const departmentId = uuid(f, 'departmentId');
    const allocation: Prisma.LicenseSeatWhereInput | undefined = departmentId
      ? {
          OR: [{ user: { departmentId } }, { departmentId }],
        }
      : undefined;
    const where: Prisma.SoftwareLicenseWhereInput = {
      id,
      archivedAt: null,
      licenseType: { not: 'USAGE_BASED' },
      ...(departmentId && { OR: [{ costDepartmentId: departmentId }, { licenseSeatsByLicense: { some: { ...allocation, revokedAt: null } } }] }),
    };
    const [licenses, total, reclaimDays] = await Promise.all([
      this.db.softwareLicense.findMany({
        where,
        ...paging,
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        include: {
          licenseSeatsByLicense: {
            where: { ...allocation, revokedAt: null },
            select: { lastUsedAt: true, assignedAt: true, user: { select: { status: true } } },
          },
        },
      }),
      this.db.softwareLicense.count({ where }),
      this.settings.get<number>('license.reclaimDays'),
    ]);
    const cutoff = this.clock.now().getTime() - reclaimDays * 86_400_000;
    return result(licenses, total, (row) => {
      const unitCost = new Prisma.Decimal(licenseCost(costInput(row)).monthlySeatCost).times(row.currency === 'PKR' ? 1 : row.exchangeRateToPkr).toDecimalPlaces(2);
      const unused = !departmentId || row.costDepartmentId === departmentId ? Math.max(row.seatsBought - row.seatsAssigned, 0) : 0;
      const allocatedSeats = departmentId ? row.licenseSeatsByLicense.length + unused : row.seatsBought;
      let lastUsed: Date | null = null;
      let idleSeats = 0;
      for (const seat of row.licenseSeatsByLicense) {
        const used = usageDate(seat);
        if (lastUsed === null || used > lastUsed) lastUsed = used;
        if (used.getTime() < cutoff || seat.user?.status === 'INACTIVE') idleSeats += 1;
      }
      const unusedPercent = allocatedSeats ? (unused / allocatedSeats) * 100 : 0;
      return {
        license: row.name,
        unusedSeats: unused,
        idleSeats,
        unusedPercent: Math.round(unusedPercent * 10) / 10,
        aboveTarget: unusedPercent > 5,
        unitCostPkr: unitCost.toFixed(2),
        wastedCostPkr: unitCost.times(unused).toFixed(2),
        lastUsed: datetime(lastUsed),
      };
    });
  }

  private async renewals(f: Filters, paging: Paging): Promise<ReportData> {
    const days = integer(f, 'days', 0, 730) ?? 60;
    const today = companyDay(this.clock.now());
    const where: Prisma.SoftwareLicenseWhereInput = { archivedAt: null, renewalDate: { gte: dbDate(today), lte: dbDate(addDays(today, days)) } };
    const [rows, total] = await Promise.all([
      this.db.softwareLicense.findMany({
        where,
        ...paging,
        orderBy: [{ renewalDate: 'asc' }, { name: 'asc' }, { id: 'asc' }],
        include: { owner: { select: { name: true } } },
      }),
      this.db.softwareLicense.count({ where }),
    ]);
    return result(rows, total, (row) => ({
      license: row.name,
      renewalDate: dateOnly(row.renewalDate),
      autoRenew: row.autoRenew,
      annualCostPkr: licenseCost(costInput(row)).annualCostPkr,
      owner: row.owner?.name ?? null,
    }));
  }

  private async seatHistory(f: Filters, p: Principal, scope: Scope, paging: Paging): Promise<ReportData> {
    const period = dateRangeBounds(f, 'datetime');
    const where: Prisma.LicenseSeatWhereInput = {
      licenseId: uuid(f, 'licenseId'),
      userId: uuid(f, 'userId'),
      AND: [scopeWhere(scope, p.userId, { ownerIdField: 'userId', ownerRelation: 'user' })],
      ...(period.gte || period.lt ? { OR: [{ assignedAt: period }, { revokedAt: { ...period, not: null } }] } : {}),
    };
    const [rows, total] = await Promise.all([
      this.db.licenseSeat.findMany({
        where,
        ...paging,
        orderBy: [{ assignedAt: 'desc' }, { id: 'asc' }],
        select: {
          id: true,
          assignedAt: true,
          revokedAt: true,
          user: { select: { name: true } },
          department: { select: { name: true } },
          license: { select: { name: true } },
          assignedBy: { select: { name: true } },
        },
      }),
      this.db.licenseSeat.count({ where }),
    ]);
    return result(rows, total, (row) => ({
      user: row.user?.name ?? row.department?.name ?? null,
      seat: row.id,
      license: row.license.name,
      assignedAt: row.assignedAt.toISOString(),
      by: row.assignedBy.name,
      revokedAt: datetime(row.revokedAt),
    }));
  }
}
