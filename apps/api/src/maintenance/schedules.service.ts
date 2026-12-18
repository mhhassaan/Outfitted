import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { dateOnly } from '../assets/asset-view';
import { FlatQuery } from '../assets/flat-query';
import { AuditAction } from '../audit/audit-actions';
import { AuditService } from '../audit/audit.service';
import { ApiError } from '../common/api-error';
import { Page, parseFilters, parsePagination, parseSort, toPage } from '../common/pagination';
import { PrismaService } from '../prisma/prisma.service';
import type { CreateScheduleBody, UpdateScheduleBody } from './maintenance.dto';
import { TicketsQueryService } from './tickets-query.service';
import { addDays } from './ticket-math';

const INCLUDE = {
  asset: { select: { id: true, tag: true, itemModel: { select: { name: true } } } },
  category: { select: { id: true, name: true } },
  assignee: { select: { id: true, name: true } },
  vendor: { select: { id: true, name: true } },
} satisfies Prisma.MaintenanceScheduleInclude;
type ScheduleRow = Prisma.MaintenanceScheduleGetPayload<{ include: typeof INCLUDE }>;

export function toScheduleView(s: ScheduleRow) {
  const next = dateOnly(s.nextDueDate) as string;
  return {
    id: s.id,
    title: s.title,
    target: s.asset
      ? { type: 'ASSET' as const, id: s.asset.id, label: `${s.asset.tag} (${s.asset.itemModel.name})` }
      : { type: 'CATEGORY' as const, id: s.category?.id ?? '', label: s.category?.name ?? '' },
    assetId: s.assetId,
    categoryId: s.categoryId,
    checklist: s.checklist,
    intervalDays: s.intervalDays,
    nextDueDate: next,
    raiseOn: addDays(next, -s.leadDays),
    lastRunDate: dateOnly(s.lastRunDate),
    leadDays: s.leadDays,
    priority: s.priority,
    assignee: s.assignee,
    vendor: s.vendor,
    active: s.active,
    createdAt: s.createdAt.toISOString(),
    updatedAt: s.updatedAt.toISOString(),
  };
}

const snap = (s: ScheduleRow) => ({
  title: s.title,
  assetId: s.assetId,
  categoryId: s.categoryId,
  checklist: s.checklist,
  intervalDays: s.intervalDays,
  nextDueDate: dateOnly(s.nextDueDate),
  leadDays: s.leadDays,
  priority: s.priority,
  assigneeId: s.assigneeId,
  vendorId: s.vendorId,
  active: s.active,
});

