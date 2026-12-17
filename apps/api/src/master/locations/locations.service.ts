import { Injectable } from '@nestjs/common';
import type { Location, LocationType, Prisma } from '@prisma/client';
import type { Response } from 'express';
import { AuditAction } from '../../audit/audit-actions';
import { AuditService } from '../../audit/audit.service';
import { ApiError } from '../../common/api-error';
import { Page, parsePagination, parseSort, toPage } from '../../common/pagination';
import { PrismaService } from '../../prisma/prisma.service';
import { CsvExportService } from '../csv/csv-export.service';
import { archivedClause, changedKeys, checkedName, enumFilter, filtersOf, MAX_EXPORT_ROWS, orderBy, pickKeys, uuidFilter } from '../master.util';
import { LOCATION_TYPES } from './locations.dto';
import type { CreateLocationBody, ListLocationsQuery, LocationDetailResponse, LocationNode, LocationResponse, UpdateLocationBody, VacantDesksQuery } from './locations.dto';

/** SITE, BUILDING, FLOOR, ROOM or AREA, DESK: a child must rank below its parent (an AREA may sit in a ROOM). */
const RANK: Record<LocationType, number> = { SITE: 0, BUILDING: 1, FLOOR: 2, ROOM: 3, AREA: 3, DESK: 4 };
export const MAX_LOCATION_DEPTH = 6;

/** null when `type` may sit under `parentType` (null parent = root), otherwise the reason. */
export function locationTypeProblem(type: LocationType, parentType: LocationType | null): string | null {
  if (type === 'SITE') return parentType ? 'a SITE is a root location and has no parent' : null;
  if (!parentType) return `a ${type} needs a parent location`;
  const ok = RANK[type] > RANK[parentType] || (type === 'AREA' && parentType === 'ROOM');
  return ok ? null : `a ${type} cannot sit under a ${parentType}`;
}
const FILTERS = ['archived', 'parentId', 'floor', 'type', 'site'] as const;
const SORTS = ['name', 'path', 'type', 'createdAt'] as const;
const SNAP = ['type', 'name', 'code', 'site', 'floorNumber', 'path', 'parentId', 'archivedAt'];

export const pathOf = (parentPath: string | null, name: string): string => `${parentPath ?? ''}/${name}`;

