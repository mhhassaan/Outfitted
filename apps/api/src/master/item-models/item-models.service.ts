import { SettingsService } from '../../settings/settings.service';
import { suggestKind } from './kind-suggestion';
import { previousItemModelPrices } from './item-model-price-history';
import { Injectable } from '@nestjs/common';
import type { ItemModel, Prisma } from '@prisma/client';
import type { Response } from 'express';
import { AuditAction } from '../../audit/audit-actions';
import { AuditService } from '../../audit/audit.service';
import { ApiError } from '../../common/api-error';
import { Page, parsePagination, parseSort, toPage } from '../../common/pagination';
import { Principal } from '../../common/permissions';
import { PrismaService } from '../../prisma/prisma.service';
import { CategoryTreeService } from '../categories/category-tree.service';
import { CsvExportService } from '../csv/csv-export.service';
import { CustomFieldValidatorService } from '../custom-fields/custom-field-validator.service';
import { archivedClause, boolFilter, canReadCost, changedKeys, checkedName, dateStr, decStr, enumFilter, filtersOf, MAX_EXPORT_ROWS, MPerm, orderBy, pickKeys, uuidFilter } from '../master.util';
import type { CatalogueItem, CreateItemModelBody, ItemModelResponse, ListItemModelsQuery, UpdateItemModelBody } from './item-models.dto';

const FILTERS = ['archived', 'categoryId', 'isRequestable', 'kind', 'preferredVendorId', 'isSerialised'] as const;
const SORTS = ['name', 'manufacturer', 'createdAt', 'sku'] as const;
const SNAP = [
  'categoryId',
  'manufacturer',
  'name',
  'modelNumber',
  'sku',
  'unit',
  'isSerialised',
  'isRequestable',
  'reorderPoint',
  'reorderQuantity',
  'defaultUnitCost',
  'packSize',
  'purchaseUnit',
  'currency',
  'preferredVendorId',
  'isLoanPoolModel',
  'customFields',
  'specs',
  'archivedAt',
];
const KINDS = ['ASSET', 'CONSUMABLE', 'LICENSE'] as const;
const MAX_SPECS_BYTES = 8000;

type Row = ItemModel & { category: { name: string; kind: string } | null };

