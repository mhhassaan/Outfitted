import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { AuditAction } from '../../audit/audit-actions';
import { AuditService } from '../../audit/audit.service';
import { ApiError } from '../../common/api-error';
import { Page, parsePagination, parseSort, toPage } from '../../common/pagination';
import { PrismaService } from '../../prisma/prisma.service';
import { archivedClause, checkedName, filtersOf, orderBy, uuidFilter } from '../master.util';
import type { KitBody, KitResponse, ListKitsQuery } from './kits.dto';

const INCLUDE = {
  baseKit: { select: { name: true } },
  department: { select: { name: true } },
  role: { select: { name: true } },
  kitItemsByKit: {
    orderBy: { createdAt: 'asc' as const },
    include: { itemModel: { select: { name: true, manufacturer: true } }, softwareLicense: { select: { name: true } } },
  },
} satisfies Prisma.KitInclude;
type Row = Prisma.KitGetPayload<{ include: typeof INCLUDE }>;
const SORTS = ['name', 'createdAt'] as const;
const FILTERS = ['archived', 'departmentId', 'roleId'] as const;

/** Joiner kits (FR-CFG-020, SCR-67): archived, never deleted, so past joiner requests keep their kit. */
@Injectable()
export class KitsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private view(r: Row): KitResponse {
    return {
      id: r.id,
      name: r.name,
      description: r.description,
      baseKitId: r.baseKitId,
      baseKitName: r.baseKit?.name ?? null,
      departmentId: r.departmentId,
      departmentName: r.department?.name ?? null,
      roleId: r.roleId,
      roleName: r.role?.name ?? null,
      preApproved: r.preApproved,
      employmentTypes: r.employmentTypes,
      items: r.kitItemsByKit.map((i) => ({
        id: i.id,
        itemModelId: i.itemModelId,
        softwareLicenseId: i.softwareLicenseId,
        name: i.itemModel ? `${i.itemModel.manufacturer ?? ''} ${i.itemModel.name}`.trim() : (i.softwareLicense?.name ?? 'Item'),
        quantity: i.quantity,
        deskBound: i.deskBound,
      })),
      archivedAt: r.archivedAt?.toISOString() ?? null,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    };
  }

  /** What the audit log keeps of a kit: its fields and a readable item list. */
  private snap(v: KitResponse): Record<string, unknown> {
    return {
      name: v.name,
      description: v.description,
      baseKit: v.baseKitName,
      department: v.departmentName,
      role: v.roleName,
      preApproved: v.preApproved,
      employmentTypes: v.employmentTypes,
      items: v.items.map((i) => ({ item: i.name, quantity: i.quantity, deskBound: i.deskBound })),
      archivedAt: v.archivedAt,
    };
  }

  async list(q: ListKitsQuery): Promise<Page<KitResponse>> {
    const paging = parsePagination(q);
    const sort = parseSort(q.sort, SORTS, [{ field: 'name', direction: 'asc' }]);
    const f = filtersOf(q, FILTERS);
    const and: Prisma.KitWhereInput[] = [archivedClause(f)];
    if (q.q) and.push({ name: { contains: q.q, mode: 'insensitive' } });
    const dep = uuidFilter(f, 'departmentId');
    if (dep) and.push({ departmentId: { in: dep } });
    const role = uuidFilter(f, 'roleId');
    if (role) and.push({ roleId: { in: role } });
    const where: Prisma.KitWhereInput = { AND: and };
    const db = this.prisma.client;
    const [total, rows] = await Promise.all([db.kit.count({ where }), db.kit.findMany({ where, include: INCLUDE, orderBy: orderBy(sort), skip: paging.skip, take: paging.take })]);
    return toPage(
      rows.map((r) => this.view(r)),
      total,
      paging,
    );
  }

  async get(id: string): Promise<KitResponse> {
    const r = await this.prisma.client.kit.findUnique({ where: { id }, include: INCLUDE });
    if (!r) throw ApiError.notFound('Kit');
    return this.view(r);
  }

  private async checkBody(body: KitBody, selfId?: string): Promise<void> {
    const db = this.prisma.client;
    const problems: { field: string; message: string }[] = [];
    if (await db.kit.findFirst({ where: { name: { equals: checkedName(body.name), mode: 'insensitive' }, archivedAt: null, ...(selfId ? { id: { not: selfId } } : {}) }, select: { id: true } })) {
      throw ApiError.conflict('A kit with this name already exists', { field: 'name' });
    }
    if (body.departmentId && !(await db.department.findFirst({ where: { id: body.departmentId, archivedAt: null }, select: { id: true } })))
      problems.push({ field: 'departmentId', message: 'unknown or archived department' });
    if (body.roleId && !(await db.role.findUnique({ where: { id: body.roleId }, select: { id: true } }))) problems.push({ field: 'roleId', message: 'unknown role' });
    if (body.baseKitId) {
      if (selfId && body.baseKitId === selfId) problems.push({ field: 'baseKitId', message: 'a kit cannot be its own base' });
      else {
        const base = await db.kit.findUnique({ where: { id: body.baseKitId }, select: { archivedAt: true, baseKitId: true } });
        if (!base || base.archivedAt) problems.push({ field: 'baseKitId', message: 'unknown or archived kit' });
        else if (selfId) {
          for (let cur: string | null = base.baseKitId, i = 0; cur && i < 10; i++) {
            if (cur === selfId) {
              problems.push({ field: 'baseKitId', message: 'the base kits cannot form a loop' });
              break;
            }
            cur = (await db.kit.findUnique({ where: { id: cur }, select: { baseKitId: true } }))?.baseKitId ?? null;
          }
        }
      }
    }
    const seen = new Set<string>();
    for (const [i, it] of body.items.entries()) {
      const field = `items[${i}]`;
      if (!!it.itemModelId === !!it.softwareLicenseId) {
        problems.push({ field, message: 'give exactly one of itemModelId and softwareLicenseId' });
        continue;
      }
      const key = it.itemModelId ? `m:${it.itemModelId}` : `s:${it.softwareLicenseId}`;
      if (seen.has(key)) problems.push({ field, message: 'the same item is listed twice' });
      seen.add(key);
      if (it.itemModelId && !(await db.itemModel.findFirst({ where: { id: it.itemModelId, archivedAt: null }, select: { id: true } })))
        problems.push({ field, message: 'unknown or archived item model' });
      if (it.softwareLicenseId && !(await db.softwareLicense.findFirst({ where: { id: it.softwareLicenseId, archivedAt: null }, select: { id: true } })))
        problems.push({ field, message: 'unknown or archived license' });
    }
    if (problems.length) throw ApiError.validation(problems);
  }

  private data(body: KitBody) {
    return {
      name: checkedName(body.name),
      description: body.description?.trim() || null,
      baseKitId: body.baseKitId ?? null,
      departmentId: body.departmentId ?? null,
      roleId: body.roleId ?? null,
      preApproved: body.preApproved,
      ...(body.employmentTypes ? { employmentTypes: [...new Set(body.employmentTypes)] } : {}),
    };
  }

  private items(body: KitBody) {
    return body.items.map((i) => ({ itemModelId: i.itemModelId ?? null, softwareLicenseId: i.softwareLicenseId ?? null, quantity: i.quantity, deskBound: i.deskBound ?? false }));
  }

  async create(body: KitBody): Promise<KitResponse> {
    await this.checkBody(body);
    const id = await this.prisma.runInTx(async () => {
      const row = await this.prisma.client.kit.create({ data: { ...this.data(body), kitItemsByKit: { create: this.items(body) } }, select: { id: true } });
      await this.audit.record({ action: AuditAction.KIT_CREATE, entityType: 'kit', entityId: row.id, after: this.snap(await this.get(row.id)) });
      return row.id;
    });
    return this.get(id);
  }

  async update(id: string, body: KitBody): Promise<KitResponse> {
    const before = await this.get(id);
    if (before.archivedAt) throw ApiError.conflict('An archived kit cannot be edited', { field: 'archivedAt' });
    await this.checkBody(body, id);
    await this.prisma.runInTx(async () => {
      const db = this.prisma.client;
      await db.kitItem.deleteMany({ where: { kitId: id } });
      await db.kit.update({ where: { id }, data: { ...this.data(body), kitItemsByKit: { create: this.items(body) } } });
      await this.audit.record({ action: AuditAction.KIT_UPDATE, entityType: 'kit', entityId: id, before: this.snap(before), after: this.snap(await this.get(id)) });
    });
    return this.get(id);
  }

  async archive(id: string): Promise<KitResponse> {
    const before = await this.get(id);
    if (before.archivedAt) return before;
    const db = this.prisma.client;
    const [departments, derived] = await Promise.all([
      db.department.findMany({ where: { defaultKitId: id, archivedAt: null }, select: { name: true } }),
      db.kit.findMany({ where: { baseKitId: id, archivedAt: null }, select: { name: true } }),
    ]);
    if (departments.length || derived.length) {
      throw new ApiError('IN_USE', 'The kit is in use and cannot be archived', {
        defaultKitOfDepartments: departments.map((d) => d.name),
        baseOfKits: derived.map((k) => k.name),
        hint: 'Pick another default kit or base kit first',
      });
    }
    await this.prisma.runInTx(async () => {
      await this.prisma.client.kit.update({ where: { id }, data: { archivedAt: new Date() } });
      await this.audit.record({ action: AuditAction.KIT_ARCHIVE, entityType: 'kit', entityId: id, before: this.snap(before), after: this.snap(await this.get(id)) });
    });
    return this.get(id);
  }
}
