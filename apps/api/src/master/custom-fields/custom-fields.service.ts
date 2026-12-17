import { Injectable } from '@nestjs/common';
import type { CustomFieldDefinition, CustomFieldTarget, CustomFieldType, Prisma } from '@prisma/client';
import type { Response } from 'express';
import { AuditAction } from '../../audit/audit-actions';
import { AuditService } from '../../audit/audit.service';
import { ApiError } from '../../common/api-error';
import { Page, parsePagination, parseSort, toPage } from '../../common/pagination';
import { PrismaService } from '../../prisma/prisma.service';
import { CategoryTreeService } from '../categories/category-tree.service';
import { CsvExportService } from '../csv/csv-export.service';
import { archivedClause, changedKeys, enumFilter, filtersOf, MAX_EXPORT_ROWS, orderBy, pickKeys, uuidFilter } from '../master.util';
import { CustomFieldValidatorService } from './custom-field-validator.service';
import { FIELD_TARGETS, FIELD_TYPES } from './custom-fields.dto';
import type { CreateCustomFieldBody, CustomFieldResponse, EffectiveFieldResponse, ListCustomFieldsQuery, UpdateCustomFieldBody } from './custom-fields.dto';

const FILTERS = ['archived', 'categoryId', 'target', 'type'] as const;
const SORTS = ['sortOrder', 'key', 'label', 'createdAt'] as const;
const SNAP = ['categoryId', 'target', 'key', 'label', 'type', 'options', 'required', 'helpText', 'sortOrder', 'archivedAt'];

const view = (r: CustomFieldDefinition): CustomFieldResponse => ({
  id: r.id,
  categoryId: r.categoryId,
  target: r.target,
  key: r.key,
  label: r.label,
  type: r.type,
  options: Array.isArray(r.options) ? (r.options as string[]) : null,
  required: r.required,
  helpText: r.helpText,
  sortOrder: r.sortOrder,
  archivedAt: r.archivedAt?.toISOString() ?? null,
});