/** Item models, the catalogue of things that can be bought, stocked and requested (FR-MDS-005, FR-MDS-006). */
@Injectable()
export class ItemModelsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly csv: CsvExportService,
    private readonly tree: CategoryTreeService,
    private readonly fields: CustomFieldValidatorService,
    private readonly settings: SettingsService,
  ) {}

  private view(r: Row, p: Principal): ItemModelResponse {
    const cost = canReadCost(p, MPerm.PURCHASES_READ, MPerm.CATALOGUE_MANAGE);
    return {
      id: r.id,
      categoryId: r.categoryId,
      categoryName: r.category?.name ?? null,
      categoryKind: r.category?.kind ?? null,
      manufacturer: r.manufacturer,
      name: r.name,
      modelNumber: r.modelNumber,
      sku: r.sku,
      unit: r.unit,
      isSerialised: r.isSerialised,
      specs: (r.specs ?? {}) as Record<string, unknown>,
      isRequestable: r.isRequestable,
      reorderPoint: r.reorderPoint === null ? null : Number(r.reorderPoint),
      reorderQuantity: r.reorderQuantity === null ? null : Number(r.reorderQuantity),
      ...(cost ? { defaultUnitCost: decStr(r.defaultUnitCost), lastUnitPrice: decStr(r.lastUnitPrice), lastUnitPriceAt: dateStr(r.lastUnitPriceAt) } : {}),
      costMasked: !cost,
      packSize: r.packSize,
      purchaseUnit: r.purchaseUnit,
      currency: r.currency,
      preferredVendorId: r.preferredVendorId,
      isLoanPoolModel: r.isLoanPoolModel,
      customFields: (r.customFields ?? {}) as Record<string, unknown>,
      archivedAt: r.archivedAt?.toISOString() ?? null,
    };
  }

  private where(q: { q?: string; filter?: Record<string, unknown> }, extra: Prisma.ItemModelWhereInput[] = []): Prisma.ItemModelWhereInput {
    const f = filtersOf(q, FILTERS);
    const and: Prisma.ItemModelWhereInput[] = [archivedClause(f), ...extra];
    const cat = uuidFilter(f, 'categoryId');
    if (cat) and.push({ categoryId: { in: cat } });
    const kind = enumFilter(f, 'kind', KINDS);
    if (kind) and.push({ category: { kind: { in: kind } } });
    const req = boolFilter(f, 'isRequestable');
    if (req !== undefined) and.push({ isRequestable: req });
    const ser = boolFilter(f, 'isSerialised');
    if (ser !== undefined) and.push({ isSerialised: ser });
    const vendor = uuidFilter(f, 'preferredVendorId');
    if (vendor) and.push({ preferredVendorId: { in: vendor } });
    if (q.q)
      and.push({
        OR: [
          { name: { contains: q.q, mode: 'insensitive' } },
          { manufacturer: { contains: q.q, mode: 'insensitive' } },
          { modelNumber: { contains: q.q, mode: 'insensitive' } },
          { sku: { contains: q.q, mode: 'insensitive' } },
        ],
      });
    return { AND: and };
  }

  async list(q: ListItemModelsQuery, p: Principal): Promise<Page<ItemModelResponse>> {
    const paging = parsePagination(q);
    const sort = parseSort(q.sort, SORTS, [{ field: 'name', direction: 'asc' }]);
    const where = this.where(q);
    const db = this.prisma.client;
    const [total, rows] = await Promise.all([
      db.itemModel.count({ where }),
      db.itemModel.findMany({ where, include: { category: { select: { name: true, kind: true } } }, orderBy: orderBy(sort), skip: paging.skip, take: paging.take }),
    ]);
    return toPage(
      rows.map((r) => this.view(r, p)),
      total,
      paging,
    );
  }

  /** FR-MDS-006: active, requestable models in active categories, filtered by category kind and name. No cost fields. */
  async catalogue(q: ListItemModelsQuery): Promise<Page<CatalogueItem>> {
    const paging = parsePagination(q);
    const sort = parseSort(q.sort, SORTS, [{ field: 'name', direction: 'asc' }]);
    const where = this.where(q, [{ archivedAt: null, isRequestable: true, category: { archivedAt: null } }]);
    const db = this.prisma.client;
    const [total, rows] = await Promise.all([
      db.itemModel.count({ where }),
      db.itemModel.findMany({ where, include: { category: { select: { name: true, kind: true } } }, orderBy: orderBy(sort), skip: paging.skip, take: paging.take }),
    ]);
    return toPage(
      rows.map((r) => ({
        id: r.id,
        name: r.name,
        manufacturer: r.manufacturer,
        modelNumber: r.modelNumber,
        unit: r.unit,
        isSerialised: r.isSerialised,
        categoryId: r.categoryId,
        categoryName: r.category.name,
        categoryKind: r.category.kind,
        specs: (r.specs ?? {}) as Record<string, unknown>,
      })),
      total,
      paging,
    );
  }

  async get(id: string, p: Principal): Promise<ItemModelResponse> {
    const r = await this.prisma.client.itemModel.findUnique({ where: { id }, include: { category: { select: { name: true, kind: true } } } });
    if (!r) throw ApiError.notFound('Item model');
    const view = this.view(r, p);
    const threshold = Number(await this.settings.get<number>('asset.threshold', { categoryId: r.categoryId }));
    // The suggestion compares the cost with the threshold, so a user without cost access does not get it.
    view.kindSuggestion = view.costMasked
      ? null
      : suggestKind({ categoryKind: r.category?.kind ?? null, isSerialised: r.isSerialised, unitCost: r.defaultUnitCost === null ? null : Number(r.defaultUnitCost), threshold });
    if (!view.costMasked) view.previousUnitPrices = (await previousItemModelPrices(this.prisma.client, [id])).get(id) ?? [];
    return view;
  }

  async export(q: { q?: string; sort?: string; filter?: Record<string, unknown> }, res: Response, p: Principal): Promise<void> {
    const sort = parseSort(q.sort, SORTS, [{ field: 'name', direction: 'asc' }]);
    const rows = await this.prisma.client.itemModel.findMany({
      where: this.where(q),
      include: { category: { select: { name: true, kind: true } } },
      orderBy: orderBy(sort),
      take: MAX_EXPORT_ROWS + 1,
    });
    if (rows.length > MAX_EXPORT_ROWS) throw ApiError.validation([{ field: 'filter', message: `export is limited to ${MAX_EXPORT_ROWS} rows; narrow the filters` }]);
    const cost = canReadCost(p, MPerm.PURCHASES_READ, MPerm.CATALOGUE_MANAGE);
    // Custom fields get one column per key found in the result (FR-CFG-009).
    const keys = [...new Set(rows.flatMap((r) => Object.keys((r.customFields ?? {}) as object)))].sort();
    await this.csv.respond(res, {
      entity: 'item-models',
      fileName: 'item-models',
      filters: { q: q.q, filter: q.filter },
      rows,
      columns: [
        { header: 'Category', value: (r) => r.category.name },
        { header: 'Manufacturer', value: (r) => r.manufacturer },
        { header: 'Name', value: (r) => r.name },
        { header: 'Model number', value: (r) => r.modelNumber },
        { header: 'SKU', value: (r) => r.sku },
        { header: 'Unit', value: (r) => r.unit },
        { header: 'Serialised', value: (r) => r.isSerialised },
        { header: 'Requestable', value: (r) => r.isRequestable },
        { header: 'Reorder point', value: (r) => (r.reorderPoint === null ? null : Number(r.reorderPoint)), type: 'number' },
        ...(cost ? [{ header: 'Default unit cost', value: (r: Row) => decStr(r.defaultUnitCost), type: 'number' as const }] : []),
        { header: 'Currency', value: (r) => r.currency },
        { header: 'Archived at', value: (r) => r.archivedAt, type: 'date' as const },
        ...keys.map((k) => ({ header: `custom.${k}`, value: (r: Row) => ((r.customFields ?? {}) as Record<string, unknown>)[k] })),
      ],
    });
  }

  // ---- writes -----------------------------------------------------------------------------------------------------

  private checkSpecs(specs: unknown): Record<string, unknown> {
    const s = (specs ?? {}) as Record<string, unknown>;
    if (JSON.stringify(s).length > MAX_SPECS_BYTES) throw ApiError.validation([{ field: 'specs', message: `specs is limited to ${MAX_SPECS_BYTES} characters` }]);
    return s;
  }

  private async assertVendor(id: string | null | undefined): Promise<void> {
    if (!id) return;
    const v = await this.prisma.client.vendor.findUnique({ where: { id }, select: { archivedAt: true } });
    if (!v || v.archivedAt) throw ApiError.validation([{ field: 'preferredVendorId', message: 'unknown or archived vendor' }]);
  }

  /** Reorder point and quantity exist on consumable models only (validation rules of 3.2). */
  private async assertConsumableOnly(categoryId: string, vals: { reorderPoint?: number | null; reorderQuantity?: number | null }): Promise<{ kind: string }> {
    const cat = await this.prisma.client.category.findUnique({ where: { id: categoryId }, select: { archivedAt: true, kind: true } });
    if (!cat || cat.archivedAt) throw ApiError.validation([{ field: 'categoryId', message: 'unknown or archived category' }]);
    const issues: { field: string; message: string }[] = [];
    if (cat.kind !== 'CONSUMABLE') {
      if (vals.reorderPoint != null) issues.push({ field: 'reorderPoint', message: 'a reorder point applies to consumable models only' });
      if (vals.reorderQuantity != null) issues.push({ field: 'reorderQuantity', message: 'a reorder quantity applies to consumable models only' });
    }
    if (issues.length) throw ApiError.validation(issues);
    return cat;
  }

  async create(body: CreateItemModelBody, p: Principal): Promise<ItemModelResponse> {
    const name = checkedName(body.name, 'name', 150);
    const id = await this.prisma.runInTx(async () => {
      await this.assertConsumableOnly(body.categoryId, body);
      await this.assertVendor(body.preferredVendorId);
      const customFields = await this.fields.validate(body.categoryId, 'ITEM_MODEL', body.customFields);
      const row = await this.prisma.client.itemModel.create({
        data: {
          categoryId: body.categoryId,
          manufacturer: body.manufacturer?.trim() || null,
          name,
          modelNumber: body.modelNumber ?? null,
          sku: body.sku?.trim() || null,
          unit: body.unit ?? 'pcs',
          isSerialised: body.isSerialised ?? false,
          specs: this.checkSpecs(body.specs) as Prisma.InputJsonObject,
          isRequestable: body.isRequestable ?? true,
          reorderPoint: body.reorderPoint ?? null,
          reorderQuantity: body.reorderQuantity ?? null,
          defaultUnitCost: body.defaultUnitCost ?? null,
          packSize: body.packSize ?? 1,
          purchaseUnit: body.purchaseUnit ?? null,
          currency: body.currency ?? 'PKR',
          preferredVendorId: body.preferredVendorId ?? null,
          isLoanPoolModel: body.isLoanPoolModel ?? false,
          customFields: customFields as Prisma.InputJsonObject,
        },
      });
      await this.audit.record({ action: AuditAction.MASTER_CREATE, entityType: 'item_model', entityId: row.id, after: pickKeys(row, SNAP) });
      return row.id;
    });
    return this.get(id, p);
  }

  async update(id: string, body: UpdateItemModelBody, p: Principal): Promise<ItemModelResponse> {
    await this.prisma.runInTx(async () => {
      const db = this.prisma.client;
      const cur = await db.itemModel.findUnique({ where: { id } });
      if (!cur) throw ApiError.notFound('Item model');
      const next: Record<string, unknown> = {};
      for (const k of [
        'categoryId',
        'manufacturer',
        'modelNumber',
        'sku',
        'unit',
        'isSerialised',
        'isRequestable',
        'reorderPoint',
        'reorderQuantity',
        'packSize',
        'purchaseUnit',
        'currency',
        'preferredVendorId',
        'isLoanPoolModel',
      ] as const) {
        if (body[k] !== undefined) next[k] = body[k];
      }
      if (body.name !== undefined) next.name = checkedName(body.name, 'name', 150);
      if (body.defaultUnitCost !== undefined) next.defaultUnitCost = body.defaultUnitCost;
      if (body.specs !== undefined) next.specs = this.checkSpecs(body.specs);
      const current: Record<string, unknown> = {
        ...cur,
        reorderPoint: cur.reorderPoint === null ? null : Number(cur.reorderPoint),
        reorderQuantity: cur.reorderQuantity === null ? null : Number(cur.reorderQuantity),
        defaultUnitCost: decStr(cur.defaultUnitCost),
      };
      const keys = changedKeys(current, next);
      const categoryId = (next.categoryId as string | undefined) ?? cur.categoryId;
      if (keys.includes('categoryId')) {
        const [assets, stock] = await Promise.all([db.asset.count({ where: { itemModelId: id } }), db.stockLevel.count({ where: { itemModelId: id } })]);
        if (assets + stock > 0) throw new ApiError('IN_USE', 'The category cannot change once assets or stock exist for the model', { assets, stockLevels: stock });
      }
      const reorderPoint = 'reorderPoint' in next ? (next.reorderPoint as number | null) : cur.reorderPoint === null ? null : Number(cur.reorderPoint);
      const reorderQuantity = 'reorderQuantity' in next ? (next.reorderQuantity as number | null) : cur.reorderQuantity === null ? null : Number(cur.reorderQuantity);
      if (keys.some((k) => ['categoryId', 'reorderPoint', 'reorderQuantity'].includes(k))) await this.assertConsumableOnly(categoryId, { reorderPoint, reorderQuantity });
      if (keys.includes('preferredVendorId')) await this.assertVendor(next.preferredVendorId as string | null);
      // Custom fields are re-validated when sent, or when the category (and so the definitions) changes.
      if (body.customFields !== undefined || keys.includes('categoryId')) {
        const clean = await this.fields.validate(categoryId, 'ITEM_MODEL', body.customFields ?? cur.customFields, { existing: cur.customFields as Record<string, unknown> });
        if (JSON.stringify(clean) !== JSON.stringify(cur.customFields)) {
          next.customFields = clean;
          keys.push('customFields');
        }
      }
      if (keys.length === 0) return;
      const data = Object.fromEntries(keys.map((k) => [k, next[k]]));
      const row = await db.itemModel.update({ where: { id }, data: data as Prisma.ItemModelUncheckedUpdateInput });
      await this.audit.record({ action: AuditAction.MASTER_UPDATE, entityType: 'item_model', entityId: id, before: pickKeys(cur, keys), after: pickKeys(row, keys) });
    });
    return this.get(id, p);
  }

  async archive(id: string, reason: string, p: Principal): Promise<ItemModelResponse> {
    await this.prisma.runInTx(async () => {
      const db = this.prisma.client;
      const cur = await db.itemModel.findUnique({ where: { id } });
      if (!cur) throw ApiError.notFound('Item model');
      if (cur.archivedAt) return;
      const row = await db.itemModel.update({ where: { id }, data: { archivedAt: new Date() } });
      await this.audit.record({ action: AuditAction.MASTER_ARCHIVE, entityType: 'item_model', entityId: id, before: pickKeys(cur, SNAP), after: pickKeys(row, SNAP), reason });
    });
    return this.get(id, p);
  }

  async restore(id: string, p: Principal): Promise<ItemModelResponse> {
    await this.prisma.runInTx(async () => {
      const db = this.prisma.client;
      const cur = await db.itemModel.findUnique({ where: { id }, include: { category: { select: { archivedAt: true } } } });
      if (!cur) throw ApiError.notFound('Item model');
      if (!cur.archivedAt) return;
      if (cur.category.archivedAt) throw ApiError.businessRule('BR-139', 'Restore the category first');
      await db.itemModel.update({ where: { id }, data: { archivedAt: null } });
      await this.audit.record({ action: AuditAction.MASTER_UPDATE, entityType: 'item_model', entityId: id, before: { archivedAt: cur.archivedAt }, after: { archivedAt: null, restored: true } });
    });
    return this.get(id, p);
  }

  /** Subtree helper used by tests and the assets module (all category ids below a category). */
  categoryIds(categoryId: string): Promise<string[]> {
    return this.tree.subtree(categoryId);
  }
}