/** Preventive schedules per asset or per category (FR-MNT-017). Never deleted: a schedule is paused (4.7). */
@Injectable()
export class SchedulesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly query: TicketsQueryService,
  ) {}

  private get db() {
    return this.prisma.client;
  }

  async list(q: FlatQuery): Promise<Page<ReturnType<typeof toScheduleView>>> {
    const pg = parsePagination(q);
    const f = parseFilters({ filter: q.filter ?? {} }, ['active', 'assetId', 'categoryId']);
    const sort = parseSort(q.sort, ['nextDueDate', 'title', 'intervalDays'], [{ field: 'nextDueDate', direction: 'asc' }]);
    const where: Prisma.MaintenanceScheduleWhereInput[] = [];
    if (f.active) where.push({ active: f.active[0] === 'true' });
    for (const key of ['assetId', 'categoryId'] as const) if (f[key]) where.push({ [key]: { in: f[key] } });
    const text = q.q?.trim();
    if (text)
      where.push({
        OR: [
          { title: { contains: text, mode: 'insensitive' } },
          { asset: { is: { tag: { contains: text, mode: 'insensitive' } } } },
          { category: { is: { name: { contains: text, mode: 'insensitive' } } } },
        ],
      });
    const orderBy = [...sort.map((s) => ({ [s.field]: s.direction })), { id: 'asc' }] as Prisma.MaintenanceScheduleOrderByWithRelationInput[];
    const [rows, total] = await Promise.all([
      this.db.maintenanceSchedule.findMany({ where: { AND: where }, include: INCLUDE, orderBy, skip: pg.skip, take: pg.take }),
      this.db.maintenanceSchedule.count({ where: { AND: where } }),
    ]);
    return toPage(rows.map(toScheduleView), total, pg);
  }

  async get(id: string) {
    const row = await this.db.maintenanceSchedule.findUnique({ where: { id }, include: INCLUDE });
    if (!row) throw ApiError.notFound('Maintenance schedule');
    return toScheduleView(row);
  }

  private async checkTarget(assetId?: string | null, categoryId?: string | null): Promise<void> {
    if (!!assetId === !!categoryId) throw ApiError.validation([{ field: 'assetId', message: 'give exactly one of assetId and categoryId' }]);
    if (assetId) {
      const a = await this.db.asset.findUnique({ where: { id: assetId }, select: { status: true } });
      if (!a) throw ApiError.validation([{ field: 'assetId', message: 'asset not found' }]);
      if (a.status === 'DISPOSED' || a.status === 'RETIRED') throw ApiError.conflict(`An asset that is ${a.status} cannot have a maintenance schedule`, { field: 'assetId' });
    } else {
      const c = await this.db.category.findUnique({ where: { id: categoryId as string }, select: { archivedAt: true } });
      if (!c) throw ApiError.validation([{ field: 'categoryId', message: 'category not found' }]);
      if (c.archivedAt) throw ApiError.validation([{ field: 'categoryId', message: 'category is archived' }]);
    }
  }

  private async checkPeople(assigneeId?: string | null, vendorId?: string | null): Promise<void> {
    if (assigneeId) await this.query.assertAssignee(assigneeId);
    if (vendorId && !(await this.db.vendor.findUnique({ where: { id: vendorId }, select: { id: true } }))) throw ApiError.validation([{ field: 'vendorId', message: 'vendor not found' }]);
  }

  async create(dto: CreateScheduleBody) {
    await this.checkTarget(dto.assetId, dto.categoryId);
    await this.checkPeople(dto.assigneeId, dto.vendorId);
    const id = await this.prisma.runInTx(async () => {
      const row = await this.db.maintenanceSchedule.create({
        data: {
          assetId: dto.assetId ?? null,
          categoryId: dto.categoryId ?? null,
          title: dto.title.trim(),
          checklist: dto.checklist?.trim() || null,
          intervalDays: dto.intervalDays,
          nextDueDate: new Date(`${dto.nextDueDate}T00:00:00Z`),
          leadDays: dto.leadDays ?? 3,
          priority: dto.priority ?? 'LOW',
          assigneeId: dto.assigneeId ?? null,
          vendorId: dto.vendorId ?? null,
        },
        include: INCLUDE,
      });
      await this.audit.record({ action: AuditAction.MASTER_CREATE, entityType: 'maintenance_schedule', entityId: row.id, after: snap(row) });
      return row.id;
    });
    return this.get(id);
  }

  async update(id: string, dto: UpdateScheduleBody) {
    await this.checkPeople(dto.assigneeId, dto.vendorId);
    await this.prisma.runInTx(async () => {
      const cur = await this.db.maintenanceSchedule.findUnique({ where: { id }, include: INCLUDE });
      if (!cur) throw ApiError.notFound('Maintenance schedule');
      const data: Prisma.MaintenanceScheduleUncheckedUpdateInput = {};
      if (dto.title !== undefined) data.title = dto.title.trim();
      if (dto.checklist !== undefined) data.checklist = dto.checklist?.trim() || null;
      if (dto.intervalDays !== undefined) data.intervalDays = dto.intervalDays;
      if (dto.nextDueDate !== undefined) data.nextDueDate = new Date(`${dto.nextDueDate}T00:00:00Z`);
      if (dto.leadDays !== undefined) data.leadDays = dto.leadDays;
      if (dto.priority !== undefined) data.priority = dto.priority;
      if (dto.assigneeId !== undefined) data.assigneeId = dto.assigneeId;
      if (dto.vendorId !== undefined) data.vendorId = dto.vendorId;
      if (dto.active !== undefined) data.active = dto.active;
      if (Object.keys(data).length === 0) throw ApiError.validation([{ field: 'title', message: 'nothing to change' }]);
      const row = await this.db.maintenanceSchedule.update({ where: { id }, data, include: INCLUDE });
      await this.audit.record({ action: AuditAction.MASTER_UPDATE, entityType: 'maintenance_schedule', entityId: id, before: snap(cur), after: snap(row) });
    });
    return this.get(id);
  }
}
