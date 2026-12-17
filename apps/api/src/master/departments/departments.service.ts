import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { AuditAction } from '../../audit/audit-actions';
import { AuditService } from '../../audit/audit.service';
import { ApiError } from '../../common/api-error';
import { Page, parsePagination, parseSort, toPage } from '../../common/pagination';
import { Principal } from '../../common/permissions';
import { PrismaService } from '../../prisma/prisma.service';
import { CsvExportService } from '../csv/csv-export.service';
import { archivedClause, changedKeys, checkedName, filtersOf, MAX_EXPORT_ROWS, orderBy, pickKeys } from '../master.util';
import type { BulkDepartmentBody, CreateDepartmentBody, DepartmentResponse, ListDepartmentsQuery, UpdateDepartmentBody } from './departments.dto';

type Row = Prisma.DepartmentGetPayload<{ include: { head: { select: { id: true; name: true } } } }>;
const INCLUDE = { head: { select: { id: true, name: true } } } as const;
const SORTS = ['name', 'code', 'createdAt'] as const;
const FILTERS = ['archived', 'headId', 'isProductTeam'] as const;
const SNAP = ['code', 'name', 'headId', 'parentId', 'isProductTeam', 'defaultKitId', 'archivedAt'];

/** Departments (FR-MDS-001, FR-MDS-007, FR-MDS-008). Archived, never deleted. */
@Injectable()
export class DepartmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly csv: CsvExportService,
  ) {}

  private where(q: { q?: string; filter?: Record<string, unknown> }): Prisma.DepartmentWhereInput {
    const f = filtersOf(q, FILTERS);
    const and: Prisma.DepartmentWhereInput[] = [archivedClause(f)];
    if (q.q) and.push({ OR: [{ name: { contains: q.q, mode: 'insensitive' } }, { code: { contains: q.q, mode: 'insensitive' } }] });
    if (f.headId) and.push({ headId: { in: f.headId } });
    if (f.isProductTeam) and.push({ isProductTeam: f.isProductTeam[0] === 'true' });
    return { AND: and };
  }

  private async counts(ids: string[]): Promise<Map<string, number>> {
    const rows = await this.prisma.client.user.groupBy({ by: ['departmentId'], where: { departmentId: { in: ids }, status: { in: ['ACTIVE', 'NOTICE'] } }, _count: { _all: true } });
    return new Map(rows.map((r) => [r.departmentId as string, r._count._all]));
  }

  private view(r: Row, count: number): DepartmentResponse {
    return {
      id: r.id,
      code: r.code,
      name: r.name,
      headId: r.headId,
      headName: r.head?.name ?? null,
      parentId: r.parentId,
      isProductTeam: r.isProductTeam,
      defaultKitId: r.defaultKitId,
      activeUserCount: count,
      archivedAt: r.archivedAt?.toISOString() ?? null,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    };
  }

  async list(q: ListDepartmentsQuery): Promise<Page<DepartmentResponse>> {
    const paging = parsePagination(q);
    const sort = parseSort(q.sort, SORTS, [{ field: 'name', direction: 'asc' }]);
    const where = this.where(q);
    const db = this.prisma.client;
    const [total, rows] = await Promise.all([db.department.count({ where }), db.department.findMany({ where, include: INCLUDE, orderBy: orderBy(sort), skip: paging.skip, take: paging.take })]);
    const counts = await this.counts(rows.map((r) => r.id));
    return toPage(
      rows.map((r) => this.view(r, counts.get(r.id) ?? 0)),
      total,
      paging,
    );
  }

  async get(id: string): Promise<DepartmentResponse> {
    const r = await this.prisma.client.department.findUnique({ where: { id }, include: INCLUDE });
    if (!r) throw ApiError.notFound('Department');
    return this.view(r, (await this.counts([id])).get(id) ?? 0);
  }

  async export(q: { q?: string; sort?: string; filter?: Record<string, unknown> }, res: import('express').Response): Promise<void> {
    const sort = parseSort(q.sort, SORTS, [{ field: 'name', direction: 'asc' }]);
    const rows = await this.prisma.client.department.findMany({ where: this.where(q), include: INCLUDE, orderBy: orderBy(sort), take: MAX_EXPORT_ROWS + 1 });
    if (rows.length > MAX_EXPORT_ROWS) throw ApiError.validation([{ field: 'filter', message: `export is limited to ${MAX_EXPORT_ROWS} rows; narrow the filters` }]);
    await this.csv.respond(res, {
      entity: 'departments',
      fileName: 'departments',
      filters: { q: q.q, filter: q.filter },
      rows,
      columns: [
        { header: 'Code', value: (r) => r.code },
        { header: 'Name', value: (r) => r.name },
        { header: 'Head', value: (r) => r.head?.name },
        { header: 'Product team', value: (r) => r.isProductTeam },
        { header: 'Archived at', value: (r) => r.archivedAt, type: 'date' },
      ],
    });
  }

  private async assertHead(headId: string | null | undefined): Promise<void> {
    if (!headId) return;
    const u = await this.prisma.client.user.findUnique({ where: { id: headId }, select: { status: true } });
    if (!u) throw ApiError.validation([{ field: 'headId', message: 'unknown user' }]);
    if (u.status !== 'ACTIVE') throw ApiError.validation([{ field: 'headId', message: 'the head must be an ACTIVE user' }]);
  }

  private async assertRefs(body: { parentId?: string | null; defaultKitId?: string | null }, selfId?: string): Promise<void> {
    const db = this.prisma.client;
    if (body.parentId) {
      if (body.parentId === selfId) throw ApiError.conflict('A department cannot be its own parent', { rule: 'BR-147' });
      const p = await db.department.findUnique({ where: { id: body.parentId }, select: { archivedAt: true, parentId: true } });
      if (!p || p.archivedAt) throw ApiError.validation([{ field: 'parentId', message: 'unknown or archived department' }]);
      if (selfId) {
        for (let cur: string | null = p.parentId, i = 0; cur && i < 50; i++) {
          if (cur === selfId) throw ApiError.conflict('The department tree cannot form a loop', { rule: 'BR-147' });
          cur = (await db.department.findUnique({ where: { id: cur }, select: { parentId: true } }))?.parentId ?? null;
        }
      }
    }
    if (body.defaultKitId && !(await db.kit.findUnique({ where: { id: body.defaultKitId }, select: { id: true } }))) {
      throw ApiError.validation([{ field: 'defaultKitId', message: 'unknown kit' }]);
    }
  }

  private async codeFor(name: string): Promise<string> {
    const base =
      name
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, '')
        .slice(0, 8) || 'DEPT';
    for (let i = 0; i < 100; i++) {
      const code = i === 0 ? base : `${base}${i + 1}`;
      if (!(await this.prisma.client.department.findFirst({ where: { code: { equals: code, mode: 'insensitive' }, archivedAt: null }, select: { id: true } }))) return code;
    }
    return `${base}${Date.now() % 100000}`;
  }

  async create(body: CreateDepartmentBody): Promise<DepartmentResponse> {
    const name = checkedName(body.name);
    await this.assertHead(body.headId);
    await this.assertRefs(body);
    const code = body.code ?? (await this.codeFor(name));
    const id = await this.prisma.runInTx(async () => {
      const row = await this.prisma.client.department.create({
        data: { code, name, headId: body.headId ?? null, parentId: body.parentId ?? null, defaultKitId: body.defaultKitId ?? null, isProductTeam: body.isProductTeam ?? false },
      });
      await this.audit.record({ action: AuditAction.MASTER_CREATE, entityType: 'department', entityId: row.id, after: pickKeys(row, SNAP) });
      return row.id;
    });
    return this.get(id);
  }

  async update(id: string, body: UpdateDepartmentBody): Promise<DepartmentResponse> {
    const cur = await this.prisma.client.department.findUnique({ where: { id } });
    if (!cur) throw ApiError.notFound('Department');
    const next: Record<string, unknown> = {};
    if (body.name !== undefined) next.name = checkedName(body.name);
    if (body.code !== undefined) next.code = body.code;
    if (body.headId !== undefined) next.headId = body.headId;
    if (body.parentId !== undefined) next.parentId = body.parentId;
    if (body.defaultKitId !== undefined) next.defaultKitId = body.defaultKitId;
    if (body.isProductTeam !== undefined) next.isProductTeam = body.isProductTeam;
    const keys = changedKeys(cur as unknown as Record<string, unknown>, next);
    if (keys.length === 0) return this.get(id);
    if (keys.includes('headId')) await this.assertHead(next.headId as string | null);
    await this.assertRefs(
      { parentId: keys.includes('parentId') ? (next.parentId as string | null) : undefined, defaultKitId: keys.includes('defaultKitId') ? (next.defaultKitId as string | null) : undefined },
      id,
    );
    await this.prisma.runInTx(async () => {
      const data = Object.fromEntries(keys.map((k) => [k, next[k]]));
      const row = await this.prisma.client.department.update({ where: { id }, data });
      await this.audit.record({ action: AuditAction.MASTER_UPDATE, entityType: 'department', entityId: id, before: pickKeys(cur, keys), after: pickKeys(row, keys) });
    });
    return this.get(id);
  }

  /** Alternative flow 2 of 3.2: a department with ACTIVE users cannot be archived; the count is returned. */
  async archive(id: string, reason: string): Promise<DepartmentResponse> {
    await this.prisma.runInTx(async () => {
      const db = this.prisma.client;
      const cur = await db.department.findUnique({ where: { id } });
      if (!cur) throw ApiError.notFound('Department');
      if (cur.archivedAt) return;
      const activeUsers = await db.user.count({ where: { departmentId: id, status: { in: ['ACTIVE', 'NOTICE'] } } });
      const children = await db.department.count({ where: { parentId: id, archivedAt: null } });
      if (activeUsers > 0 || children > 0) {
        throw new ApiError('IN_USE', 'The department is in use and cannot be archived', {
          activeUsers,
          activeChildDepartments: children,
          hint: 'Move the users with the bulk department change first',
        });
      }
      const row = await db.department.update({ where: { id }, data: { archivedAt: new Date() } });
      await this.audit.record({ action: AuditAction.MASTER_ARCHIVE, entityType: 'department', entityId: id, before: pickKeys(cur, SNAP), after: pickKeys(row, SNAP), reason });
    });
    return this.get(id);
  }

  async restore(id: string): Promise<DepartmentResponse> {
    await this.prisma.runInTx(async () => {
      const db = this.prisma.client;
      const cur = await db.department.findUnique({ where: { id } });
      if (!cur) throw ApiError.notFound('Department');
      if (!cur.archivedAt) return;
      const row = await db.department.update({ where: { id }, data: { archivedAt: null } });
      await this.audit.record({ action: AuditAction.MASTER_UPDATE, entityType: 'department', entityId: id, before: { archivedAt: cur.archivedAt }, after: { archivedAt: null, restored: true } });
      void row;
    });
    return this.get(id);
  }

  /** FR-AUTH-035: `POST /users/bulk-department`, all or nothing, one `user.bulk_department` audit row per user. */
  async bulkChange(body: BulkDepartmentBody, _principal: Principal): Promise<{ changed: number; unchanged: number }> {
    const ids = [...new Set(body.userIds)];
    return this.prisma.runInTx(async () => {
      const db = this.prisma.client;
      const dept = await db.department.findUnique({ where: { id: body.departmentId } });
      if (!dept) throw ApiError.notFound('Department');
      if (dept.archivedAt) throw ApiError.businessRule('BULK_DEPARTMENT', 'The target department is archived');
      const users = await db.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, status: true, departmentId: true, anonymisedAt: true } });
      const byId = new Map(users.map((u) => [u.id, u]));
      const failures: { userId: string; message: string }[] = [];
      for (const id of ids) {
        const u = byId.get(id);
        if (!u) failures.push({ userId: id, message: 'unknown user' });
        else if (u.anonymisedAt || u.status === 'INACTIVE') failures.push({ userId: id, message: 'the user is inactive' });
      }
      if (failures.length) throw ApiError.businessRule('BULK_DEPARTMENT', 'Some users cannot be moved; nothing was changed', { failures });
      const moving = users.filter((u) => u.departmentId !== dept.id);
      for (const u of moving) {
        await db.user.update({ where: { id: u.id }, data: { departmentId: dept.id } });
        await this.audit.record({
          action: AuditAction.USER_BULK_DEPARTMENT,
          entityType: 'user',
          entityId: u.id,
          before: { departmentId: u.departmentId },
          after: { departmentId: dept.id },
          reason: body.reason,
        });
      }
      return { changed: moving.length, unchanged: users.length - moving.length };
    });
  }
}
