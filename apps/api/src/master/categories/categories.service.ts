import { Injectable } from '@nestjs/common';
import type { Category, Prisma } from '@prisma/client';
import type { Response } from 'express';
import { AuditAction } from '../../audit/audit-actions';
import { AuditService } from '../../audit/audit.service';
import { ApiError } from '../../common/api-error';
import { Page, parsePagination, parseSort, toPage } from '../../common/pagination';
import { Principal } from '../../common/permissions';
import { PrismaService } from '../../prisma/prisma.service';
import { CsvExportService } from '../csv/csv-export.service';
import { archivedClause, boolFilter, canReadCost, changedKeys, checkedName, decStr, enumFilter, filtersOf, MAX_EXPORT_ROWS, MPerm, orderBy, pickKeys, uuidFilter } from '../master.util';
import { CATEGORY_KINDS } from './categories.dto';
import type { CategoryNode, CategoryResponse, CreateCategoryBody, ListCategoriesQuery, TagSequenceResponse, UpdateCategoryBody } from './categories.dto';
import { CategoryTreeService } from './category-tree.service';
import { TAG_PREFIX_RE, TagSequenceService } from './tag-sequence.service';

const FILTERS = ['archived', 'kind', 'parentId', 'isLoanPoolEligible', 'isDeskBound'] as const;
const SORTS = ['name', 'sortOrder', 'kind', 'createdAt'] as const;
const SNAP = [
  'name',
  'kind',
  'parentId',
  'tagPrefix',
  'usefulLifeMonths',
  'depreciationMethod',
  'salvagePercent',
  'requiresDataWipe',
  'isLoanPoolEligible',
  'isDeskBound',
  'managedByRoleId',
  'sortOrder',
  'archivedAt',
];

const upperPrefix = (p: string | null | undefined): string | null | undefined => (typeof p === 'string' ? p.trim().toUpperCase() : p);

