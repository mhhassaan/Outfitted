import { Injectable } from '@nestjs/common';
import { AssetCondition, AssetStatus, Prisma } from '@prisma/client';
import { endOfLocalDay, localYmd } from '../approvals/working-days';
import { accuracyPercent } from '../assets/asset-audits.service';
import { assetScopeWhere } from '../assets/asset-scope';
import { ASSET_INCLUDE, dateOnly, depreciationOf, effectiveLife, toDate, WRITTEN_OFF_STATUSES } from '../assets/asset-view';
import type { AssetRow } from '../assets/asset-view';
import { firstCountedMonth, money } from '../assets/depreciation';
import { requireScope, scopeWhere } from '../auth/scope';
import { ApiError } from '../common/api-error';
import { ClockService } from '../common/clock.service';
import type { Principal, Scope } from '../common/permissions';
import { LIVE_LOAN_STATUSES } from '../employees/holdings.port';
import { PrismaService } from '../prisma/prisma.service';
import type { ReportColumn, ReportData, ReportProvider, ReportRow } from './report.types';

export { assetReportDefinitions } from './asset-report-definitions';

type Filters = Readonly<Record<string, string>>;
type Paging = { take: number; skip: number };
const DAY = 86_400_000;
const OPEN_ASSIGNMENT = { returnedAt: null, voidedAt: null } as const;
const LIVE_LOAN = { returnedAt: null, status: { in: [...LIVE_LOAN_STATUSES] } };
const OPEN_TICKET: Prisma.MaintenanceTicketWhereInput = { status: { in: ['OPEN', 'IN_PROGRESS', 'WAITING_VENDOR'] } };
const MOVEMENT: Prisma.AssetHistoryWhereInput = { eventType: { in: ['HOLDER_CHANGE', 'LOCATION_CHANGE'] } };
const ORDER_BY_TAG = { tag: 'asc' } as const;

function invalid(field: string, message: string): never {
  throw ApiError.validation([{ field, message }]);
}

function uuid(filters: Filters, key: string): string | undefined {
  const value = filters[key];
  if (value !== undefined && !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(value)) invalid(key, 'must be a UUID');
  return value;
}

function integer(filters: Filters, key: string, min: number, max: number): number | undefined {
  const value = filters[key];
  if (value === undefined) return undefined;
  const parsed = Number(value);
  if (!/^-?\d+$/.test(value) || !Number.isInteger(parsed) || parsed < min || parsed > max) invalid(key, `must be an integer from ${min} to ${max}`);
  return parsed;
}

function calendarDate(filters: Filters, key: string): Date | undefined {
  const value = filters[key];
  if (value === undefined) return undefined;
  const parsed = toDate(value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !parsed || !Number.isFinite(parsed.getTime()) || dateOnly(parsed) !== value) invalid(key, 'must be a calendar date (YYYY-MM-DD)');
  return parsed;
}

function fiscalYear(text: string | undefined, date: Date) {
  const match = text?.match(/^(\d{4})-(\d{2}|\d{4})$/);
  const year = match ? Number(match[1]) : date.getUTCFullYear() - (date.getUTCMonth() < 6 ? 1 : 0);
  if (text !== undefined && (!match || year < 1900 || year >= 9999 || Number(match[2]) !== (match[2].length === 2 ? (year + 1) % 100 : year + 1))) {
    invalid('financialYear', 'must be a consecutive year range such as 2025-26');
  }
  return {
    label: `${year}-${String((year + 1) % 100).padStart(2, '0')}`,
    start: new Date(Date.UTC(year, 6, 1)),
    end: new Date(Date.UTC(year + 1, 5, 30)),
  };
}

function page(rows: ReportRow[], { skip, take }: Paging): ReportData {
  return { rows: rows.slice(skip, skip + take), total: rows.length };
}

const withDays = (date: Date, days: number) => new Date(date.getTime() + days * DAY);
const monthIndex = (date: Date) => date.getUTCFullYear() * 12 + date.getUTCMonth();
const monthEnd = (index: number) => new Date(Date.UTC(Math.floor(index / 12), (index % 12) + 1, 0));
const earlier = (a: Date, b: Date) => (a < b ? a : b);
const elapsedDays = (from: Date, to: Date) => Math.floor((to.getTime() - from.getTime()) / DAY);

function lifeDates(row: AssetRow, asOf: Date) {
  const life = effectiveLife(row);
  const inService = row.inServiceDate;
  if (!inService || inService > asOf) return { ageMonths: null, end: null };
  const ageMonths = Math.max(0, monthIndex(asOf) - monthIndex(inService) - (asOf.getUTCDate() < inService.getUTCDate() ? 1 : 0));
  return { ageMonths, end: life && life > 0 ? monthEnd(firstCountedMonth(inService) + life - 1) : null };
}