/** Custom field definitions (FR-CFG-004 to 010, BR-140). Values live in the `custom_fields` JSONB of the target table. */
@Injectable()
export class CustomFieldsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly csv: CsvExportService,
    private readonly tree: CategoryTreeService,
    private readonly validator: CustomFieldValidatorService,
  ) {}

  private where(q: { q?: string; filter?: Record<string, unknown> }): Prisma.CustomFieldDefinitionWhereInput {
    const f = filtersOf(q, FILTERS);
    const and: Prisma.CustomFieldDefinitionWhereInput[] = [archivedClause(f)];
    const cat = uuidFilter(f, 'categoryId');
    if (cat) and.push({ categoryId: { in: cat } });
    const target = enumFilter(f, 'target', FIELD_TARGETS);
    if (target) and.push({ target: { in: target } });
    const type = enumFilter(f, 'type', FIELD_TYPES);
    if (type) and.push({ type: { in: type } });
    if (q.q) and.push({ OR: [{ key: { contains: q.q, mode: 'insensitive' } }, { label: { contains: q.q, mode: 'insensitive' } }] });
    return { AND: and };
  }

  async list(q: ListCustomFieldsQuery): Promise<Page<CustomFieldResponse>> {
    const paging = parsePagination(q);
    const sort = parseSort(q.sort, SORTS, [
      { field: 'sortOrder', direction: 'asc' },
      { field: 'key', direction: 'asc' },
    ]);
    const where = this.where(q);
    const db = this.prisma.client;
    const [total, rows] = await Promise.all([db.customFieldDefinition.count({ where }), db.customFieldDefinition.findMany({ where, orderBy: orderBy(sort), skip: paging.skip, take: paging.take })]);
    return toPage(rows.map(view), total, paging);
  }

  async effective(categoryId: string, target: CustomFieldTarget = 'ASSET'): Promise<EffectiveFieldResponse[]> {
    if (!(await this.prisma.client.category.findUnique({ where: { id: categoryId }, select: { id: true } }))) throw ApiError.notFound('Category');
    return (await this.validator.definitions(categoryId, target)).map((d) => ({ ...view(d), inherited: d.inherited }));
  }

  async get(id: string): Promise<CustomFieldResponse> {
    const r = await this.prisma.client.customFieldDefinition.findUnique({ where: { id } });
    if (!r) throw ApiError.notFound('Custom field');
    return view(r);
  }

  async export(q: { q?: string; sort?: string; filter?: Record<string, unknown> }, res: Response): Promise<void> {
    const sort = parseSort(q.sort, SORTS, [{ field: 'sortOrder', direction: 'asc' }]);
    const rows = await this.prisma.client.customFieldDefinition.findMany({
      where: this.where(q),
      orderBy: orderBy(sort),
      include: { category: { select: { name: true } } },
      take: MAX_EXPORT_ROWS + 1,
    });
    if (rows.length > MAX_EXPORT_ROWS) throw ApiError.validation([{ field: 'filter', message: `export is limited to ${MAX_EXPORT_ROWS} rows; narrow the filters` }]);
    await this.csv.respond(res, {
      entity: 'custom-fields',
      fileName: 'custom-fields',
      filters: { q: q.q, filter: q.filter },
      rows,
      columns: [
        { header: 'Category', value: (r) => r.category.name },
        { header: 'Target', value: (r) => r.target },
        { header: 'Key', value: (r) => r.key },
        { header: 'Label', value: (r) => r.label },
        { header: 'Type', value: (r) => r.type },
        { header: 'Options', value: (r) => (Array.isArray(r.options) ? (r.options as string[]).join('|') : '') },
        { header: 'Required', value: (r) => r.required },
        { header: 'Archived at', value: (r) => r.archivedAt, type: 'date' },
      ],
    });
  }

  // ---- helpers ----------------------------------------------------------------------------------------------------

  private checkOptions(type: CustomFieldType, options: string[] | null | undefined): string[] | null {
    if (type !== 'DROPDOWN') {
      if (options && options.length) throw ApiError.validation([{ field: 'options', message: 'options apply to DROPDOWN fields only' }]);
      return null;
    }
    if (!options || options.length < 1 || options.length > 50) throw ApiError.validation([{ field: 'options', message: 'a DROPDOWN field needs 1 to 50 options' }]);
    const clean = options.map((o) => o.trim());
    if (clean.some((o) => o.length < 1 || o.length > 60)) throw ApiError.validation([{ field: 'options', message: 'each option is 1 to 60 characters' }]);
    if (new Set(clean.map((o) => o.toLowerCase())).size !== clean.length) throw ApiError.validation([{ field: 'options', message: 'options must be unique' }]);
    return clean;
  }

  /** Rows of the target table that hold a value for the key, in the category subtree. */
  private async savedValues(def: Pick<CustomFieldDefinition, 'categoryId' | 'target' | 'key'>, option?: string): Promise<number> {
    const ids = await this.tree.subtree(def.categoryId);
    const db = this.prisma.client;
    const present = option === undefined;
    const rows =
      def.target === 'ASSET'
        ? await db.$queryRaw<{ n: bigint }[]>`SELECT COUNT(*)::bigint AS n FROM assets a JOIN item_models m ON m.id = a.item_model_id
            WHERE m.category_id = ANY(${ids}::uuid[]) AND jsonb_exists(a.custom_fields, ${def.key}) AND (${present}::boolean OR a.custom_fields ->> ${def.key} = ${option ?? ''})`
        : def.target === 'ITEM_MODEL'
          ? await db.$queryRaw<{ n: bigint }[]>`SELECT COUNT(*)::bigint AS n FROM item_models m
            WHERE m.category_id = ANY(${ids}::uuid[]) AND jsonb_exists(m.custom_fields, ${def.key}) AND (${present}::boolean OR m.custom_fields ->> ${def.key} = ${option ?? ''})`
          : await db.$queryRaw<{ n: bigint }[]>`SELECT COUNT(*)::bigint AS n FROM software_licenses l
            WHERE l.category_id = ANY(${ids}::uuid[]) AND jsonb_exists(l.custom_fields, ${def.key}) AND (${present}::boolean OR l.custom_fields ->> ${def.key} = ${option ?? ''})`;
    return Number(rows[0].n);
  }

  /** Key unique in the category, its parents and its descendants for the same target (inherited keys count). */
  private async assertKeyFree(categoryId: string, target: CustomFieldTarget, key: string, selfId?: string): Promise<void> {
    const chain = new Set([...(await this.tree.ancestors(categoryId)), ...(await this.tree.subtree(categoryId))]);
    const clash = await this.prisma.client.customFieldDefinition.findFirst({
      where: { categoryId: { in: [...chain] }, target, key, archivedAt: null, ...(selfId ? { id: { not: selfId } } : {}) },
      select: { id: true, categoryId: true },
    });
    if (clash) throw ApiError.conflict('A field with this key exists in the category, a parent or a child category', { field: 'key', existingId: clash.id, categoryId: clash.categoryId });
  }

  // ---- writes -----------------------------------------------------------------------------------------------------

  async create(body: CreateCustomFieldBody): Promise<CustomFieldResponse> {
    const target = body.target ?? 'ASSET';
    const options = this.checkOptions(body.type, body.options);
    const id = await this.prisma.runInTx(async () => {
      const db = this.prisma.client;
      const cat = await db.category.findUnique({ where: { id: body.categoryId }, select: { archivedAt: true } });
      if (!cat || cat.archivedAt) throw ApiError.validation([{ field: 'categoryId', message: 'unknown or archived category' }]);
      await this.assertKeyFree(body.categoryId, target, body.key);
      const row = await db.customFieldDefinition.create({
        data: {
          categoryId: body.categoryId,
          target,
          key: body.key,
          label: body.label.trim(),
          type: body.type,
          options: options ?? undefined,
          required: body.required ?? false,
          helpText: body.helpText ?? null,
          sortOrder: body.sortOrder ?? 0,
        },
      });
      await this.audit.record({ action: AuditAction.CUSTOMFIELD_CREATE, entityType: 'custom_field_definition', entityId: row.id, after: pickKeys(row, SNAP) });
      return row.id;
    });
    return this.get(id);
  }

  async update(id: string, body: UpdateCustomFieldBody): Promise<CustomFieldResponse> {
    await this.prisma.runInTx(async () => {
      const db = this.prisma.client;
      const cur = await db.customFieldDefinition.findUnique({ where: { id } });
      if (!cur) throw ApiError.notFound('Custom field');
      const type = body.type ?? cur.type;
      const next: Record<string, unknown> = {};
      for (const k of ['key', 'type', 'required', 'helpText', 'sortOrder'] as const) if (body[k] !== undefined) next[k] = body[k];
      if (body.label !== undefined) next.label = body.label.trim();
      const keys = changedKeys(cur as unknown as Record<string, unknown>, next);
      if (keys.includes('type') || keys.includes('key')) {
        const n = await this.savedValues(cur);
        if (n > 0) throw ApiError.conflict(`The ${keys.includes('type') ? 'type' : 'key'} cannot change once values are saved; archive the field instead`, { rule: 'BR-140', savedValues: n });
      }
      if (type !== cur.type || body.options !== undefined) {
        next.options = this.checkOptions(type, body.options);
        if (changedKeys(cur as unknown as Record<string, unknown>, { options: next.options }).length) keys.push('options');
      }
      if (keys.length === 0) return;
      if (keys.includes('key')) await this.assertKeyFree(cur.categoryId, cur.target, next.key as string, id);
      if (keys.includes('options') && Array.isArray(cur.options)) {
        const removed = (cur.options as string[]).filter((o) => !(next.options as string[] | null)?.includes(o));
        for (const o of removed) {
          const n = await this.savedValues(cur, o);
          if (n > 0) throw ApiError.conflict(`The option "${o}" is used by saved values and cannot be removed`, { rule: 'BR-140', option: o, savedValues: n });
        }
      }
      const row = await db.customFieldDefinition.update({ where: { id }, data: Object.fromEntries(keys.map((k) => [k, next[k]])) as Prisma.CustomFieldDefinitionUncheckedUpdateInput });
      await this.audit.record({ action: AuditAction.CUSTOMFIELD_UPDATE, entityType: 'custom_field_definition', entityId: id, before: pickKeys(cur, keys), after: pickKeys(row, keys) });
    });
    return this.get(id);
  }

  async archive(id: string, reason: string): Promise<CustomFieldResponse> {
    await this.prisma.runInTx(async () => {
      const db = this.prisma.client;
      const cur = await db.customFieldDefinition.findUnique({ where: { id } });
      if (!cur) throw ApiError.notFound('Custom field');
      if (cur.archivedAt) return;
      const row = await db.customFieldDefinition.update({ where: { id }, data: { archivedAt: new Date() } });
      await this.audit.record({ action: AuditAction.CUSTOMFIELD_ARCHIVE, entityType: 'custom_field_definition', entityId: id, before: pickKeys(cur, SNAP), after: pickKeys(row, SNAP), reason });
    });
    return this.get(id);
  }
}