/** Categories tree (FR-CFG-001 to 003, FR-CFG-028, FR-MDS-016, FR-MDS-017). */
@Injectable()
export class CategoriesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly csv: CsvExportService,
    private readonly tree: CategoryTreeService,
    private readonly tags: TagSequenceService,
  ) {}

  private view(r: Category, p: Principal): CategoryResponse {
    const cost = canReadCost(p, MPerm.SETTINGS_MANAGE, MPerm.SETTINGS_READ);
    return {
      id: r.id,
      parentId: r.parentId,
      name: r.name,
      kind: r.kind,
      tagPrefix: r.tagPrefix,
      ...(cost ? { usefulLifeMonths: r.usefulLifeMonths, depreciationMethod: r.depreciationMethod, salvagePercent: decStr(r.salvagePercent) as string } : {}),
      costMasked: !cost,
      requiresDataWipe: r.requiresDataWipe,
      isLoanPoolEligible: r.isLoanPoolEligible,
      isDeskBound: r.isDeskBound,
      managedByRoleId: r.managedByRoleId,
      sortOrder: r.sortOrder,
      archivedAt: r.archivedAt?.toISOString() ?? null,
    };
  }

  private where(q: { q?: string; filter?: Record<string, unknown> }): Prisma.CategoryWhereInput {
    const f = filtersOf(q, FILTERS);
    const and: Prisma.CategoryWhereInput[] = [archivedClause(f)];
    const kind = enumFilter(f, 'kind', CATEGORY_KINDS);
    if (kind) and.push({ kind: { in: kind } });
    const parent = uuidFilter(f, 'parentId');
    if (parent) and.push({ parentId: { in: parent } });
    const pool = boolFilter(f, 'isLoanPoolEligible');
    if (pool !== undefined) and.push({ isLoanPoolEligible: pool });
    const desk = boolFilter(f, 'isDeskBound');
    if (desk !== undefined) and.push({ isDeskBound: desk });
    if (q.q) and.push({ OR: [{ name: { contains: q.q, mode: 'insensitive' } }, { tagPrefix: { contains: q.q, mode: 'insensitive' } }] });
    return { AND: and };
  }

  async list(q: ListCategoriesQuery, p: Principal): Promise<Page<CategoryResponse> | CategoryNode[]> {
    if (q.tree === 'true') {
      const rows = await this.prisma.client.category.findMany({ where: this.where(q), orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }] });
      const nodes = new Map<string, CategoryNode>(rows.map((r) => [r.id, { ...this.view(r, p), children: [] }]));
      const roots: CategoryNode[] = [];
      for (const r of rows) {
        const n = nodes.get(r.id) as CategoryNode;
        const parent = r.parentId ? nodes.get(r.parentId) : undefined;
        if (parent) parent.children.push(n);
        else roots.push(n);
      }
      return roots;
    }
    const paging = parsePagination(q);
    const sort = parseSort(q.sort, SORTS, [
      { field: 'sortOrder', direction: 'asc' },
      { field: 'name', direction: 'asc' },
    ]);
    const where = this.where(q);
    const db = this.prisma.client;
    const [total, rows] = await Promise.all([db.category.count({ where }), db.category.findMany({ where, orderBy: orderBy(sort), skip: paging.skip, take: paging.take })]);
    return toPage(
      rows.map((r) => this.view(r, p)),
      total,
      paging,
    );
  }

  async get(id: string, p: Principal): Promise<CategoryResponse> {
    const r = await this.prisma.client.category.findUnique({ where: { id } });
    if (!r) throw ApiError.notFound('Category');
    return this.view(r, p);
  }

  async export(q: { q?: string; sort?: string; filter?: Record<string, unknown> }, res: Response): Promise<void> {
    const sort = parseSort(q.sort, SORTS, [{ field: 'sortOrder', direction: 'asc' }]);
    const rows = await this.prisma.client.category.findMany({ where: this.where(q), orderBy: orderBy(sort), take: MAX_EXPORT_ROWS + 1, include: { parent: { select: { name: true } } } });
    if (rows.length > MAX_EXPORT_ROWS) throw ApiError.validation([{ field: 'filter', message: `export is limited to ${MAX_EXPORT_ROWS} rows; narrow the filters` }]);
    await this.csv.respond(res, {
      entity: 'categories',
      fileName: 'categories',
      filters: { q: q.q, filter: q.filter },
      rows,
      columns: [
        { header: 'Name', value: (r) => r.name },
        { header: 'Parent', value: (r) => r.parent?.name },
        { header: 'Kind', value: (r) => r.kind },
        { header: 'Tag prefix', value: (r) => r.tagPrefix },
        { header: 'Useful life months', value: (r) => r.usefulLifeMonths, type: 'number' },
        { header: 'Salvage percent', value: (r) => decStr(r.salvagePercent), type: 'number' },
        { header: 'Requires data wipe', value: (r) => r.requiresDataWipe },
        { header: 'Loan pool eligible', value: (r) => r.isLoanPoolEligible },
        { header: 'Desk bound', value: (r) => r.isDeskBound },
        { header: 'Archived at', value: (r) => r.archivedAt, type: 'date' },
      ],
    });
  }

  async tagSequences(): Promise<TagSequenceResponse[]> {
    const rows = await this.prisma.client.tagSequence.findMany({ orderBy: { prefix: 'asc' } });
    const cats = await this.prisma.client.category.findMany({ where: { archivedAt: null, tagPrefix: { not: null } }, select: { id: true, tagPrefix: true } });
    const byPrefix = new Map(cats.map((c) => [(c.tagPrefix as string).toUpperCase(), c.id]));
    return rows.map((r) => ({ prefix: r.prefix, nextValue: r.nextValue.toString(), categoryId: byPrefix.get(r.prefix.toUpperCase()) ?? null }));
  }

  // ---- writes -----------------------------------------------------------------------------------------------------

  private checkPrefix(prefix: string | null | undefined): string | null {
    if (prefix === null || prefix === undefined || prefix === '') return null;
    const p = prefix.trim().toUpperCase();
    if (!TAG_PREFIX_RE.test(p)) throw ApiError.validation([{ field: 'tagPrefix', message: 'tag prefix is 2 to 6 uppercase letters or digits' }]);
    return p;
  }

  /** Friendly 409 before the unique index (`uq_categories_tag_prefix`) gets to say it. */
  private async assertPrefixFree(prefix: string | null, selfId?: string): Promise<void> {
    if (!prefix) return;
    const clash = await this.prisma.client.category.findFirst({
      where: { tagPrefix: { equals: prefix, mode: 'insensitive' }, archivedAt: null, ...(selfId ? { id: { not: selfId } } : {}) },
      select: { id: true },
    });
    if (clash) throw ApiError.conflict('This tag prefix is used by another active category', { field: 'tagPrefix', existingId: clash.id });
  }

  private async assertRefs(parentId: string | null | undefined, roleId: string | null | undefined): Promise<void> {
    const db = this.prisma.client;
    if (parentId) {
      const p = await db.category.findUnique({ where: { id: parentId }, select: { archivedAt: true } });
      if (!p || p.archivedAt) throw ApiError.validation([{ field: 'parentId', message: 'unknown or archived parent category' }]);
    }
    if (roleId && !(await db.role.findFirst({ where: { id: roleId, archivedAt: null }, select: { id: true } }))) {
      throw ApiError.validation([{ field: 'managedByRoleId', message: 'unknown role' }]);
    }
  }

  async create(body: CreateCategoryBody, p: Principal): Promise<CategoryResponse> {
    const name = checkedName(body.name);
    const tagPrefix = this.checkPrefix(body.tagPrefix);
    if (body.kind === 'ASSET') {
      const fields: { field: string; message: string }[] = [];
      if (!tagPrefix) fields.push({ field: 'tagPrefix', message: 'an ASSET category needs a tag prefix' });
      if (!body.usefulLifeMonths) fields.push({ field: 'usefulLifeMonths', message: 'an ASSET category needs a useful life of 1 to 600 months' });
      if (fields.length) throw ApiError.validation(fields);
    }
    await this.assertRefs(body.parentId, body.managedByRoleId);
    await this.assertPrefixFree(tagPrefix);
    const id = await this.prisma.runInTx(async () => {
      const row = await this.prisma.client.category.create({
        data: {
          name,
          kind: body.kind,
          parentId: body.parentId ?? null,
          tagPrefix,
          usefulLifeMonths: body.usefulLifeMonths ?? null,
          depreciationMethod: body.depreciationMethod ?? 'STRAIGHT_LINE',
          salvagePercent: body.salvagePercent ?? 0,
          requiresDataWipe: body.requiresDataWipe ?? false,
          isLoanPoolEligible: body.isLoanPoolEligible ?? false,
          isDeskBound: body.isDeskBound ?? false,
          managedByRoleId: body.managedByRoleId ?? null,
          sortOrder: body.sortOrder ?? 0,
        },
      });
      if (tagPrefix) await this.tags.ensure(tagPrefix);
      await this.audit.record({ action: AuditAction.MASTER_CREATE, entityType: 'category', entityId: row.id, after: pickKeys(row, SNAP) });
      return row.id;
    });
    return this.get(id, p);
  }

  async update(id: string, body: UpdateCategoryBody, p: Principal): Promise<CategoryResponse> {
    await this.prisma.runInTx(async () => {
      const db = this.prisma.client;
      const cur = await db.category.findUnique({ where: { id } });
      if (!cur) throw ApiError.notFound('Category');
      const next: Record<string, unknown> = {};
      if (body.name !== undefined) next.name = checkedName(body.name);
      if (body.kind !== undefined) next.kind = body.kind;
      if (body.parentId !== undefined) next.parentId = body.parentId;
      if (body.usefulLifeMonths !== undefined) next.usefulLifeMonths = body.usefulLifeMonths;
      if (body.depreciationMethod !== undefined) next.depreciationMethod = body.depreciationMethod;
      if (body.tagPrefix !== undefined) next.tagPrefix = this.checkPrefix(upperPrefix(body.tagPrefix));
      if (body.salvagePercent !== undefined) next.salvagePercent = body.salvagePercent;
      for (const k of ['requiresDataWipe', 'isLoanPoolEligible', 'isDeskBound', 'managedByRoleId', 'sortOrder'] as const) if (body[k] !== undefined) next[k] = body[k];
      // salvagePercent compares as a number against the stored Decimal
      const current: Record<string, unknown> = { ...cur, salvagePercent: Number(cur.salvagePercent) };
      const keys = changedKeys(current, next);
      if (keys.length === 0) return;
      if (keys.includes('kind')) {
        const [models, licenses] = await Promise.all([db.itemModel.count({ where: { categoryId: id } }), db.softwareLicense.count({ where: { categoryId: id } })]);
        if (models + licenses > 0) throw new ApiError('IN_USE', 'The kind of a category cannot change once it has item models or licenses', { rule: 'BR-141', itemModels: models, licenses });
      }
      if (keys.includes('parentId')) {
        await this.assertRefs(next.parentId as string | null, undefined);
        if (next.parentId && (await this.tree.subtree(id)).includes(next.parentId as string)) {
          throw ApiError.conflict('A category cannot be moved under itself or one of its descendants', { rule: 'BR-147', categoryId: id });
        }
      }
      if (keys.includes('tagPrefix')) await this.assertPrefixFree(next.tagPrefix as string | null, id);
      if (keys.includes('managedByRoleId')) await this.assertRefs(undefined, next.managedByRoleId as string | null);
      const kind = (next.kind as string | undefined) ?? cur.kind;
      const prefix = 'tagPrefix' in next ? (next.tagPrefix as string | null) : cur.tagPrefix;
      const life = 'usefulLifeMonths' in next ? (next.usefulLifeMonths as number | null) : cur.usefulLifeMonths;
      if (kind === 'ASSET' && (!prefix || !life)) {
        throw ApiError.validation([
          ...(!prefix ? [{ field: 'tagPrefix', message: 'an ASSET category needs a tag prefix' }] : []),
          ...(!life ? [{ field: 'usefulLifeMonths', message: 'an ASSET category needs a useful life of 1 to 600 months' }] : []),
        ]);
      }
      const row = await db.category.update({ where: { id }, data: Object.fromEntries(keys.map((k) => [k, next[k]])) });
      if (keys.includes('tagPrefix') && row.tagPrefix) await this.tags.ensure(row.tagPrefix);
      await this.audit.record({ action: AuditAction.MASTER_UPDATE, entityType: 'category', entityId: id, before: pickKeys(cur, keys), after: pickKeys(row, keys) });
    });
    return this.get(id, p);
  }

  async archive(id: string, reason: string, p: Principal): Promise<CategoryResponse> {
    await this.prisma.runInTx(async () => {
      const db = this.prisma.client;
      const cur = await db.category.findUnique({ where: { id } });
      if (!cur) throw ApiError.notFound('Category');
      if (cur.archivedAt) return;
      const [children, models, licenses] = await Promise.all([
        db.category.count({ where: { parentId: id, archivedAt: null } }),
        db.itemModel.count({ where: { categoryId: id, archivedAt: null } }),
        db.softwareLicense.count({ where: { categoryId: id, archivedAt: null } }),
      ]);
      if (children + models + licenses > 0) throw new ApiError('IN_USE', 'The category is in use and cannot be archived', { activeChildren: children, itemModels: models, licenses });
      const row = await db.category.update({ where: { id }, data: { archivedAt: new Date() } });
      await this.audit.record({ action: AuditAction.MASTER_ARCHIVE, entityType: 'category', entityId: id, before: pickKeys(cur, SNAP), after: pickKeys(row, SNAP), reason });
    });
    return this.get(id, p);
  }

  async restore(id: string, p: Principal): Promise<CategoryResponse> {
    await this.prisma.runInTx(async () => {
      const db = this.prisma.client;
      const cur = await db.category.findUnique({ where: { id }, include: { parent: { select: { archivedAt: true } } } });
      if (!cur) throw ApiError.notFound('Category');
      if (!cur.archivedAt) return;
      if (cur.parent?.archivedAt) throw ApiError.businessRule('BR-139', 'Restore the parent category first');
      await db.category.update({ where: { id }, data: { archivedAt: null } });
      await this.audit.record({ action: AuditAction.MASTER_UPDATE, entityType: 'category', entityId: id, before: { archivedAt: cur.archivedAt }, after: { archivedAt: null, restored: true } });
    });
    return this.get(id, p);
  }
}
