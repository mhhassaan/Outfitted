import { Inject, Injectable } from '@nestjs/common';
import { AssetCondition, AssetStatus, Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { AuditAction } from '../audit/audit-actions';
import { requireScope } from '../auth/scope';
import { ApiError } from '../common/api-error';
import { ClockService } from '../common/clock.service';
import { Page, parseFilters, parsePagination, parseSort, toPage } from '../common/pagination';
import type { Principal } from '../common/permissions';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { AssetLifecycle } from './asset-lifecycle.service';
import { AssetPerm, canReadCost } from './asset-permissions';
import { assertCanManageCategory, assetScopeWhere } from './asset-scope';
import { allowedTargets, assertTransition } from './asset-transitions';
import { ASSET_INCLUDE, AssetRow, dateOnly, depreciationOf, snapshot, toAssetView, toDate, today } from './asset-view';
import type { BulkMoveBody, BulkStatusBody, CreateAssetBody, MoveBody, ReceiveBody, StatusBody, UpdateAssetBody } from './assets.dto';
import type { FlatQuery } from './flat-query';
import { depreciationSchedule, money, monthsInService, round2 } from './depreciation';
import { CUSTOM_FIELDS_VALIDATOR, CustomFieldsValidator, TAG_ALLOCATOR, TagAllocator } from './ports';

const LIST_FILTERS = [
  'status',
  'categoryId',
  'itemModelId',
  'condition',
  'locationId',
  'holderId',
  'departmentId',
  'floor',
  'warrantyEndBefore',
  'warrantyEndingWithinDays',
  'needsLabel',
  'isLoanPool',
  'disposalPending',
  'createdFrom',
  'createdTo',
] as const;
const SORT_FIELDS = ['tag', 'status', 'condition', 'purchaseDate', 'warrantyEnd', 'model', 'location', 'statusChangedAt', 'createdAt', 'updatedAt'] as const;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MOVABLE: readonly AssetStatus[] = ['IN_STOCK', 'IN_REPAIR', 'LOST'];
const TIMELINE_TYPES = ['history', 'assignment', 'transfer', 'loan', 'ticket', 'audit'] as const;

export interface BulkFailure {
  id: string;
  tag: string | null;
  code: string;
  message: string;
  details?: Record<string, unknown>;
}

/** Everything create needs after the checks (the CSV importer validates with this and creates with it). */
export interface PreparedAsset {
  model: { id: string; categoryId: string; isSerialised: boolean; categoryName: string; prefix: string; poolEligible: boolean };
  status: 'ORDERED' | 'IN_STOCK';
  data: {
    serial: string | null;
    condition: AssetCondition;
    locationId: string;
    purchaseDate: Date | null;
    purchaseCost: Prisma.Decimal;
    currency: string;
    vendorId: string | null;
    invoiceRef: string | null;
    warrantyEnd: Date | null;
    salvageValue: Prisma.Decimal;
    usefulLifeMonthsOverride: number | null;
    taxAmount: Prisma.Decimal;
    inServiceDate: Date | null;
    isLoanPool: boolean;
    notes: string | null;
    customFields: Record<string, unknown>;
  };
}

/** The asset register: create, read, list, update, status, move, bulk actions, timeline, depreciation (SRS 3.4). */
@Injectable()
export class AssetsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly life: AssetLifecycle,
    private readonly clock: ClockService,
    private readonly settings: SettingsService,
    @Inject(TAG_ALLOCATOR) private readonly tags: TagAllocator,
    @Inject(CUSTOM_FIELDS_VALIDATOR) private readonly customFields: CustomFieldsValidator,
  ) {}

  private get db() {
    return this.prisma.client;
  }

  // ---- read ------------------------------------------------------------------------------------------------------

  async list(q: FlatQuery, principal: Principal): Promise<Page<Record<string, unknown>>> {
    const { where, orderBy, cost, now, paging } = await this.listQuery(q, principal);
    const [total, rows] = await Promise.all([this.db.asset.count({ where }), this.db.asset.findMany({ where, include: ASSET_INCLUDE, orderBy, skip: paging.skip, take: paging.take })]);
    return toPage(
      rows.map((r) => toAssetView(r, { cost, now })),
      total,
      paging,
    );
  }

  /** Every asset matching the list filters, inside scope, for the CSV export (at most `limit` + 1 rows so the caller can refuse a long one). */
  async exportRows(q: FlatQuery, principal: Principal, limit: number): Promise<{ rows: Record<string, unknown>[]; cost: boolean }> {
    const { where, orderBy, cost, now } = await this.listQuery(q, principal);
    const rows = await this.db.asset.findMany({ where, include: ASSET_INCLUDE, orderBy, take: limit + 1 });
    return { rows: rows.map((r) => toAssetView(r, { cost, now })), cost };
  }

  /** The where and order of the list query (search, filters, scope, sort), shared by the list and the export. */
  private async listQuery(q: FlatQuery, principal: Principal) {
    const scope = requireScope(principal, AssetPerm.READ);
    const cost = canReadCost(principal.permissions);
    const paging = parsePagination(q);
    const sortFields = cost ? [...SORT_FIELDS, 'purchaseCost'] : [...SORT_FIELDS];
    const sort = parseSort(q.sort, sortFields, [{ field: 'tag', direction: 'asc' }]);
    const f = parseFilters(q as unknown as Record<string, unknown>, LIST_FILTERS);
    const and: Prisma.AssetWhereInput[] = [assetScopeWhere(scope, principal.userId)];
    const now = this.clock.now();

    if (q.q) {
      const t = q.q.trim();
      and.push({
        OR: [
          { tag: { contains: t, mode: 'insensitive' } },
          { serial: { contains: t, mode: 'insensitive' } },
          {
            itemModel: { is: { OR: [{ name: { contains: t, mode: 'insensitive' } }, { manufacturer: { contains: t, mode: 'insensitive' } }, { modelNumber: { contains: t, mode: 'insensitive' } }] } },
          },
        ],
      });
    }
    const enums = (key: string, allowed: readonly string[]) => {
      const bad = (f[key] ?? []).filter((v) => !allowed.includes(v));
      if (bad.length) throw new ApiError('INVALID_FILTER', `Bad value for filter[${key}]`, { field: `filter[${key}]`, allowed: [...allowed] });
      return f[key] ?? [];
    };
    const uuids = (key: string) => {
      const v = f[key] ?? [];
      if (v.some((x) => !/^[0-9a-f-]{36}$/i.test(x))) throw new ApiError('INVALID_FILTER', `filter[${key}] needs ids`, { field: `filter[${key}]` });
      return v;
    };
    const bool = (key: string): boolean | undefined => {
      const v = f[key]?.[0];
      if (v === undefined) return undefined;
      if (v !== 'true' && v !== 'false') throw new ApiError('INVALID_FILTER', `filter[${key}] must be true or false`, { field: `filter[${key}]` });
      return v === 'true';
    };
    const date = (key: string): Date | undefined => {
      const v = f[key]?.[0];
      if (v === undefined) return undefined;
      if (!DATE_RE.test(v) || Number.isNaN(Date.parse(v))) throw new ApiError('INVALID_FILTER', `filter[${key}] must be YYYY-MM-DD`, { field: `filter[${key}]` });
      return toDate(v) as Date;
    };

    if (f.status) and.push({ status: { in: enums('status', ['ORDERED', 'IN_STOCK', 'ASSIGNED', 'ON_LOAN', 'IN_REPAIR', 'LOST', 'RETIRED', 'DISPOSED']) as AssetStatus[] } });
    if (f.condition) and.push({ condition: { in: enums('condition', ['NEW', 'GOOD', 'FAIR', 'DAMAGED', 'MISSING_PARTS']) as AssetCondition[] } });
    if (f.itemModelId) and.push({ itemModelId: { in: uuids('itemModelId') } });
    if (f.holderId) and.push({ currentHolderId: { in: uuids('holderId') } });
    if (f.departmentId) and.push({ currentHolder: { is: { departmentId: { in: uuids('departmentId') } } } });
    if (f.categoryId) and.push({ itemModel: { is: { categoryId: { in: await this.categoryTree(uuids('categoryId')) } } } });
    if (f.locationId) {
      const locs = await this.db.location.findMany({ where: { id: { in: uuids('locationId') } }, select: { id: true, path: true } });
      and.push({ OR: locs.flatMap((l) => [{ locationId: l.id }, { location: { is: { path: { startsWith: `${l.path}/` } } } }]) });
      if (locs.length === 0) and.push({ id: { in: [] } });
    }
    if (f.floor) {
      const nums = f.floor.map(Number);
      if (nums.some((n) => !Number.isInteger(n))) throw new ApiError('INVALID_FILTER', 'filter[floor] must be a floor number', { field: 'filter[floor]' });
      and.push({ location: { is: { floorNumber: { in: nums } } } });
    }
    const before = date('warrantyEndBefore');
    if (before) and.push({ warrantyEnd: { lte: before } });
    if (f.warrantyEndingWithinDays) {
      const days = Number(f.warrantyEndingWithinDays[0]);
      if (!Number.isInteger(days) || days < 0 || days > 3650) throw new ApiError('INVALID_FILTER', 'filter[warrantyEndingWithinDays] must be 0 to 3650', { field: 'filter[warrantyEndingWithinDays]' });
      const start = today(now);
      and.push({ warrantyEnd: { gte: start, lte: new Date(start.getTime() + days * 86_400_000) } });
    }
    const needs = bool('needsLabel');
    if (needs !== undefined) and.push({ labelPrintedAt: needs ? null : { not: null } });
    const pool = bool('isLoanPool');
    if (pool !== undefined) and.push({ isLoanPool: pool });
    const pending = bool('disposalPending');
    if (pending !== undefined) and.push({ disposalPending: pending });
    const from = date('createdFrom');
    if (from) and.push({ createdAt: { gte: from } });
    const to = date('createdTo');
    if (to) and.push({ createdAt: { lt: new Date(to.getTime() + 86_400_000) } });
    if (q.customFields) {
      for (const [key, raw] of Object.entries(q.customFields)) {
        if (!/^[A-Za-z0-9_]{1,40}$/.test(key) || typeof raw !== 'string') throw new ApiError('INVALID_FILTER', `Bad custom field filter ${key}`, { field: `customFields[${key}]` });
        const options: Prisma.AssetWhereInput[] = [{ customFields: { path: [key], equals: raw } }];
        if (raw.trim() !== '' && !Number.isNaN(Number(raw))) options.push({ customFields: { path: [key], equals: Number(raw) } });
        if (raw === 'true' || raw === 'false') options.push({ customFields: { path: [key], equals: raw === 'true' } });
        and.push({ OR: options });
      }
    }

    const orderBy = sort.map((s) => {
      switch (s.field) {
        case 'model':
          return { itemModel: { name: s.direction } };
        case 'location':
          return { location: { name: s.direction } };
        default:
          return { [s.field]: s.direction };
      }
    }) as Prisma.AssetOrderByWithRelationInput[];
    orderBy.push({ id: 'asc' });
    const where: Prisma.AssetWhereInput = { AND: and };
    return { where, orderBy, cost, now, paging };
  }

  /** One asset inside the caller's scope; outside it the answer is 404 (NFR-SEC-11). */
  async get(id: string, principal: Principal): Promise<Record<string, unknown>> {
    return this.view(await this.scoped({ id }, principal), principal, true);
  }

  async getByTag(tag: string, principal: Principal): Promise<Record<string, unknown>> {
    return this.view(await this.scoped({ tag: tag.trim().toUpperCase() }, principal), principal, true);
  }

  /** The asset row if it is inside the caller's assets.read scope, else 404. */
  async scoped(where: Prisma.AssetWhereInput, principal: Principal): Promise<AssetRow> {
    const scope = requireScope(principal, AssetPerm.READ);
    const row = await this.db.asset.findFirst({ where: { AND: [where, assetScopeWhere(scope, principal.userId)] }, include: ASSET_INCLUDE });
    if (!row) throw ApiError.notFound('Asset');
    return row;
  }

  async view(row: AssetRow, principal: Principal, detail = false): Promise<Record<string, unknown>> {
    const cost = canReadCost(principal.permissions);
    let repair: { totalRepairCost: Prisma.Decimal; ratio: number } | undefined;
    if (detail) {
      const agg = await this.db.maintenanceTicket.aggregate({ where: { assetId: row.id, status: { not: 'CANCELLED' } }, _sum: { partsCost: true, labourCost: true } });
      const ratio = await this.settings.get<number>('repair.replaceRatio', { categoryId: row.itemModel.categoryId });
      repair = { totalRepairCost: (agg._sum.partsCost ?? new Prisma.Decimal(0)).plus(agg._sum.labourCost ?? new Prisma.Decimal(0)), ratio };
    }
    return toAssetView(row, { cost, now: this.clock.now(), repair });
  }

  /** The category and every category below it (a parent category filter includes its leaves). */
  private async categoryTree(ids: string[]): Promise<string[]> {
    const all = await this.db.category.findMany({ select: { id: true, parentId: true } });
    const out = new Set(ids);
    let grew = true;
    while (grew) {
      grew = false;
      for (const c of all) {
        if (c.parentId && out.has(c.parentId) && !out.has(c.id)) {
          out.add(c.id);
          grew = true;
        }
      }
    }
    return [...out];
  }

  // ---- create ----------------------------------------------------------------------------------------------------

  /** All the checks of FR-AST-001 to 004 and the validation table, without writing. The CSV dry run uses it too. */
  async prepareCreate(dto: CreateAssetBody, principal: Principal | null): Promise<PreparedAsset> {
    const errs: { field: string; message: string }[] = [];
    const model = await this.db.itemModel.findUnique({ where: { id: dto.itemModelId }, include: { category: { include: { parent: { select: { usefulLifeMonths: true } } } } } });
    if (!model || model.archivedAt) throw ApiError.validation([{ field: 'itemModelId', message: 'item model not found or archived' }]);
    const cat = model.category;
    if (cat.kind !== 'ASSET' || !cat.tagPrefix) throw ApiError.validation([{ field: 'itemModelId', message: 'the item model is not in an asset category' }]);
    if (principal) {
      assertCanManageCategory(principal, await this.life.managingRole(cat.id), cat.name);
    }
    const now = this.clock.now();
    const status = dto.status ?? 'IN_STOCK';
    if (model.isSerialised && !dto.serial) errs.push({ field: 'serial', message: 'serial is required for a serialised item model' });
    const purchaseDate = toDate(dto.purchaseDate);
    if (purchaseDate && purchaseDate > today(now)) errs.push({ field: 'purchaseDate', message: 'purchase date cannot be in the future' });
    const warrantyEnd = toDate(dto.warrantyEnd);
    if (warrantyEnd && purchaseDate && warrantyEnd < purchaseDate) errs.push({ field: 'warrantyEnd', message: 'warranty end must be on or after the purchase date' });
    let inService = toDate(dto.inServiceDate);
    if (inService && purchaseDate && inService < purchaseDate) errs.push({ field: 'inServiceDate', message: 'in-service date must be on or after the purchase date' });
    // BR-120: with no assignment yet the received date is the in-service date. An ORDERED asset is not in service (BR-124).
    if (!inService && status === 'IN_STOCK') inService = purchaseDate ?? today(now);
    if (inService && status === 'ORDERED') errs.push({ field: 'inServiceDate', message: 'an ORDERED asset is not in service yet' });
    const cost = round2(dto.purchaseCost ?? 0);
    const salvage = dto.salvageValue !== undefined ? round2(dto.salvageValue) : round2(cost.times(cat.salvagePercent).div(100));
    if (salvage.gt(cost)) errs.push({ field: 'salvageValue', message: 'salvage value cannot be above the purchase cost' });
    if (dto.isLoanPool) {
      if (!cat.isLoanPoolEligible) errs.push({ field: 'isLoanPool', message: 'the category is not eligible for the loan pool' });
      if (principal && !principal.permissions.has('loans.manage')) throw ApiError.forbidden('Missing permission', { required: ['loans.manage'] });
    }
    if (dto.vendorId && !(await this.db.vendor.findUnique({ where: { id: dto.vendorId }, select: { id: true } }))) errs.push({ field: 'vendorId', message: 'vendor not found' });
    await this.life.activeLocation(dto.locationId).catch((e: unknown) => {
      if (e instanceof ApiError) errs.push(...((e.details.fields as { field: string; message: string }[]) ?? []));
      else throw e;
    });
    if (errs.length) throw ApiError.validation(errs);
    const customFields = await this.customFields.validate(cat.id, dto.customFields);
    return {
      model: { id: model.id, categoryId: cat.id, isSerialised: model.isSerialised, categoryName: cat.name, prefix: cat.tagPrefix, poolEligible: cat.isLoanPoolEligible },
      status,
      data: {
        serial: dto.serial ?? null,
        condition: dto.condition ?? 'NEW',
        locationId: dto.locationId,
        purchaseDate,
        purchaseCost: cost,
        currency: dto.currency ?? model.currency,
        vendorId: dto.vendorId ?? null,
        invoiceRef: dto.invoiceRef ?? null,
        warrantyEnd,
        salvageValue: salvage,
        usefulLifeMonthsOverride: dto.usefulLifeMonthsOverride ?? null,
        taxAmount: round2(dto.taxAmount ?? 0),
        inServiceDate: inService,
        isLoanPool: dto.isLoanPool ?? false,
        notes: dto.notes ?? null,
        customFields,
      },
    };
  }

  async create(dto: CreateAssetBody, principal: Principal, extra: { importBatchId?: string } = {}): Promise<Record<string, unknown>> {
    const prepared = await this.prepareCreate(dto, principal);
    const row = await this.prisma.runInTx(() => this.persist(prepared, this.life.actorId(principal), extra.importBatchId));
    return this.view(row, principal, true);
  }

  /** Insert, CREATED history row and asset.create audit row of a prepared asset. Call inside runInTx. */
  async persist(prepared: PreparedAsset, actorId: string | null, importBatchId?: string): Promise<AssetRow> {
    const id = await this.insertAsset(prepared);
    const created = await this.life.load(id);
    await this.life.history(
      { assetId: id, eventType: 'CREATED', toStatus: prepared.status, toLocationId: prepared.data.locationId, toCondition: prepared.data.condition, reason: importBatchId ? 'Imported' : 'Registered' },
      actorId,
    );
    await this.life.audit.record({
      action: AuditAction.ASSET_CREATE,
      entityType: 'asset',
      entityId: id,
      after: { tag: created.tag, status: created.status, itemModelId: created.itemModelId, locationId: created.locationId, ...snapshot(created), ...(importBatchId ? { importBatchId } : {}) },
    });
    return created;
  }

  /**
   * Inserts the asset with `ON CONFLICT DO NOTHING RETURNING`, so a duplicate serial is read back as the existing
   * tag with a SELECT and not by touching an aborted transaction (FR-AST-003, FR-AUD-040). Runs in the caller's transaction.
   */
  async insertAsset(p: PreparedAsset): Promise<string> {
    const [tag] = await this.tags.allocate(p.model.prefix);
    const d = p.data;
    const cf = JSON.stringify(d.customFields);
    const rows = await this.db.$queryRaw<{ id: string }[]>`
      INSERT INTO assets (tag, serial, item_model_id, status, condition, location_id, is_loan_pool, purchase_date, purchase_cost, tax_amount, currency,
                          vendor_id, invoice_ref, warranty_end, in_service_date, salvage_value, useful_life_months_override, status_changed_at,
                          notes, custom_fields, version, created_at, updated_at)
      VALUES (${tag}, ${d.serial}, ${p.model.id}::uuid, ${p.status}::asset_status, ${d.condition}::asset_condition, ${d.locationId}::uuid, ${d.isLoanPool},
              ${d.purchaseDate}::date, ${d.purchaseCost.toFixed(2)}::numeric, ${d.taxAmount.toFixed(2)}::numeric, ${d.currency}, ${d.vendorId}::uuid, ${d.invoiceRef},
              ${d.warrantyEnd}::date, ${d.inServiceDate}::date, ${d.salvageValue.toFixed(2)}::numeric, ${d.usefulLifeMonthsOverride}::int, now(),
              ${d.notes}, ${cf}::jsonb, 1, now(), now())
      ON CONFLICT (item_model_id, serial) WHERE serial IS NOT NULL DO NOTHING
      RETURNING id::text AS id`;
    if (rows.length === 0) {
      const dup = await this.db.asset.findFirst({ where: { itemModelId: p.model.id, serial: d.serial }, select: { tag: true, id: true } });
      throw ApiError.conflict(`Serial ${d.serial} already exists for this item model on asset ${dup?.tag ?? '?'}`, {
        field: 'serial',
        existingTag: dup?.tag ?? null,
        existingAssetId: dup?.id ?? null,
      });
    }
    return rows[0].id;
  }

  // ---- update ----------------------------------------------------------------------------------------------------

  async update(id: string, dto: UpdateAssetBody, principal: Principal, ifMatch?: number): Promise<Record<string, unknown>> {
    const given = (Object.keys(dto) as (keyof UpdateAssetBody)[]).filter((k) => dto[k] !== undefined && k !== 'reason');
    const costFields = ['purchaseCost', 'taxAmount', 'salvageValue', 'currency'] as const;
    const touchesCost = costFields.some((k) => dto[k] !== undefined);
    if (touchesCost && !canReadCost(principal.permissions)) throw ApiError.forbidden('Cost fields need assets.cost.read', { required: [AssetPerm.COST_READ] });
    const updated = await this.prisma.runInTx(async () => {
      const cur = await this.life.lock(id);
      await this.life.assertCategoryAllowed(principal, cur);
      if (ifMatch !== undefined && ifMatch !== cur.version) throw ApiError.conflict('The asset was changed by someone else; reload and retry', { currentVersion: cur.version, ifMatch });
      if (cur.status === 'DISPOSED') throw ApiError.businessRule('BR-115', 'A disposed asset is read-only');
      const now = this.clock.now();
      const data: Prisma.AssetUncheckedUpdateInput = {};
      const changed = new Set<string>();
      const set = <K extends keyof Prisma.AssetUncheckedUpdateInput>(key: K, v: Prisma.AssetUncheckedUpdateInput[K], same: boolean) => {
        if (!same) {
          data[key] = v;
          changed.add(key as string);
        }
      };
      const errs: { field: string; message: string }[] = [];
      const needReason = (what: string) => {
        if (!dto.reason || dto.reason.trim().length < 10) errs.push({ field: 'reason', message: `reason is required (10 to 1,000 characters) when ${what} changes` });
      };

      if (dto.serial !== undefined) {
        const next = dto.serial;
        if (next === null && cur.itemModel.isSerialised) errs.push({ field: 'serial', message: 'a serialised item model needs a serial' });
        else if (next !== cur.serial) {
          if (next) {
            const dup = await this.db.asset.findFirst({ where: { itemModelId: cur.itemModelId, serial: next, NOT: { id } }, select: { tag: true } });
            if (dup) throw ApiError.conflict(`Serial ${next} already exists for this item model on asset ${dup.tag}`, { field: 'serial', existingTag: dup.tag });
          }
          set('serial', next, false);
        }
      }
      if (dto.condition !== undefined) {
        if (dto.condition !== cur.condition) needReason('the condition');
        set('condition', dto.condition, dto.condition === cur.condition);
      }
      const purchaseDate = dto.purchaseDate === undefined ? cur.purchaseDate : toDate(dto.purchaseDate);
      if (dto.purchaseDate !== undefined) {
        if (purchaseDate && purchaseDate > today(now)) errs.push({ field: 'purchaseDate', message: 'purchase date cannot be in the future' });
        set('purchaseDate', purchaseDate, dateOnly(purchaseDate) === dateOnly(cur.purchaseDate));
      }
      const warrantyEnd = dto.warrantyEnd === undefined ? cur.warrantyEnd : toDate(dto.warrantyEnd);
      if (dto.warrantyEnd !== undefined) set('warrantyEnd', warrantyEnd, dateOnly(warrantyEnd) === dateOnly(cur.warrantyEnd));
      if (warrantyEnd && purchaseDate && warrantyEnd < purchaseDate) errs.push({ field: 'warrantyEnd', message: 'warranty end must be on or after the purchase date' });
      const inService = dto.inServiceDate === undefined ? cur.inServiceDate : toDate(dto.inServiceDate);
      if (dto.inServiceDate !== undefined) {
        if (cur.status === 'ORDERED' && inService) errs.push({ field: 'inServiceDate', message: 'an ORDERED asset is not in service yet' });
        set('inServiceDate', inService, dateOnly(inService) === dateOnly(cur.inServiceDate));
      }
      if (inService && purchaseDate && inService < purchaseDate) errs.push({ field: 'inServiceDate', message: 'in-service date must be on or after the purchase date' });
      const cost = dto.purchaseCost !== undefined ? round2(dto.purchaseCost) : cur.purchaseCost;
      const salvage = dto.salvageValue !== undefined ? round2(dto.salvageValue) : cur.salvageValue;
      if (dto.purchaseCost !== undefined) set('purchaseCost', cost, cost.equals(cur.purchaseCost));
      if (dto.salvageValue !== undefined) set('salvageValue', salvage, salvage.equals(cur.salvageValue));
      if (dto.taxAmount !== undefined) set('taxAmount', round2(dto.taxAmount), round2(dto.taxAmount).equals(cur.taxAmount));
      if (salvage.gt(cost)) errs.push({ field: 'salvageValue', message: 'salvage value cannot be above the purchase cost' });
      if (dto.currency !== undefined) set('currency', dto.currency, dto.currency === cur.currency);
      if (dto.vendorId !== undefined) {
        if (dto.vendorId && !(await this.db.vendor.findUnique({ where: { id: dto.vendorId }, select: { id: true } }))) errs.push({ field: 'vendorId', message: 'vendor not found' });
        set('vendorId', dto.vendorId, dto.vendorId === cur.vendorId);
      }
      if (dto.invoiceRef !== undefined) set('invoiceRef', dto.invoiceRef, dto.invoiceRef === cur.invoiceRef);
      if (dto.notes !== undefined) set('notes', dto.notes, dto.notes === cur.notes);
      if (dto.usefulLifeMonthsOverride !== undefined) {
        if (dto.usefulLifeMonthsOverride !== cur.usefulLifeMonthsOverride) needReason('the useful life');
        set('usefulLifeMonthsOverride', dto.usefulLifeMonthsOverride, dto.usefulLifeMonthsOverride === cur.usefulLifeMonthsOverride);
      }
      if (dto.isLoanPool !== undefined && dto.isLoanPool !== cur.isLoanPool) {
        if (!principal.permissions.has('loans.manage')) throw ApiError.forbidden('Missing permission', { required: ['loans.manage'] });
        if (dto.isLoanPool && !cur.itemModel.category.isLoanPoolEligible) errs.push({ field: 'isLoanPool', message: 'the category is not eligible for the loan pool' });
        if (dto.isLoanPool && cur.status !== 'IN_STOCK') errs.push({ field: 'isLoanPool', message: 'only an asset that is IN_STOCK can join the pool' });
        needReason('the pool flag');
        set('isLoanPool', dto.isLoanPool, false);
      }
      if (dto.customFields !== undefined) {
        const clean = await this.customFields.validate(cur.itemModel.categoryId, dto.customFields, { partial: true });
        const merged = { ...((cur.customFields ?? {}) as Record<string, unknown>), ...clean };
        for (const [k, v] of Object.entries(dto.customFields)) if (v === null || v === '') delete merged[k];
        set('customFields', merged as Prisma.InputJsonValue, JSON.stringify(merged) === JSON.stringify(cur.customFields));
      }

      // BR-126: purchase cost and in-service date lock after one full month of depreciation; Finance only, with a reason.
      const lockedTouched = changed.has('purchaseCost') || changed.has('inServiceDate');
      const locked = monthsInService(cur.inServiceDate, now) >= 1 && cur.status !== 'ORDERED';
      if (lockedTouched && locked) {
        if (!principal.permissions.has(AssetPerm.REPORTS_FINANCE)) {
          throw ApiError.forbidden('Purchase cost and in-service date are locked after one month of depreciation; only Finance can change them', {
            fields: ['purchaseCost', 'inServiceDate'].filter((f) => changed.has(f)),
          });
        }
        needReason('a locked field');
      }
      if (errs.length) throw ApiError.validation(errs);
      if (changed.size === 0 && given.length === 0) return cur;
      if (changed.size === 0) return cur;

      data.version = { increment: 1 };
      await this.db.asset.update({ where: { id }, data });
      const after = await this.life.load(id);
      if (changed.has('condition')) {
        await this.life.history({ assetId: id, eventType: 'CONDITION_CHANGE', fromCondition: cur.condition, toCondition: after.condition, reason: dto.reason }, this.life.actorId(principal));
      }
      const before = snapshot(cur);
      const next = snapshot(after);
      const pick = (src: Record<string, unknown>, keys: Iterable<string>) => Object.fromEntries([...keys].filter((k) => k in src).map((k) => [k, src[k]]));
      const moneyKeys = ['purchaseCost', 'taxAmount', 'salvageValue', 'currency', 'inServiceDate'].filter((k) => changed.has(k));
      const conditionKeys = changed.has('condition') ? ['condition'] : [];
      const rest = [...changed].filter((k) => !moneyKeys.includes(k) && !conditionKeys.includes(k));
      // One row per kind of change so each carries the right catalogue action and reason rule.
      if (rest.length || (!moneyKeys.length && !conditionKeys.length)) {
        await this.life.audit.record({ action: AuditAction.ASSET_UPDATE, entityType: 'asset', entityId: id, reason: dto.reason, before: pick(before, rest), after: pick(next, rest) });
      }
      if (moneyKeys.length) {
        await this.life.audit.record({ action: AuditAction.ASSET_COST_UPDATE, entityType: 'asset', entityId: id, reason: dto.reason, before: pick(before, moneyKeys), after: pick(next, moneyKeys) });
      }
      if (conditionKeys.length) {
        await this.life.audit.record({
          action: AuditAction.ASSET_CORRECTION,
          entityType: 'asset',
          entityId: id,
          reason: dto.reason,
          before: pick(before, conditionKeys),
          after: pick(next, conditionKeys),
        });
      }
      return after;
    });
    return this.view(updated, principal, true);
  }

  // ---- status ----------------------------------------------------------------------------------------------------

  /**
   * Hand-made status changes of FR-AST-006: lost (from IN_STOCK, ASSIGNED, ON_LOAN), found (LOST to IN_STOCK) and
   * receive (ORDERED to IN_STOCK). Everything else belongs to assignment, loan, ticket and disposal flows.
   */
  async changeStatus(id: string, dto: StatusBody, principal: Principal, ifMatch?: number): Promise<Record<string, unknown>> {
    const row = await this.prisma.runInTx(async () => {
      const cur = await this.life.lock(id);
      await this.life.assertCategoryAllowed(principal, cur);
      if (ifMatch !== undefined && ifMatch !== cur.version) throw ApiError.conflict('The asset was changed by someone else; reload and retry', { currentVersion: cur.version, ifMatch });
      return this.applyManual(cur, dto.toStatus, dto.reason, principal, dto);
    });
    return this.view(row, principal, true);
  }

  async receive(id: string, dto: ReceiveBody, principal: Principal): Promise<Record<string, unknown>> {
    const row = await this.prisma.runInTx(async () => {
      const cur = await this.life.lock(id);
      await this.life.assertCategoryAllowed(principal, cur);
      assertTransition(cur.status, 'IN_STOCK', true, id);
      const extra: Prisma.AssetUncheckedUpdateInput = {};
      if (dto.serial) {
        if (cur.serial && cur.serial !== dto.serial) throw ApiError.conflict('The asset already has a serial number', { serial: cur.serial });
        const dup = await this.db.asset.findFirst({ where: { itemModelId: cur.itemModelId, serial: dto.serial, NOT: { id } }, select: { tag: true } });
        if (dup) throw ApiError.conflict(`Serial ${dto.serial} already exists for this item model on asset ${dup.tag}`, { field: 'serial', existingTag: dup.tag });
        extra.serial = dto.serial;
      } else if (cur.itemModel.isSerialised && !cur.serial) {
        throw ApiError.validation([{ field: 'serial', message: 'the serial is captured at receipt for a serialised item model' }]);
      }
      if (dto.locationId && dto.locationId !== cur.locationId) {
        await this.life.activeLocation(dto.locationId);
        extra.locationId = dto.locationId;
      }
      if (!cur.inServiceDate) extra.inServiceDate = today(this.clock.now());
      return this.applyManual(cur, 'IN_STOCK', dto.reason ?? 'Received into stock', principal, {}, extra);
    });
    return this.view(row, principal, true);
  }

  /** One manual transition on a locked row; shared by the single and the bulk status change. */
  private async applyManual(
    cur: AssetRow,
    to: AssetStatus,
    reason: string,
    principal: Principal,
    o: { ref?: string; theft?: boolean },
    extra: Prisma.AssetUncheckedUpdateInput = {},
  ): Promise<AssetRow> {
    assertTransition(cur.status, to, true, cur.id);
    const actor = this.life.actorId(principal);
    const data: Prisma.AssetUncheckedUpdateInput = { ...extra };
    let historyReason = reason;
    if (to === 'LOST') {
      if (o.theft && !o.ref) throw ApiError.validation([{ field: 'ref', message: 'a police report reference is required when the loss is a theft (BR-075)' }]);
      if (o.ref) historyReason = `${reason} (ref ${o.ref})`;
      const loan = await this.db.loan.findFirst({ where: { assetId: cur.id, status: { in: ['RESERVED', 'ACTIVE', 'EXTENDED', 'OVERDUE'] } }, select: { id: true } });
      if (loan) throw ApiError.businessRule('BR-040', 'This asset is on loan; a lost loan is resolved through the loan flow', { loanId: loan.id });
      const open = await this.db.assignment.findFirst({ where: { assetId: cur.id, returnedAt: null }, select: { id: true, userId: true, locationId: true } });
      if (open) {
        const now = this.clock.now();
        await this.db.assignment.update({ where: { id: open.id }, data: { returnedAt: now, closeReason: 'LOST', receivedById: actor } });
        if (cur.currentHolderId) {
          await this.life.history(
            { assetId: cur.id, eventType: 'HOLDER_CHANGE', fromHolderId: cur.currentHolderId, toHolderId: null, reason: 'Asset reported lost', refType: 'assignment', refId: open.id },
            actor,
          );
        }
      }
      data.currentHolderId = null;
    }
    if (to === 'IN_STOCK' && cur.status === 'LOST' && cur.pendingDisposalId) {
      // FR-DSP / 4.5.1: a pending write-off is rejected when the asset turns up (BR-161).
      await this.db.disposal.updateMany({ where: { id: cur.pendingDisposalId, status: { in: ['PROPOSED', 'APPROVED'] } }, data: { status: 'REJECTED', rejectionReason: 'asset found' } });
      data.disposalPending = false;
      data.pendingDisposalId = null;
    }
    if (to === 'IN_STOCK') data.lossReviewPending = false;
    const next = await this.life.setStatus(cur, to, { reason: historyReason, actorId: actor, manual: true, data });
    if (extra.locationId && cur.locationId !== extra.locationId) {
      await this.life.history({ assetId: cur.id, eventType: 'LOCATION_CHANGE', fromLocationId: cur.locationId, toLocationId: extra.locationId as string, reason: historyReason }, actor);
    }
    await this.life.audit.record({
      action: AuditAction.ASSET_STATUS_CHANGE,
      entityType: 'asset',
      entityId: cur.id,
      reason: historyReason,
      before: { status: cur.status },
      after: { status: to, ...(o.ref ? { ref: o.ref } : {}), ...(o.theft ? { theft: true } : {}) },
    });
    return next;
  }

  async bulkStatus(dto: BulkStatusBody, principal: Principal): Promise<{ count: number; ids: string[]; correlationId: string }> {
    const correlationId = randomUUID();
    const ids = [...new Set(dto.ids)];
    if (!principal.permissions.has(AssetPerm.UPDATE) || !principal.permissions.has(AssetPerm.ASSIGN))
      throw ApiError.forbidden('Missing permission', { required: [AssetPerm.ASSIGN, AssetPerm.UPDATE] });
    await this.prisma.runInTx(async () => {
      const rows = await this.life.lockMany(ids);
      const failures = this.missing(ids, rows);
      const ok: AssetRow[] = [];
      for (const r of rows) {
        try {
          await this.life.assertCategoryAllowed(principal, r);
          assertTransition(r.status, dto.toStatus, true, r.id);
          ok.push(r);
        } catch (e) {
          failures.push(this.failureOf(r, e));
        }
      }
      if (failures.length) this.refuseBulk('BR-229', 'bulk status change', failures, true);
      this.life.setCorrelation(correlationId);
      for (const r of ok) await this.applyManual(r, dto.toStatus, dto.reason, principal, {});
    });
    return { count: ids.length, ids, correlationId };
  }

  // ---- move ------------------------------------------------------------------------------------------------------

  /** Why an asset cannot move, or null (FR-AST-027, alternative flows 2 and 4). */
  private async moveBlocker(row: AssetRow, toLocationId: string): Promise<ApiError | null> {
    if (row.disposalPending) return new ApiError('DISPOSAL_PENDING', 'The asset has a pending disposal and cannot be moved', { disposalId: row.pendingDisposalId });
    if (row.currentHolder) return ApiError.conflict(`The asset is held by ${row.currentHolder.name}; use a transfer`, { holder: row.currentHolder.name, holderId: row.currentHolder.id });
    const open = await this.db.assignment.findFirst({ where: { assetId: row.id, returnedAt: null }, select: { user: { select: { name: true } }, location: { select: { name: true } } } });
    if (open) return ApiError.conflict(`The asset is assigned to ${open.user?.name ?? open.location?.name}; use a transfer`, { holder: open.user?.name ?? open.location?.name });
    if (!MOVABLE.includes(row.status)) {
      return new ApiError('INVALID_TRANSITION', `An asset that is ${row.status} cannot be moved`, { from: row.status, to: row.status, allowed: [...MOVABLE] });
    }
    if (row.locationId === toLocationId) return ApiError.conflict('The asset is already at that location', { locationId: toLocationId });
    return null;
  }

  async move(id: string, dto: MoveBody, principal: Principal): Promise<Record<string, unknown>> {
    const row = await this.prisma.runInTx(async () => {
      const cur = await this.life.lock(id);
      await this.life.assertCategoryAllowed(principal, cur);
      const dest = await this.life.activeLocation(dto.locationId);
      const blocker = await this.moveBlocker(cur, dto.locationId);
      if (blocker) throw blocker.withDenied({ action: 'asset.move', entityType: 'asset', entityId: id, input: { locationId: dto.locationId } });
      await this.moveOne(cur, dest.id, dto.reason, principal, AuditAction.ASSET_MOVE, undefined, null);
      return this.life.load(id);
    });
    return this.view(row, principal, true);
  }

  /** All or nothing; also the endpoint of scan-to-move, where one `correlationId` ties the scans together (FR-AST-028). */
  async bulkMove(dto: BulkMoveBody, principal: Principal): Promise<{ count: number; ids: string[]; correlationId: string }> {
    const correlationId = dto.correlationId ?? randomUUID();
    const ids = [...new Set(dto.ids)];
    await this.prisma.runInTx(async () => {
      const dest = await this.life.activeLocation(dto.locationId);
      const rows = await this.life.lockMany(ids);
      const failures = this.missing(ids, rows);
      for (const r of rows) {
        try {
          await this.life.assertCategoryAllowed(principal, r);
          const blocker = await this.moveBlocker(r, dto.locationId);
          if (blocker) throw blocker;
        } catch (e) {
          failures.push(this.failureOf(r, e));
        }
      }
      if (failures.length) this.refuseBulk('BR-229', 'bulk move', failures, false);
      const batch = randomUUID();
      for (const r of rows) await this.moveOne(r, dest.id, dto.reason, principal, AuditAction.ASSET_MOVE_BULK, correlationId, batch);
    });
    return { count: ids.length, ids, correlationId };
  }

  private async moveOne(
    cur: AssetRow,
    toLocationId: string,
    reason: string,
    principal: Principal,
    action: typeof AuditAction.ASSET_MOVE | typeof AuditAction.ASSET_MOVE_BULK,
    correlationId: string | undefined,
    batchId: string | null,
  ) {
    const actor = this.life.actorId(principal);
    await this.db.asset.update({ where: { id: cur.id }, data: { locationId: toLocationId, version: { increment: 1 } } });
    await this.life.history({ assetId: cur.id, eventType: 'LOCATION_CHANGE', fromLocationId: cur.locationId, toLocationId, reason }, actor);
    await this.db.assetTransfer.create({
      data: { assetId: cur.id, kind: 'LOCATION_MOVE', fromLocationId: cur.locationId, toLocationId, reason, performedById: actor as string, bulkBatchId: batchId, occurredAt: this.clock.now() },
    });
    await this.life.audit.record({ action, entityType: 'asset', entityId: cur.id, reason, correlationId, before: { locationId: cur.locationId }, after: { locationId: toLocationId } });
  }

  private missing(ids: string[], rows: AssetRow[]): BulkFailure[] {
    const have = new Set(rows.map((r) => r.id));
    return ids.filter((i) => !have.has(i)).map((id) => ({ id, tag: null, code: 'NOT_FOUND', message: 'Asset not found' }));
  }

  private failureOf(r: AssetRow, e: unknown): BulkFailure {
    if (e instanceof ApiError) return { id: r.id, tag: r.tag, code: e.code, message: e.message, details: e.details };
    throw e;
  }

  /** 422 for rule failures, 409 INVALID_TRANSITION when every failure is a transition failure (bulk status). */
  private refuseBulk(rule: string, what: string, failures: BulkFailure[], transitionCode: boolean): never {
    const details = { rule, failures };
    if (transitionCode && failures.every((f) => f.code === 'INVALID_TRANSITION')) {
      const first = failures[0].details ?? {};
      throw new ApiError('INVALID_TRANSITION', `The ${what} was refused: ${failures.length} asset(s) cannot change; nothing was changed`, { ...first, ...details });
    }
    throw new ApiError('BUSINESS_RULE', `The ${what} was refused: ${failures.length} asset(s) failed; nothing was changed`, details);
  }

  // ---- history, assignments, depreciation ------------------------------------------------------------------------

  async timeline(id: string, q: FlatQuery, principal: Principal): Promise<Page<Record<string, unknown>>> {
    const asset = await this.scoped({ id }, principal);
    const cost = canReadCost(principal.permissions);
    const paging = parsePagination(q);
    const f = parseFilters(q as unknown as Record<string, unknown>, ['type']);
    const types = new Set(f.type ?? TIMELINE_TYPES);
    for (const t of types)
      if (!(TIMELINE_TYPES as readonly string[]).includes(t)) throw new ApiError('INVALID_FILTER', `Unknown timeline type ${t}`, { field: 'filter[type]', allowed: [...TIMELINE_TYPES] });
    const db = this.db;
    type Item = { type: string; at: Date; title: string; actor: string | null; reason: string | null; data: Record<string, unknown> };
    const items: Item[] = [];
    if (types.has('history')) {
      const rows = await db.assetHistory.findMany({
        where: { assetId: id },
        include: {
          actor: { select: { name: true } },
          fromHolder: { select: { name: true } },
          toHolder: { select: { name: true } },
          fromLocation: { select: { name: true } },
          toLocation: { select: { name: true } },
        },
      });
      for (const h of rows) {
        items.push({
          type: 'history',
          at: h.occurredAt,
          title:
            h.eventType === 'STATUS_CHANGE'
              ? `Status ${h.fromStatus ?? '-'} to ${h.toStatus}`
              : h.eventType === 'HOLDER_CHANGE'
                ? `Holder ${h.fromHolder?.name ?? '-'} to ${h.toHolder?.name ?? '-'}`
                : h.eventType === 'LOCATION_CHANGE'
                  ? `Location ${h.fromLocation?.name ?? '-'} to ${h.toLocation?.name ?? '-'}`
                  : h.eventType === 'CONDITION_CHANGE'
                    ? `Condition ${h.fromCondition} to ${h.toCondition}`
                    : 'Created',
          actor: h.actor?.name ?? null,
          reason: h.reason,
          data: { eventType: h.eventType, fromStatus: h.fromStatus, toStatus: h.toStatus, fromCondition: h.fromCondition, toCondition: h.toCondition, historyId: h.id },
        });
      }
    }
    if (types.has('assignment')) {
      const rows = await db.assignment.findMany({
        where: { assetId: id },
        include: { user: { select: { name: true } }, location: { select: { name: true } }, assignedBy: { select: { name: true } } },
      });
      for (const a of rows) {
        const to = a.user?.name ?? a.location?.name ?? '?';
        items.push({
          type: 'assignment',
          at: a.assignedAt,
          title: `Assigned to ${to}`,
          actor: a.assignedBy.name,
          reason: a.note,
          data: { assignmentId: a.id, state: a.returnedAt ? a.closeReason : 'OPEN', conditionOut: a.conditionOut },
        });
        if (a.returnedAt && a.closeReason !== 'TRANSFERRED')
          items.push({
            type: 'assignment',
            at: a.returnedAt,
            title: a.closeReason === 'VOIDED' ? `Assignment to ${to} voided` : `Assignment to ${to} closed (${a.closeReason})`,
            actor: null,
            reason: a.voidReason,
            data: { assignmentId: a.id, closeReason: a.closeReason, conditionIn: a.conditionIn },
          });
      }
    }
    if (types.has('transfer')) {
      const rows = await db.assetTransfer.findMany({
        where: { assetId: id },
        include: {
          performedBy: { select: { name: true } },
          fromUser: { select: { name: true } },
          toUser: { select: { name: true } },
          fromLocation: { select: { name: true } },
          toLocation: { select: { name: true } },
        },
      });
      for (const t of rows) {
        items.push({
          type: 'transfer',
          at: t.occurredAt,
          title:
            t.kind === 'LOCATION_MOVE'
              ? `Moved ${t.fromLocation?.name ?? '-'} to ${t.toLocation?.name ?? '-'}`
              : `Transferred ${t.fromUser?.name ?? t.fromLocation?.name ?? '-'} to ${t.toUser?.name ?? t.toLocation?.name ?? '-'}`,
          actor: t.performedBy.name,
          reason: t.reason,
          data: { transferId: t.id, kind: t.kind },
        });
      }
    }
    if (types.has('loan')) {
      const rows = await db.loan.findMany({ where: { assetId: id }, include: { borrower: { select: { name: true } } } });
      for (const l of rows) items.push({ type: 'loan', at: l.loanedAt, title: `Loan to ${l.borrower.name} (${l.status})`, actor: null, reason: l.note, data: { loanId: l.id, status: l.status } });
    }
    if (types.has('ticket')) {
      const rows = await db.maintenanceTicket.findMany({ where: { assetId: id }, include: { reportedBy: { select: { name: true } } } });
      for (const t of rows) {
        items.push({
          type: 'ticket',
          at: t.openedAt,
          title: `Ticket #${t.number}: ${t.title} (${t.status})`,
          actor: t.reportedBy.name,
          reason: null,
          data: { ticketId: t.id, number: t.number, status: t.status, ...(cost ? { partsCost: money(t.partsCost), labourCost: money(t.labourCost) } : {}) },
        });
      }
    }
    if (types.has('audit')) {
      const rows = await db.assetAuditScan.findMany({ where: { assetId: id }, include: { scannedBy: { select: { name: true } } } });
      for (const s of rows)
        items.push({ type: 'audit', at: s.scannedAt, title: `Physical audit scan: ${s.result}`, actor: s.scannedBy.name, reason: null, data: { assetAuditId: s.assetAuditId, result: s.result } });
    }
    items.sort((a, b) => b.at.getTime() - a.at.getTime());
    const slice = items.slice(paging.skip, paging.skip + paging.take).map((i) => ({ ...i, at: i.at.toISOString() }));
    void asset;
    return toPage(slice, items.length, paging);
  }

  async depreciation(id: string, asOfRaw: string | undefined, withSchedule: boolean, principal: Principal): Promise<Record<string, unknown>> {
    const row = await this.life.load(id);
    void principal;
    const asOf = asOfRaw ? (toDate(asOfRaw) as Date) : this.clock.now();
    const d = depreciationOf(row, asOf);
    const out: Record<string, unknown> = {
      method: d.method,
      usefulLifeMonths: d.usefulLifeMonths,
      monthsInService: d.monthsInService,
      purchaseCost: money(row.purchaseCost),
      salvageValue: money(d.salvageValue),
      monthlyCharge: money(d.monthlyCharge),
      accumulated: money(d.accumulated),
      bookValue: money(d.bookValue),
      pastUsefulLife: d.pastUsefulLife,
      asOf: asOf.toISOString().slice(0, 10),
    };
    if (withSchedule) {
      out.schedule = depreciationSchedule({ purchaseCost: row.purchaseCost, salvageValue: row.salvageValue, usefulLifeMonths: d.usefulLifeMonths, inServiceDate: row.inServiceDate });
    }
    return out;
  }

  /** Statuses a manual endpoint can reach from the given one (for screens and error text). */
  manualTargets(from: AssetStatus): AssetStatus[] {
    return allowedTargets(from, true);
  }
}