function jsonRecord(value: Prisma.JsonValue | undefined): Prisma.JsonObject {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

function cell(value: Prisma.JsonValue | undefined): ReportRow[string] {
  if (value === undefined || value === null) return null;
  return typeof value === 'object' ? JSON.stringify(value) : value;
}

function decimalField(value: Prisma.JsonValue | undefined): string | null {
  return typeof value === 'number' || (typeof value === 'string' && /^-?\d+(\.\d+)?$/.test(value)) ? money(value) : null;
}

function ancestors(id: string, parents: ReadonlyMap<string, string | null | undefined>): string[] {
  const result = new Set<string>();
  for (let node: string | null | undefined = id; node && !result.has(node); node = parents.get(node)) result.add(node);
  return [...result];
}

@Injectable()
export class AssetReportsProvider implements ReportProvider {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: ClockService,
  ) {}

  private get db() {
    return this.prisma.client;
  }

  async load(id: string, filters: Filters, principal: Principal, scope: Scope, limit: number, offset: number): Promise<ReportData> {
    const paging = { take: limit, skip: offset };
    const now = toDate(localYmd(this.clock.now()))!;
    const cost = principal.permissions.has('assets.cost.read');
    if (id === 'register-accuracy') return this.auditAccuracy(filters, principal, scope, paging);
    if (id === 'team-equipment') return this.teamEquipment(principal, scope, paging);
    if (id === 'holdings-sheet') return this.holdings(filters, principal, scope, paging, cost);
    if (id === 'year-end-snapshot') return this.yearEnd(filters, scope, paging, cost, now);

    const assetScope = requireScope(principal, 'assets.read');
    if (['idle-assets', 'warranty-expired-in-use'].includes(id) && assetScope !== 'ALL') throw ApiError.forbidden('This report requires all-asset visibility');
    const categories = filters.categoryId || (id === 'asset-register' && principal.roleCodes?.includes('ADMIN_STORE')) ? await this.categories() : [];
    const where = await this.assetWhere(id, filters, principal, scope, assetScope, categories);
    switch (id) {
      case 'assets-by-status':
        return this.byStatus(where, paging, cost);
      case 'assets-by-holder':
        return this.byHolder(where, principal, paging);
      case 'assets-by-location':
        return this.byLocation(where, paging);
      case 'asset-register':
        return this.register(await this.registerWhere(where, filters, cost), paging, cost);
      case 'warranty-expiring':
      case 'warranty-expired-in-use':
        return this.warranty(id, where, filters, paging, now);
      case 'book-value':
      case 'depreciation-schedule':
        return this.depreciation(id, where, filters, paging, now, cost, scope === 'ALL' && assetScope === 'ALL', categories);
      case 'end-of-life':
      case 'asset-ageing':
        return this.life(id, where, filters, paging, now, cost, principal.permissions.has('reports.finance'));
      case 'idle-assets':
        return this.idle(where, filters, paging, now);
      default:
        throw ApiError.notFound('Report');
    }
  }

  private categories() {
    return this.db.category.findMany({ select: { id: true, parentId: true, managedByRole: { select: { code: true } } } });
  }

  private async assetWhere(
    id: string,
    filters: Filters,
    principal: Principal,
    scope: Scope,
    assetScope: Scope,
    categories: Awaited<ReturnType<AssetReportsProvider['categories']>>,
  ): Promise<Prisma.AssetWhereInput> {
    const and: Prisma.AssetWhereInput[] = [assetScopeWhere(scope, principal.userId), assetScopeWhere(assetScope, principal.userId)];
    const category = uuid(filters, 'categoryId');
    const holder = uuid(filters, 'holderId');
    const department = uuid(filters, 'departmentId');
    const vendor = uuid(filters, 'vendorId');
    const locationId = uuid(filters, 'locationId');
    const floorId = uuid(filters, 'floorId');
    const roomId = uuid(filters, 'roomId');
    const floor = integer(filters, 'floor', -5, 200);

    const categoryMap = new Map(categories.map((row) => [row.id, row]));
    const lineage = (row: (typeof categories)[number]) => {
      const parents = [row];
      let parent = row.parentId ? categoryMap.get(row.parentId) : undefined;
      while (parent && !parents.includes(parent)) {
        parents.push(parent);
        parent = parent.parentId ? categoryMap.get(parent.parentId) : undefined;
      }
      return parents;
    };
    if (category) and.push({ itemModel: { categoryId: { in: categories.filter((row) => lineage(row).some((node) => node.id === category)).map((row) => row.id) } } });
    const roles = principal.roleCodes ?? [];
    if (id === 'asset-register' && roles.includes('ADMIN_STORE') && !roles.some((role) => ['IT_ASSET_MANAGER', 'FINANCE', 'SYSTEM_ADMIN', 'SUPER_ADMIN'].includes(role))) {
      const managed = categories.filter((row) => lineage(row).find((node) => node.managedByRole)?.managedByRole?.code === 'ADMIN_STORE');
      and.push({ itemModel: { categoryId: { in: managed.map((row) => row.id) } } });
    }
    if (holder) and.push({ currentHolderId: holder });
    if (department) and.push({ currentHolder: { departmentId: department } });
    if (vendor) and.push({ vendorId: vendor });
    const status = filters.status as AssetStatus | undefined;
    if (status) {
      if (!Object.values(AssetStatus).includes(status)) invalid('status', 'invalid asset status');
      and.push({ status });
    }

    if (locationId) and.push({ location: await this.locationFilter({ id: locationId }) });
    if (roomId) and.push({ location: await this.locationFilter({ id: roomId, type: 'ROOM' }) });
    if (floor !== undefined || floorId) {
      const floorWhere: Prisma.LocationWhereInput = { type: 'FLOOR', floorNumber: floor, id: floorId };
      if (id === 'assets-by-holder') and.push({ currentHolder: { floorLocation: floorWhere } });
      else and.push({ location: await this.locationFilter(floorWhere) });
    }
    return { AND: and };
  }

  private async locationFilter(where: Prisma.LocationWhereInput): Promise<Prisma.LocationWhereInput> {
    const locations = await this.db.location.findMany({ where, select: { path: true } });
    return { OR: locations.flatMap(({ path }) => [{ path }, { path: { startsWith: path + '/' } }]) };
  }

  private async byStatus(where: Prisma.AssetWhereInput, paging: Paging, cost: boolean): Promise<ReportData> {
    const groups = await this.db.asset.groupBy({ by: ['status'], where, _count: { _all: true }, _sum: { purchaseCost: true }, orderBy: { status: 'asc' } });
    const count = groups.reduce((total, group) => total + group._count._all, 0);
    return page(
      groups.map((group) => ({
        status: group.status,
        count: group._count._all,
        share: Math.round((group._count._all * 10_000) / count) / 100,
        ...(cost ? { totalPurchaseCost: money(group._sum.purchaseCost) } : {}),
      })),
      paging,
    );
  }

  private async byHolder(where: Prisma.AssetWhereInput, principal: Principal, paging: Paging): Promise<ReportData> {
    const roles = principal.roleCodes ?? [];
    const allDetails = roles.some((role) => ['IT_ASSET_MANAGER', 'ADMIN_STORE', 'SUPER_ADMIN'].includes(role));
    if (roles.includes('HR') && !allDetails && !roles.includes('MANAGER')) {
      const holderWhere: Prisma.UserWhereInput = { assetsByCurrentHolder: { some: where } };
      const [rows, total] = await Promise.all([
        this.db.user.findMany({ where: holderWhere, select: { name: true }, orderBy: [{ name: 'asc' }, { id: 'asc' }], ...paging }),
        this.db.user.count({ where: holderWhere }),
      ]);
      return { rows: rows.map((row) => ({ holder: row.name })), total };
    }
    const scoped: Prisma.AssetWhereInput = {
      AND: [where, { currentHolderId: { not: null } }, ...(!allDetails && roles.includes('MANAGER') ? [{ currentHolder: { OR: [{ id: principal.userId }, { managerId: principal.userId }] } }] : [])],
    };
    const [rows, total] = await Promise.all([
      this.db.asset.findMany({
        where: scoped,
        ...paging,
        orderBy: [{ currentHolder: { name: 'asc' } }, ORDER_BY_TAG],
        select: {
          tag: true,
          statusChangedAt: true,
          itemModel: { select: { name: true } },
          currentHolder: { select: { id: true, name: true, department: { select: { name: true } }, floorLocation: { select: { name: true } } } },
          assignmentsByAsset: { where: OPEN_ASSIGNMENT, select: { userId: true, assignedAt: true } },
          loansByAsset: { where: LIVE_LOAN, select: { borrowerId: true, loanedAt: true } },
        },
      }),
      this.db.asset.count({ where: scoped }),
    ]);
    return {
      total,
      rows: rows.map((row) => {
        const assignment = row.assignmentsByAsset.find((candidate) => candidate.userId === row.currentHolder?.id);
        const loan = row.loansByAsset.find((candidate) => candidate.borrowerId === row.currentHolder?.id);
        return {
          holder: row.currentHolder?.name ?? null,
          department: row.currentHolder?.department?.name ?? null,
          floor: row.currentHolder?.floorLocation.name ?? null,
          tag: row.tag,
          model: row.itemModel.name,
          since: (assignment?.assignedAt ?? loan?.loanedAt ?? row.statusChangedAt).toISOString(),
        };
      }),
    };
  }

  private async byLocation(where: Prisma.AssetWhereInput, paging: Paging): Promise<ReportData> {
    const [groups, floors] = await Promise.all([
      this.db.asset.groupBy({ by: ['locationId', 'itemModelId', 'status'], where, orderBy: [{ locationId: 'asc' }, { itemModelId: 'asc' }, { status: 'asc' }], _count: { _all: true } }),
      this.db.location.findMany({ where: { type: 'FLOOR' }, select: { path: true, name: true } }),
    ]);
    const locationIds = [...new Set(groups.flatMap(({ locationId }) => (locationId ? [locationId] : [])))];
    const modelIds = [...new Set(groups.map(({ itemModelId }) => itemModelId))];
    const [locations, models] = await Promise.all([
      this.db.location.findMany({ where: { id: { in: locationIds } }, select: { id: true, path: true, name: true } }),
      this.db.itemModel.findMany({ where: { id: { in: modelIds } }, select: { id: true, category: { select: { id: true, name: true } } } }),
    ]);
    const locationById = new Map(locations.map((location) => [location.id, location]));
    const modelById = new Map(models.map((model) => [model.id, model]));
    const counts = new Map<string, ReportRow>();
    for (const group of groups) {
      const location = group.locationId ? locationById.get(group.locationId) : undefined;
      const category = modelById.get(group.itemModelId)?.category;
      const floor = floors.find((candidate) => location?.path === candidate.path || location?.path.startsWith(candidate.path + '/'));
      const key = [group.locationId, category?.id, group.status].join(':');
      const row = counts.get(key) ?? { floor: floor?.name ?? null, location: location?.name ?? null, category: category?.name ?? null, status: group.status, count: 0 };
      row.count = Number(row.count) + group._count._all;
      counts.set(key, row);
    }
    const rows = [...counts.values()].sort((a, b) =>
      ['floor', 'location', 'category', 'status'].reduce((comparison, key) => comparison || String(a[key] ?? '').localeCompare(String(b[key] ?? '')), 0),
    );
    return page(rows, paging);
  }

  private registerWhere(base: Prisma.AssetWhereInput, filters: Filters, cost: boolean): Prisma.AssetWhereInput {
    const and: Prisma.AssetWhereInput[] = [base];
    const q = filters.q;
    if (q)
      and.push({
        OR: [
          { tag: { contains: q, mode: 'insensitive' } },
          { serial: { contains: q, mode: 'insensitive' } },
          { itemModel: { OR: ['name', 'manufacturer', 'modelNumber'].map((key) => ({ [key]: { contains: q, mode: 'insensitive' } })) } },
        ],
      });
    for (const key of ['id', 'itemModelId', 'purchaseOrderLineId', 'goodsReceiptLineId', 'pendingDisposalId']) {
      const value = uuid(filters, key);
      if (value) and.push({ [key]: value });
    }
    if (filters.invoiceRef && !cost) throw ApiError.forbidden('Invoice reference filters require assets.cost.read');
    for (const key of ['tag', 'serial', 'invoiceRef', 'notes', 'currency']) {
      if (filters[key]) and.push({ [key]: { contains: filters[key], mode: 'insensitive' } });
    }
    const condition = filters.condition as AssetCondition | undefined;
    if (condition) {
      if (!Object.values(AssetCondition).includes(condition)) invalid('condition', 'invalid asset condition');
      and.push({ condition });
    }
    for (const key of ['isLoanPool', 'lossReviewPending', 'disposalPending', 'needsLabel']) {
      const value = filters[key];
      if (value === undefined) continue;
      if (!['true', 'false'].includes(value)) invalid(key, 'must be true or false');
      and.push(key === 'needsLabel' ? { labelPrintedAt: value === 'true' ? null : { not: null } } : { [key]: value === 'true' });
    }
    for (const key of ['usefulLifeMonthsOverride', 'labelPrintCount', 'version']) {
      const value = integer(filters, key, 0, 2_147_483_647);
      if (value !== undefined) and.push({ [key]: value });
    }
    for (const key of ['purchaseCost', 'taxAmount', 'salvageValue']) {
      const value = filters[key];
      if (value === undefined) continue;
      if (!cost) throw ApiError.forbidden('Cost filters require assets.cost.read');
      if (!/^\d{1,12}(\.\d{1,2})?$/.test(value)) invalid(key, 'must be a nonnegative amount with up to two decimal places');
      and.push({ [key]: new Prisma.Decimal(value) });
    }
    const dates = {
      purchaseDate: 'purchaseDate',
      warrantyEnd: 'warrantyEnd',
      inServiceDate: 'inServiceDate',
      statusChanged: 'statusChangedAt',
      labelPrinted: 'labelPrintedAt',
      created: 'createdAt',
      updated: 'updatedAt',
    };
    for (const [prefix, field] of Object.entries(dates)) {
      const from = calendarDate(filters, prefix + 'From');
      const to = calendarDate(filters, prefix + 'To');
      if (from && to && from > to) invalid(prefix + 'To', 'must be on or after ' + prefix + 'From');
      if (!from && !to) continue;
      const timestamp = field.endsWith('At');
      const start = from && (timestamp ? new Date(dateOnly(from) + 'T00:00:00+05:00') : from);
      const end = to && (timestamp ? endOfLocalDay(dateOnly(to)!) : to);
      and.push({ [field]: { gte: start, lte: end } });
    }
    const rawCustom = filters.customFields;
    if (rawCustom !== undefined) {
      let parsed: Prisma.JsonValue;
      try {
        parsed = JSON.parse(rawCustom) as Prisma.JsonValue;
      } catch {
        invalid('customFields', 'must be a JSON object');
      }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) invalid('customFields', 'must be a JSON object');
      for (const [key, value] of Object.entries(parsed)) {
        if (!/^[a-zA-Z0-9_]{1,40}$/.test(key) || value === undefined || typeof value === 'object') invalid('customFields', 'each entry must have a valid field key and a scalar value');
        and.push({ customFields: { path: [key], equals: value } });
      }
    }
    return { AND: and };
  }

  private async register(where: Prisma.AssetWhereInput, paging: Paging, cost: boolean): Promise<ReportData> {
    const [rows, total, matchedCategories, categories] = await Promise.all([
      this.db.asset.findMany({ where, orderBy: ORDER_BY_TAG, ...paging, include: ASSET_INCLUDE }),
      this.db.asset.count({ where }),
      this.db.category.findMany({ where: { itemModelsByCategory: { some: { assetsByItemModel: { some: where } } } }, select: { id: true } }),
      this.db.category.findMany({ select: { id: true, parentId: true } }),
    ]);
    const parents = new Map(categories.map(({ id, parentId }) => [id, parentId]));
    const categoryIds = [...new Set(matchedCategories.flatMap(({ id }) => ancestors(id, parents)))];
    const fieldDefs = await this.db.customFieldDefinition.findMany({
      where: { target: 'ASSET', categoryId: { in: categoryIds } },
      select: { key: true, label: true },
      orderBy: [{ sortOrder: 'asc' }, { key: 'asc' }, { id: 'asc' }],
    });
    const columns = new Map<string, ReportColumn>();
    for (const field of fieldDefs) {
      const key = 'custom.' + field.key;
      if (!columns.has(key)) columns.set(key, { key, label: field.label });
    }
    return {
      total,
      columns: [...columns.values()],
      rows: rows.map((row) => ({
        tag: row.tag,
        serial: row.serial,
        model: row.itemModel.name,
        category: row.itemModel.category.name,
        status: row.status,
        condition: row.condition,
        location: row.location?.name ?? null,
        holder: row.currentHolder?.name ?? null,
        purchaseDate: dateOnly(row.purchaseDate),
        warrantyEnd: dateOnly(row.warrantyEnd),
        ...(cost ? { purchaseCost: money(row.purchaseCost) } : {}),
        ...Object.fromEntries(Object.keys(jsonRecord(row.customFields)).map((key) => ['custom.' + key, cell(jsonRecord(row.customFields)[key])])),
      })),
    };
  }

  private async warranty(id: string, base: Prisma.AssetWhereInput, filters: Filters, paging: Paging, now: Date): Promise<ReportData> {
    const expiring = id === 'warranty-expiring';
    const days = integer(filters, 'days', 0, 3650) ?? 30;
    const window: Prisma.AssetWhereInput = expiring
      ? { warrantyEnd: { gte: now, lte: withDays(now, days) }, status: { not: 'DISPOSED' } }
      : { warrantyEnd: { lt: now }, status: { in: ['ASSIGNED', 'ON_LOAN'] } };
    const where = { AND: [base, window] };
    const [rows, total] = await Promise.all([
      this.db.asset.findMany({
        where,
        ...paging,
        orderBy: [{ warrantyEnd: 'asc' }, ORDER_BY_TAG],
        select: {
          tag: true,
          warrantyEnd: true,
          itemModel: { select: { name: true } },
          currentHolder: { select: { name: true } },
          _count: { select: { maintenanceTicketsByAsset: { where: OPEN_TICKET } } },
        },
      }),
      this.db.asset.count({ where }),
    ]);
    return {
      total,
      rows: rows.map((row) => ({
        tag: row.tag,
        model: row.itemModel.name,
        warrantyEnd: dateOnly(row.warrantyEnd),
        holder: row.currentHolder?.name ?? null,
        ...(expiring ? { daysLeft: elapsedDays(now, row.warrantyEnd!) } : {}),
        openTickets: row._count.maintenanceTicketsByAsset,
      })),
    };
  }

  private async depreciation(
    id: string,
    base: Prisma.AssetWhereInput,
    filters: Filters,
    paging: Paging,
    now: Date,
    cost: boolean,
    allAssets: boolean,
    categories: Awaited<ReturnType<AssetReportsProvider['categories']>>,
  ): Promise<ReportData> {
    const requestedAsOf = calendarDate(filters, 'asOf');
    const year = fiscalYear(filters.financialYear, requestedAsOf ?? now);
    const asOf = requestedAsOf ?? (filters.financialYear ? year.end : now);
    if (filters.financialYear && (asOf < year.start || asOf > year.end)) invalid('asOf', 'must fall inside the selected financial year');
    if (id === 'book-value') {
      if (allAssets && asOf.getTime() === monthEnd(monthIndex(asOf)).getTime()) {
        const frozen = await this.db.monthlyDepreciation.findUnique({ where: { monthEnd: asOf }, select: { payload: true } });
        const assets = jsonRecord(frozen?.payload).assets;
        if (Array.isArray(assets)) {
          const selectedCategory = filters.categoryId;
          const parents = new Map(categories.map(({ id: categoryId, parentId }) => [categoryId, parentId]));
          const eligible = (categoryId: unknown) => typeof categoryId === 'string' && selectedCategory !== undefined && ancestors(categoryId, parents).includes(selectedCategory);
          const rows = assets
            .map(jsonRecord)
            .filter((asset) => !selectedCategory || eligible(asset.categoryId))
            .map((asset) => ({
              tag: cell(asset.tag),
              usefulLifeMonths: cell(asset.usefulLifeMonths),
              monthsElapsed: cell(asset.monthsInService),
              ...(cost
                ? {
                    purchaseCost: decimalField(asset.purchaseCost),
                    salvageValue: decimalField(asset.salvageValue),
                    accumulatedDepreciation: decimalField(asset.accumulated),
                    bookValue: decimalField(asset.bookValue),
                  }
                : {}),
            }))
            .sort((a, b) => String(a.tag).localeCompare(String(b.tag)));
          return page(rows, paging);
        }
      }
      const live: Prisma.AssetWhereInput = { AND: [base, { status: { notIn: [...WRITTEN_OFF_STATUSES] } }] };
      const [rows, total] = await Promise.all([this.db.asset.findMany({ where: live, ...paging, orderBy: ORDER_BY_TAG, include: ASSET_INCLUDE }), this.db.asset.count({ where: live })]);
      return {
        total,
        rows: rows.map((row) => {
          const dep = depreciationOf(row, asOf);
          return {
            tag: row.tag,
            usefulLifeMonths: dep.usefulLifeMonths,
            monthsElapsed: dep.monthsInService,
            ...(cost ? { purchaseCost: money(row.purchaseCost), salvageValue: money(dep.salvageValue), accumulatedDepreciation: money(dep.accumulated), bookValue: money(dep.bookValue) } : {}),
          };
        }),
      };
    }

    const rows = await this.db.asset.findMany({
      where: { AND: [base, { OR: [{ purchaseDate: { gte: year.start, lte: asOf } }, { inServiceDate: { lte: asOf } }] }] },
      include: ASSET_INCLUDE,
    });
    const groups = new Map<string, { row: { month: string; category: string }; spend: Prisma.Decimal; charge: Prisma.Decimal }>();
    for (const asset of rows) {
      if (
        asset.inServiceDate &&
        asset.inServiceDate < year.start &&
        depreciationOf(asset, withDays(year.start, -1)).pastUsefulLife &&
        !(asset.purchaseDate && asset.purchaseDate >= year.start && asset.purchaseDate <= asOf)
      )
        continue;
      for (let index = monthIndex(year.start); index <= monthIndex(asOf); index++) {
        const cutoff = earlier(asOf, monthEnd(index));
        const previous = monthEnd(index - 1);
        const spend = asset.purchaseDate && asset.purchaseDate > previous && asset.purchaseDate <= cutoff ? asset.purchaseCost : new Prisma.Decimal(0);
        const charge = depreciationOf(asset, cutoff).accumulated.minus(depreciationOf(asset, previous).accumulated);
        if (spend.isZero() && charge.isZero()) continue;
        const month = dateOnly(cutoff)!.slice(0, 7);
        const category = asset.itemModel.category;
        const key = month + category.id;
        const group = groups.get(key) ?? { row: { month, category: category.name }, spend: new Prisma.Decimal(0), charge: new Prisma.Decimal(0) };
        group.spend = group.spend.plus(spend);
        group.charge = group.charge.plus(charge);
        groups.set(key, group);
      }
    }
    return page(
      [...groups.values()]
        .map<ReportRow>(({ row, spend, charge }) => ({ ...row, ...(cost ? { purchaseSpend: money(spend), depreciation: money(charge) } : {}) }))
        .sort((a, b) => String(a.month).localeCompare(String(b.month)) || String(a.category).localeCompare(String(b.category))),
      paging,
    );
  }

  private async life(id: string, base: Prisma.AssetWhereInput, filters: Filters, paging: Paging, now: Date, cost: boolean, finance: boolean): Promise<ReportData> {
    const endOfLife = id === 'end-of-life';
    const end = monthEnd(monthIndex(now) + (integer(filters, 'months', 0, 120) ?? 12));
    const near = monthEnd(monthIndex(now) + 12);
    const ageBand = filters.ageBand;
    const where: Prisma.AssetWhereInput = { AND: [base, { inServiceDate: { lte: now } }, ...(endOfLife ? [{ status: { notIn: ['DISPOSED', 'RETIRED', 'LOST'] as AssetStatus[] } }] : [])] };
    const assets = await this.db.asset.findMany({ where, orderBy: ORDER_BY_TAG, include: ASSET_INCLUDE });
    const eligible = assets.flatMap((asset) => {
      const dates = lifeDates(asset, now);
      if (endOfLife && (!dates.end || dates.end > end)) return [];
      const band = !dates.end ? 'NO_USEFUL_LIFE' : dates.end <= now ? 'PAST_USEFUL_LIFE' : dates.end <= near ? 'NEAR_END_OF_LIFE' : 'WITHIN_USEFUL_LIFE';
      if (ageBand && ageBand !== band) return [];
      return [{ asset, dates }];
    });
    const selected = eligible.slice(paging.skip, paging.skip + paging.take);
    const repairs =
      endOfLife && finance && cost && selected.length
        ? await this.db.maintenanceTicket.groupBy({
            by: ['assetId'],
            where: { assetId: { in: selected.map(({ asset }) => asset.id) }, status: { not: 'CANCELLED' } },
            _sum: { partsCost: true, labourCost: true },
          })
        : [];
    const repairByAsset = new Map(repairs.map((repair) => [repair.assetId, (repair._sum.partsCost ?? new Prisma.Decimal(0)).plus(repair._sum.labourCost ?? 0)]));
    return {
      total: eligible.length,
      rows: selected.map(({ asset, dates }) => {
        const row = { tag: asset.tag, ageMonths: dates.ageMonths, usefulLifeEnd: dateOnly(dates.end) };
        if (endOfLife) {
          if (!(finance && cost)) return row;
          const repair = repairByAsset.get(asset.id) ?? new Prisma.Decimal(0);
          const book = depreciationOf(asset, now).bookValue;
          return { ...row, repairCostToDate: money(repair), repairToBookRatio: book.gt(0) ? repair.div(book).toDecimalPlaces(4).toNumber() : null };
        }
        return {
          ...row,
          model: asset.itemModel.name,
          inServiceDate: dateOnly(asset.inServiceDate),
          pastUsefulLife: dates.end !== null && dates.end <= now,
          ...(cost ? { purchaseCost: money(asset.purchaseCost), bookValue: money(depreciationOf(asset, now).bookValue) } : {}),
        };
      }),
    };
  }

  private async idle(base: Prisma.AssetWhereInput, filters: Filters, paging: Paging, now: Date): Promise<ReportData> {
    const threshold = withDays(now, -(integer(filters, 'days', 0, 3650) ?? 90));
    const cutoff = new Date(dateOnly(withDays(threshold, 1)) + 'T00:00:00+05:00');
    const where: Prisma.AssetWhereInput = {
      AND: [
        base,
        {
          currentHolderId: null,
          status: { in: ['IN_STOCK', 'IN_REPAIR'] },
          createdAt: { lt: cutoff },
          assetHistoriesByAsset: { none: { ...MOVEMENT, occurredAt: { gte: cutoff } } },
          assignmentsByAsset: { none: { ...OPEN_ASSIGNMENT, userId: { not: null } } },
          loansByAsset: { none: LIVE_LOAN },
        },
      ],
    };
    const [rows, total] = await Promise.all([
      this.db.asset.findMany({
        where,
        ...paging,
        orderBy: ORDER_BY_TAG,
        select: {
          tag: true,
          status: true,
          createdAt: true,
          location: { select: { name: true } },
          itemModel: { select: { name: true } },
          assetHistoriesByAsset: { where: MOVEMENT, orderBy: [{ occurredAt: 'desc' }, { id: 'asc' }], take: 1, select: { occurredAt: true } },
        },
      }),
      this.db.asset.count({ where }),
    ]);
    return {
      total,
      rows: rows.map((row) => {
        const lastMovement = row.assetHistoriesByAsset[0]?.occurredAt;
        return {
          tag: row.tag,
          model: row.itemModel.name,
          location: row.location?.name ?? null,
          status: row.status,
          lastMovement: lastMovement?.toISOString() ?? null,
          daysIdle: elapsedDays(toDate(localYmd(lastMovement ?? row.createdAt))!, now),
        };
      }),
    };
  }

  private async auditAccuracy(filters: Filters, principal: Principal, scope: Scope, paging: Paging): Promise<ReportData> {
    const audit = uuid(filters, 'auditId');
    const floor = integer(filters, 'floor', -5, 200);
    const floorId = uuid(filters, 'floorId');
    const where: Prisma.AssetAuditWhereInput = {
      id: audit,
      ...scopeWhere(scope, principal.userId, { ownerIdField: 'startedById', ownerRelation: 'startedBy' }),
      ...(floor !== undefined || floorId ? { location: await this.locationFilter({ type: 'FLOOR', floorNumber: floor, id: floorId }) } : {}),
    };
    const [rows, total] = await Promise.all([
      this.db.assetAudit.findMany({ where, ...paging, orderBy: [{ startedAt: 'desc' }, { id: 'asc' }], include: { location: { select: { name: true } } } }),
      this.db.assetAudit.count({ where }),
    ]);
    const scans = await this.db.assetAuditScan.groupBy({
      by: ['assetAuditId', 'result'],
      where: { assetAuditId: { in: rows.map((row) => row.id) }, result: { in: ['WRONG_PLACE', 'UNREGISTERED'] } },
      _count: { _all: true },
    });
    const scanCounts = new Map(scans.map((scan) => [scan.assetAuditId + scan.result, scan._count._all]));
    return {
      total,
      rows: rows.map((row) => ({
        session: row.id,
        location: row.location.name,
        counted: row.countedCount,
        foundRight: row.foundCount,
        missing: Math.max(0, row.expectedCount - row.foundCount),
        wrongPlace: scanCounts.get(row.id + 'WRONG_PLACE') ?? 0,
        unregistered: scanCounts.get(row.id + 'UNREGISTERED') ?? 0,
        accuracyPercent: (row.accuracyPercent ?? accuracyPercent(row.foundCount, row.countedCount))?.toNumber() ?? null,
      })),
    };
  }

  private async teamEquipment(principal: Principal, scope: Scope, paging: Paging): Promise<ReportData> {
    const assets = requireScope(principal, 'assets.read');
    const employee = requireScope(principal, 'employees.read');
    const where: Prisma.UserWhereInput = {
      AND: [
        scopeWhere(scope, principal.userId, { ownerIdField: 'id' }),
        scopeWhere(employee, principal.userId, { ownerIdField: 'id' }),
        scopeWhere(assets, principal.userId, { ownerIdField: 'id' }),
        { managerId: scope === 'ALL' && principal.roleCodes?.includes('SUPER_ADMIN') ? { not: null } : principal.userId },
      ],
    };
    const [rows, total] = await Promise.all([
      this.db.user.findMany({
        where,
        ...paging,
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        select: {
          name: true,
          assetsByCurrentHolder: { select: { id: true } },
          assignmentsByUser: { where: OPEN_ASSIGNMENT, select: { assetId: true } },
          loansByBorrower: { where: LIVE_LOAN, select: { assetId: true } },
          _count: { select: { licenseSeatsByUser: { where: { revokedAt: null } } } },
        },
      }),
      this.db.user.count({ where }),
    ]);
    return {
      total,
      rows: rows.map((row) => ({
        directReport: row.name,
        itemsHeld: new Set([...row.assetsByCurrentHolder.map((asset) => asset.id), ...row.assignmentsByUser.map((asset) => asset.assetId), ...row.loansByBorrower.map((asset) => asset.assetId)]).size,
        seatsHeld: row._count.licenseSeatsByUser,
      })),
    };
  }

  private async holdings(filters: Filters, principal: Principal, scope: Scope, paging: Paging, cost: boolean): Promise<ReportData> {
    const id = uuid(filters, 'userId') ?? invalid('userId', 'is required');
    const assetScope = requireScope(principal, 'assets.read');
    const employeeScope = requireScope(principal, 'employees.read');
    const person = await this.db.user.findFirst({
      where: {
        AND: [
          { id },
          scopeWhere(scope, principal.userId, { ownerIdField: 'id' }),
          scopeWhere(assetScope, principal.userId, { ownerIdField: 'id' }),
          scopeWhere(employeeScope, principal.userId, { ownerIdField: 'id' }),
        ],
      },
      select: { id: true, name: true },
    });
    if (!person) throw ApiError.notFound('Person');

    const assetSelect = { id: true, tag: true, condition: true, purchaseCost: cost, itemModel: { select: { name: true } } } as const;
    const [items, loans, seats] = await Promise.all([
      this.db.asset.findMany({
        where: { OR: [{ currentHolderId: id, loansByAsset: { none: { ...LIVE_LOAN, borrowerId: id } } }, { assignmentsByAsset: { some: { ...OPEN_ASSIGNMENT, userId: id } } }] },
        select: {
          ...assetSelect,
          statusChangedAt: true,
          assignmentsByAsset: {
            where: { ...OPEN_ASSIGNMENT, userId: id },
            select: { assignedAt: true },
            orderBy: [{ assignedAt: 'desc' }, { id: 'asc' }],
            take: 1,
          },
        },
        orderBy: ORDER_BY_TAG,
      }),
      this.db.loan.findMany({
        where: { ...LIVE_LOAN, borrowerId: id },
        select: { loanedAt: true, asset: { select: assetSelect } },
        orderBy: [{ asset: { tag: 'asc' } }, { id: 'asc' }],
      }),
      this.db.licenseSeat.findMany({
        where: { userId: id, revokedAt: null },
        select: { assignedAt: true, license: { select: { name: true } } },
        orderBy: [{ license: { name: 'asc' } }, { assignedAt: 'asc' }, { id: 'asc' }],
      }),
    ]);

    const assetRow = (asset: (typeof loans)[number]['asset'], kind: string, date: Date): ReportRow => ({
      person: person.name,
      kind,
      tag: asset.tag,
      model: asset.itemModel.name,
      condition: asset.condition,
      date: date.toISOString(),
      ...(cost ? { cost: money(asset.purchaseCost) } : {}),
    });
    const rows = [
      ...items.map((item) => assetRow(item, 'Asset', item.assignmentsByAsset[0]?.assignedAt ?? item.statusChangedAt)),
      ...loans.map((loan) => assetRow(loan.asset, 'Loan', loan.loanedAt)),
      ...seats.map((seat) => ({ person: person.name, kind: 'License seat', model: seat.license.name, date: seat.assignedAt.toISOString() })),
    ];
    return page(rows.length ? rows : [{ person: person.name }], paging);
  }

  private async yearEnd(filters: Filters, scope: Scope, paging: Paging, cost: boolean, now: Date): Promise<ReportData> {
    if (scope !== 'ALL') throw ApiError.forbidden('This report requires all-asset visibility');
    if (!filters.financialYear) invalid('financialYear', 'is required');
    const year = fiscalYear(filters.financialYear, now);
    const snapshot = await this.db.yearEndSnapshot.findUnique({ where: { fiscalYearStart: year.start } });
    if (!snapshot) return { rows: [], total: 0 };
    const payload = jsonRecord(snapshot.payload);
    return page(
      [
        {
          financialYear: year.label,
          registerCount: snapshot.assetCount,
          sha256: snapshot.sha256,
          ...(cost
            ? {
                totalCost: money(snapshot.totalCost),
                accumulatedDepreciation: decimalField(payload.accumulatedDepreciation) ?? money(snapshot.totalCost.minus(snapshot.totalBookValue)),
                bookValue: money(snapshot.totalBookValue),
                stockValue: decimalField(payload.stockValue),
              }
            : {}),
        },
      ],
      paging,
    );
  }
}