/** Locations tree (FR-MDS-002, 003, 009; BR-147). */
@Injectable()
export class LocationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly csv: CsvExportService,
  ) {}

  view(r: Location): LocationResponse {
    return { id: r.id, parentId: r.parentId, type: r.type, name: r.name, code: r.code, site: r.site, floorNumber: r.floorNumber, path: r.path, archivedAt: r.archivedAt?.toISOString() ?? null };
  }

  private where(q: { q?: string; filter?: Record<string, unknown> }): Prisma.LocationWhereInput {
    const f = filtersOf(q, FILTERS);
    const and: Prisma.LocationWhereInput[] = [archivedClause(f)];
    if (q.q) and.push({ OR: [{ name: { contains: q.q, mode: 'insensitive' } }, { code: { contains: q.q, mode: 'insensitive' } }, { path: { contains: q.q, mode: 'insensitive' } }] });
    const parent = uuidFilter(f, 'parentId');
    if (parent) and.push({ parentId: { in: parent } });
    const type = enumFilter(f, 'type', LOCATION_TYPES);
    if (type) and.push({ type: { in: type } });
    if (f.floor) {
      const nums = f.floor.map((x) => Number(x));
      if (nums.some((n) => !Number.isInteger(n))) throw new ApiError('INVALID_FILTER', 'filter[floor] must be an integer', { field: 'filter[floor]' });
      and.push({ floorNumber: { in: nums } });
    }
    if (f.site) and.push({ site: { in: f.site } });
    return { AND: and };
  }

  async list(q: ListLocationsQuery): Promise<Page<LocationResponse> | LocationNode[]> {
    if (q.tree === 'true') return this.tree(q);
    const paging = parsePagination(q);
    const sort = parseSort(q.sort, SORTS, [{ field: 'path', direction: 'asc' }]);
    const where = this.where(q);
    const db = this.prisma.client;
    const [total, rows] = await Promise.all([db.location.count({ where }), db.location.findMany({ where, orderBy: orderBy(sort), skip: paging.skip, take: paging.take })]);
    return toPage(
      rows.map((r) => this.view(r)),
      total,
      paging,
    );
  }

  private async tree(q: ListLocationsQuery): Promise<LocationNode[]> {
    const f = filtersOf(q, FILTERS);
    const rows = await this.prisma.client.location.findMany({ where: archivedClause(f), orderBy: [{ type: 'asc' }, { name: 'asc' }] });
    const nodes = new Map<string, LocationNode>(rows.map((r) => [r.id, { ...this.view(r), children: [] }]));
    const roots: LocationNode[] = [];
    for (const r of rows) {
      const n = nodes.get(r.id) as LocationNode;
      const parent = r.parentId ? nodes.get(r.parentId) : undefined;
      if (parent) parent.children.push(n);
      else roots.push(n);
    }
    const sortRec = (list: LocationNode[]) => {
      list.sort((a, b) => a.name.localeCompare(b.name));
      list.forEach((n) => sortRec(n.children));
    };
    sortRec(roots);
    return roots;
  }

  async get(id: string): Promise<LocationDetailResponse> {
    const db = this.prisma.client;
    const r = await db.location.findUnique({ where: { id } });
    if (!r) throw ApiError.notFound('Location');
    const [childCount, stockLocations] = await Promise.all([
      db.location.count({ where: { parentId: id, archivedAt: null } }),
      db.stockLocation.findMany({ where: { locationId: id, archivedAt: null }, select: { id: true, name: true, kind: true }, orderBy: { name: 'asc' } }),
    ]);
    return { ...this.view(r), childCount, stockLocations };
  }

  /** Desks with no assigned user and no open assignment (SRS 3.1, desk picker). */
  async vacantDesks(q: VacantDesksQuery): Promise<Page<LocationResponse>> {
    const paging = parsePagination(q);
    const f = filtersOf(q, ['parentId', 'floor', 'site']);
    const and: Prisma.LocationWhereInput[] = [
      { type: 'DESK', archivedAt: null },
      { usersByDeskLocation: { none: { status: { in: ['ACTIVE', 'NOTICE'] } } } },
      { assignmentsByLocation: { none: { returnedAt: null, voidedAt: null } } },
    ];
    const parent = uuidFilter(f, 'parentId');
    if (parent) {
      const all = await this.allParents();
      const ids = new Set<string>();
      for (const p of parent) for (const d of this.subtreeOf(all, p)) ids.add(d);
      and.push({ id: { in: [...ids] } });
    }
    if (f.floor) and.push({ floorNumber: { in: f.floor.map(Number).filter(Number.isInteger) } });
    if (f.site) and.push({ site: { in: f.site } });
    if (q.q) and.push({ OR: [{ name: { contains: q.q, mode: 'insensitive' } }, { path: { contains: q.q, mode: 'insensitive' } }] });
    const where: Prisma.LocationWhereInput = { AND: and };
    const [total, rows] = await Promise.all([
      this.prisma.client.location.count({ where }),
      this.prisma.client.location.findMany({ where, orderBy: { path: 'asc' }, skip: paging.skip, take: paging.take }),
    ]);
    return toPage(
      rows.map((r) => this.view(r)),
      total,
      paging,
    );
  }

  async export(q: { q?: string; sort?: string; filter?: Record<string, unknown> }, res: Response): Promise<void> {
    const sort = parseSort(q.sort, SORTS, [{ field: 'path', direction: 'asc' }]);
    const rows = await this.prisma.client.location.findMany({ where: this.where(q), orderBy: orderBy(sort), take: MAX_EXPORT_ROWS + 1 });
    if (rows.length > MAX_EXPORT_ROWS) throw ApiError.validation([{ field: 'filter', message: `export is limited to ${MAX_EXPORT_ROWS} rows; narrow the filters` }]);
    await this.csv.respond(res, {
      entity: 'locations',
      fileName: 'locations',
      filters: { q: q.q, filter: q.filter },
      rows,
      columns: [
        { header: 'Path', value: (r) => r.path },
        { header: 'Name', value: (r) => r.name },
        { header: 'Type', value: (r) => r.type },
        { header: 'Code', value: (r) => r.code },
        { header: 'Site', value: (r) => r.site },
        { header: 'Floor number', value: (r) => r.floorNumber, type: 'number' },
        { header: 'Archived at', value: (r) => r.archivedAt, type: 'date' },
      ],
    });
  }

  // ---- tree helpers -----------------------------------------------------------------------------------------------

  private async allParents(): Promise<Map<string, string | null>> {
    const rows = await this.prisma.client.location.findMany({ select: { id: true, parentId: true } });
    return new Map(rows.map((r) => [r.id, r.parentId]));
  }

  private subtreeOf(parents: Map<string, string | null>, rootId: string): string[] {
    const out = [rootId];
    for (let i = 0; i < out.length; i++) for (const [id, p] of parents) if (p === out[i] && !out.includes(id)) out.push(id);
    return out;
  }

  /** Levels from the root down to (and including) this location. */
  private depthOf(parents: Map<string, string | null>, id: string): number {
    let d = 0;
    for (let cur: string | null | undefined = id; cur && d < 100; cur = parents.get(cur)) d += 1;
    return d;
  }

  private height(parents: Map<string, string | null>, id: string): number {
    let max = 1;
    for (const [cid, p] of parents) if (p === id) max = Math.max(max, 1 + this.height(parents, cid));
    return max;
  }

  private assertTypeFits(type: LocationType, parent: { type: LocationType } | null, field = 'type'): void {
    const problem = locationTypeProblem(type, parent?.type ?? null);
    if (problem) throw ApiError.validation([{ field: type === 'SITE' || !parent ? 'parentId' : field, message: problem }]);
  }

  private cleanName(raw: string): string {
    const name = checkedName(raw);
    if (name.includes('/')) throw ApiError.validation([{ field: 'name', message: 'name must not contain "/"' }]);
    return name;
  }

  // ---- writes -----------------------------------------------------------------------------------------------------

  async create(body: CreateLocationBody): Promise<LocationDetailResponse> {
    const name = this.cleanName(body.name);
    const id = await this.prisma.runInTx(async () => {
      const db = this.prisma.client;
      const parent = body.parentId ? await db.location.findUnique({ where: { id: body.parentId } }) : null;
      if (body.parentId && (!parent || parent.archivedAt)) throw ApiError.validation([{ field: 'parentId', message: 'unknown or archived parent location' }]);
      this.assertTypeFits(body.type, parent);
      if (parent) {
        const depth = this.depthOf(await this.allParents(), parent.id) + 1;
        if (depth > MAX_LOCATION_DEPTH) throw ApiError.businessRule('BR-147', `The location tree has at most ${MAX_LOCATION_DEPTH} levels`);
      }
      const row = await db.location.create({
        data: {
          parentId: parent?.id ?? null,
          type: body.type,
          name,
          code: body.code ?? null,
          site: body.site ?? (body.type === 'SITE' ? name : (parent?.site ?? 'HQ')),
          floorNumber: body.floorNumber ?? null,
          path: pathOf(parent?.path ?? null, name),
        },
      });
      await this.audit.record({ action: AuditAction.MASTER_CREATE, entityType: 'location', entityId: row.id, after: pickKeys(row, SNAP) });
      return row.id;
    });
    return this.get(id);
  }

  async update(id: string, body: UpdateLocationBody): Promise<LocationDetailResponse> {
    await this.prisma.runInTx(async () => {
      const db = this.prisma.client;
      const cur = await db.location.findUnique({ where: { id } });
      if (!cur) throw ApiError.notFound('Location');
      const parentId = body.parentId !== undefined ? body.parentId : cur.parentId;
      const type = body.type ?? cur.type;
      const name = body.name !== undefined ? this.cleanName(body.name) : cur.name;
      const parents = await this.allParents();
      const parent = parentId ? await db.location.findUnique({ where: { id: parentId } }) : null;
      if (parentId !== cur.parentId) {
        if (parentId && (!parent || parent.archivedAt)) throw ApiError.validation([{ field: 'parentId', message: 'unknown or archived parent location' }]);
        if (parentId && this.subtreeOf(parents, id).includes(parentId)) {
          throw ApiError.conflict('A location cannot be moved under itself or one of its descendants', { rule: 'BR-147', locationId: id, parentId });
        }
      }
      if (parentId !== cur.parentId || type !== cur.type) this.assertTypeFits(type, parent);
      if (type !== cur.type) {
        const kids = await db.location.findMany({ where: { parentId: id }, select: { type: true, name: true } });
        for (const k of kids) this.assertTypeFits(k.type, { type });
      }
      if (parentId !== cur.parentId && parent) {
        if (this.depthOf(parents, parent.id) + this.height(parents, id) > MAX_LOCATION_DEPTH) throw ApiError.businessRule('BR-147', `The location tree has at most ${MAX_LOCATION_DEPTH} levels`);
      }
      const newPath = pathOf(parent?.path ?? null, name);
      const site = body.site ?? (parentId !== cur.parentId ? (parent?.site ?? cur.site) : cur.site);
      const next: Record<string, unknown> = { parentId: parentId ?? null, type, name, path: newPath, site };
      if (body.code !== undefined) next.code = body.code;
      if (body.floorNumber !== undefined) next.floorNumber = body.floorNumber;
      const keys = changedKeys(cur as unknown as Record<string, unknown>, next);
      if (keys.length === 0) return;
      const row = await db.location.update({ where: { id }, data: Object.fromEntries(keys.map((k) => [k, next[k]])) });
      // Descendant paths (and site) follow the move or rename.
      if (keys.includes('path') || keys.includes('site')) {
        const descendants = await db.location.findMany({ where: { id: { in: this.subtreeOf(parents, id).filter((x) => x !== id) } }, select: { id: true, path: true, site: true } });
        for (const d of descendants) {
          const path = keys.includes('path') ? newPath + d.path.slice(cur.path.length) : d.path;
          const dSite = keys.includes('site') ? site : d.site;
          if (path !== d.path || dSite !== d.site) await db.location.update({ where: { id: d.id }, data: { path, site: dSite } });
        }
      }
      await this.audit.record({
        action: AuditAction.MASTER_UPDATE,
        entityType: 'location',
        entityId: id,
        before: pickKeys(cur, keys),
        after: pickKeys(row, keys),
      });
    });
    return this.get(id);
  }

  /** FR-MDS-009: assets, open assignments, stock above zero, active users and active children block an archive. */
  async blockers(id: string): Promise<Record<string, unknown[]>> {
    const db = this.prisma.client;
    const [children, assets, assignments, stock, users] = await Promise.all([
      db.location.findMany({ where: { parentId: id, archivedAt: null }, select: { id: true, name: true }, take: 20 }),
      db.asset.findMany({ where: { locationId: id }, select: { id: true, tag: true }, take: 20 }),
      db.assignment.findMany({ where: { locationId: id, returnedAt: null, voidedAt: null }, select: { id: true, assetId: true }, take: 20 }),
      db.stockLevel.findMany({
        where: { quantity: { gt: 0 }, stockLocation: { locationId: id } },
        select: { stockLocationId: true, itemModelId: true, quantity: true, stockLocation: { select: { name: true } } },
        take: 20,
      }),
      db.user.findMany({ where: { status: { in: ['ACTIVE', 'NOTICE'] }, OR: [{ floorLocationId: id }, { deskLocationId: id }] }, select: { id: true, name: true }, take: 20 }),
    ]);
    const out: Record<string, unknown[]> = {};
    if (children.length) out.children = children;
    if (assets.length) out.assets = assets;
    if (assignments.length) out.assignments = assignments;
    if (stock.length) out.stockLocations = stock.map((s) => ({ stockLocationId: s.stockLocationId, name: s.stockLocation.name, itemModelId: s.itemModelId, quantity: s.quantity.toString() }));
    if (users.length) out.users = users;
    return out;
  }

  async archive(id: string, reason: string): Promise<LocationDetailResponse> {
    await this.prisma.runInTx(async () => {
      const db = this.prisma.client;
      const cur = await db.location.findUnique({ where: { id } });
      if (!cur) throw ApiError.notFound('Location');
      if (cur.archivedAt) return;
      const blockers = await this.blockers(id);
      if (Object.keys(blockers).length) throw new ApiError('IN_USE', 'The location is in use and cannot be archived', { blockers });
      const row = await db.location.update({ where: { id }, data: { archivedAt: new Date() } });
      await this.audit.record({ action: AuditAction.MASTER_ARCHIVE, entityType: 'location', entityId: id, before: pickKeys(cur, SNAP), after: pickKeys(row, SNAP), reason });
    });
    return this.get(id);
  }

  async restore(id: string): Promise<LocationDetailResponse> {
    await this.prisma.runInTx(async () => {
      const db = this.prisma.client;
      const cur = await db.location.findUnique({ where: { id }, include: { parent: { select: { archivedAt: true } } } });
      if (!cur) throw ApiError.notFound('Location');
      if (!cur.archivedAt) return;
      if (cur.parent?.archivedAt) throw ApiError.businessRule('BR-139', 'Restore the parent location first');
      await db.location.update({ where: { id }, data: { archivedAt: null } });
      await this.audit.record({ action: AuditAction.MASTER_UPDATE, entityType: 'location', entityId: id, before: { archivedAt: cur.archivedAt }, after: { archivedAt: null, restored: true } });
    });
    return this.get(id);
  }
}
