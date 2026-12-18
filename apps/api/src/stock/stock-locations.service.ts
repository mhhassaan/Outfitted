import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditAction } from '../audit/audit-actions';
import { AuditService } from '../audit/audit.service';
import { ApiError } from '../common/api-error';
import { ClockService } from '../common/clock.service';
import { PrismaService } from '../prisma/prisma.service';
import { CreateStockLocationBody, UpdateStockLocationBody } from './stock.dto';
import { FlatQuery } from '../assets/flat-query';
import { parseFilters } from '../common/pagination';

const LOC_SELECT = {
  id: true,
  name: true,
  kind: true,
  locationId: true,
  responsiblePersonId: true,
  responsibleName: true,
  archivedAt: true,
  location: { select: { id: true, name: true, floorNumber: true } },
  responsiblePerson: { select: { id: true, name: true } },
} satisfies Prisma.StockLocationSelect;
type LocRow = Prisma.StockLocationGetPayload<{ select: typeof LOC_SELECT }>;

export function toStockLocationView(l: LocRow) {
  return {
    id: l.id,
    name: l.name,
    kind: l.kind,
    locationId: l.locationId,
    location: l.location,
    floor: l.location?.floorNumber ?? null,
    responsiblePerson: l.responsiblePerson,
    responsibleName: l.responsibleName,
    archived: l.archivedAt !== null,
  };
}

/** Stock locations: stores and floor pantries (SRS FR-STK-001). */
@Injectable()
export class StockLocationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly clock: ClockService,
  ) {}

  private get db() {
    return this.prisma.client;
  }

  async list(q: FlatQuery) {
    const f = parseFilters(q as unknown as Record<string, unknown>, ['kind', 'floor', 'archived']);
    for (const k of f.kind ?? []) if (k !== 'STORE' && k !== 'PANTRY') throw new ApiError('INVALID_FILTER', 'filter[kind] is STORE or PANTRY', { field: 'filter[kind]' });
    const floors = (f.floor ?? []).map((x) => {
      if (!/^\d{1,3}$/.test(x)) throw new ApiError('INVALID_FILTER', 'filter[floor] is a floor number', { field: 'filter[floor]' });
      return Number(x);
    });
    const archived = f.archived?.[0] ?? 'false';
    const rows = await this.db.stockLocation.findMany({
      where: {
        ...(f.kind && { kind: { in: f.kind as ('STORE' | 'PANTRY')[] } }),
        ...(floors.length && { location: { floorNumber: { in: floors } } }),
        ...(archived === 'all' ? {} : archived === 'true' ? { archivedAt: { not: null } } : { archivedAt: null }),
      },
      select: LOC_SELECT,
      orderBy: [{ kind: 'asc' }, { name: 'asc' }],
    });
    return rows.map(toStockLocationView);
  }

  private async checkRefs(locationId?: string | null, personId?: string | null) {
    if (locationId) {
      const l = await this.db.location.findUnique({ where: { id: locationId }, select: { archivedAt: true } });
      if (!l || l.archivedAt) throw ApiError.validation([{ field: 'locationId', message: 'an active location is required' }]);
    }
    if (personId) {
      const u = await this.db.user.findUnique({ where: { id: personId }, select: { status: true } });
      if (!u || u.status === 'INACTIVE') throw ApiError.validation([{ field: 'responsiblePersonId', message: 'an active user is required' }]);
    }
  }

  private async assertNameFree(name: string, exceptId?: string) {
    const clash = await this.db.stockLocation.findFirst({ where: { name: { equals: name, mode: 'insensitive' }, archivedAt: null, ...(exceptId && { id: { not: exceptId } }) }, select: { id: true } });
    if (clash) throw ApiError.conflict(`A stock location named "${name}" already exists`, { field: 'name' });
  }

  async create(body: CreateStockLocationBody) {
    return this.prisma.runInTx(async () => {
      await this.checkRefs(body.locationId, body.responsiblePersonId);
      await this.assertNameFree(body.name);
      const row = await this.db.stockLocation.create({
        data: { name: body.name.trim(), kind: body.kind, locationId: body.locationId, responsiblePersonId: body.responsiblePersonId ?? null, responsibleName: body.responsibleName ?? null },
        select: LOC_SELECT,
      });
      await this.audit.record({ action: AuditAction.MASTER_CREATE, entityType: 'stock_location', entityId: row.id, after: toStockLocationView(row) });
      return toStockLocationView(row);
    });
  }

  async update(id: string, body: UpdateStockLocationBody) {
    return this.prisma.runInTx(async () => {
      const cur = await this.db.stockLocation.findUnique({ where: { id }, select: LOC_SELECT });
      if (!cur) throw ApiError.notFound('Stock location');
      await this.checkRefs(body.locationId, body.responsiblePersonId);
      if (body.name && body.name.toLowerCase() !== cur.name.toLowerCase()) await this.assertNameFree(body.name, id);
      const data: Prisma.StockLocationUncheckedUpdateInput = {
        ...(body.name !== undefined && { name: body.name.trim() }),
        ...(body.locationId !== undefined && { locationId: body.locationId }),
        ...(body.responsiblePersonId !== undefined && { responsiblePersonId: body.responsiblePersonId }),
        ...(body.responsibleName !== undefined && { responsibleName: body.responsibleName }),
      };
      let archiving = false;
      if (body.archived === true && !cur.archivedAt) {
        if (!body.reason) throw ApiError.validation([{ field: 'reason', message: 'archiving needs a reason' }]);
        const held = await this.db.stockLevel.count({ where: { stockLocationId: id, quantity: { gt: 0 } } });
        if (held > 0) throw new ApiError('IN_USE', 'The location still holds stock; move or adjust it first', { items: held });
        if (await this.db.stockCount.count({ where: { stockLocationId: id, status: { in: ['OPEN', 'SUBMITTED'] } } })) throw new ApiError('IN_USE', 'The location has an open stock count');
        data.archivedAt = this.clock.now();
        archiving = true;
      } else if (body.archived === false && cur.archivedAt) {
        await this.assertNameFree(cur.name, id);
        data.archivedAt = null;
      }
      if (!Object.keys(data).length) return toStockLocationView(cur);
      const row = await this.db.stockLocation.update({ where: { id }, data, select: LOC_SELECT });
      await this.audit.record({
        action: archiving ? AuditAction.MASTER_ARCHIVE : AuditAction.MASTER_UPDATE,
        entityType: 'stock_location',
        entityId: id,
        before: toStockLocationView(cur),
        after: toStockLocationView(row),
        reason: archiving ? body.reason : undefined,
      });
      return toStockLocationView(row);
    });
  }
}
