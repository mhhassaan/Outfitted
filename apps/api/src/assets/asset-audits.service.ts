import { Injectable } from '@nestjs/common';
import { AssetStatus, Prisma } from '@prisma/client';
import { AuditAction } from '../audit/audit-actions';
import { ApiError } from '../common/api-error';
import { ClockService } from '../common/clock.service';
import { Page, parseFilters, parsePagination, parseSort, toPage } from '../common/pagination';
import type { Principal } from '../common/permissions';
import { PrismaService } from '../prisma/prisma.service';
import { AssetLifecycle } from './asset-lifecycle.service';
import { dateOnly } from './asset-view';
import type { AuditScanBody, CreateAuditBody } from './assets.dto';
import type { FlatQuery } from './flat-query';

/** Assets that count as expected at a location: everything physically in the building that is not ordered, lost or gone. */
const EXPECTED_STATUSES: AssetStatus[] = ['IN_STOCK', 'ASSIGNED', 'ON_LOAN', 'IN_REPAIR'];
const AUDIT_LOCATION_TYPES = ['FLOOR', 'ROOM', 'AREA'];

/** accuracy = found in the right place / counted, 2 places half-up (FR-AST-023). */
export function accuracyPercent(found: number, counted: number): Prisma.Decimal | null {
  if (counted <= 0) return null;
  return new Prisma.Decimal(found).times(100).div(counted).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
}

/** Physical audit sessions per floor or room (SRS FR-AST-022, FR-AST-023). */
@Injectable()
export class AssetAuditsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly life: AssetLifecycle,
    private readonly clock: ClockService,
  ) {}

  private get db() {
    return this.prisma.client;
  }

  private view(a: Prisma.AssetAuditGetPayload<object>) {
    return {
      id: a.id,
      locationId: a.locationId,
      status: a.status,
      startedById: a.startedById,
      startedAt: a.startedAt.toISOString(),
      closedAt: a.closedAt?.toISOString() ?? null,
      expectedCount: a.expectedCount,
      countedCount: a.countedCount,
      foundCount: a.foundCount,
      accuracyPercent: a.accuracyPercent ? a.accuracyPercent.toFixed(2) : null,
      note: a.note,
    };
  }

  /** Where an asset belongs: the audit location or anything below it. */
  private async subtreeWhere(locationId: string): Promise<Prisma.AssetWhereInput> {
    const loc = await this.db.location.findUnique({ where: { id: locationId }, select: { id: true, path: true } });
    if (!loc) throw ApiError.notFound('Location');
    return { OR: [{ locationId: loc.id }, { location: { is: { path: { startsWith: `${loc.path}/` } } } }] };
  }

  async list(q: FlatQuery): Promise<Page<ReturnType<AssetAuditsService['view']>>> {
    const paging = parsePagination(q);
    const f = parseFilters(q as unknown as Record<string, unknown>, ['status', 'locationId']);
    const sort = parseSort(q.sort, ['startedAt', 'closedAt', 'accuracyPercent'], [{ field: 'startedAt', direction: 'desc' }]);
    const where: Prisma.AssetAuditWhereInput = {};
    if (f.status) {
      if (f.status.some((s) => s !== 'OPEN' && s !== 'CLOSED')) throw new ApiError('INVALID_FILTER', 'filter[status] is OPEN or CLOSED', { field: 'filter[status]' });
      where.status = { in: f.status as ('OPEN' | 'CLOSED')[] };
    }
    if (f.locationId) where.locationId = { in: f.locationId };
    const [total, rows] = await Promise.all([
      this.db.assetAudit.count({ where }),
      this.db.assetAudit.findMany({
        where,
        orderBy: [...sort.map((s) => ({ [s.field]: s.direction })), { id: 'asc' as const }] as Prisma.AssetAuditOrderByWithRelationInput[],
        skip: paging.skip,
        take: paging.take,
      }),
    ]);
    return toPage(
      rows.map((r) => this.view(r)),
      total,
      paging,
    );
  }

  async open(dto: CreateAuditBody, principal: Principal) {
    const created = await this.prisma.runInTx(async () => {
      const loc = await this.life.activeLocation(dto.locationId);
      if (!AUDIT_LOCATION_TYPES.includes(loc.type)) throw ApiError.validation([{ field: 'locationId', message: 'an audit covers a floor or a room' }]);
      const open = await this.db.assetAudit.findFirst({ where: { locationId: loc.id, status: 'OPEN' }, select: { id: true } });
      if (open) throw ApiError.conflict('There is already an open audit for this location', { field: 'locationId', auditId: open.id });
      const expectedCount = await this.db.asset.count({ where: { AND: [await this.subtreeWhere(loc.id), { status: { in: EXPECTED_STATUSES } }] } });
      const row = await this.db.assetAudit.create({ data: { locationId: loc.id, startedById: principal.userId, startedAt: this.clock.now(), expectedCount, note: dto.note ?? null } });
      await this.life.audit.record({ action: AuditAction.ASSETAUDIT_OPEN, entityType: 'asset_audit', entityId: row.id, after: { locationId: loc.id, location: loc.name, expectedCount } });
      return row;
    });
    return this.view(created);
  }

  /** Scans one tag. A repeat of the same tag or `clientScanId` returns the first result (offline retries). */
  async scan(auditId: string, dto: AuditScanBody, principal: Principal) {
    const tag = dto.tag.trim().toUpperCase();
    const out = await this.prisma.runInTx(async () => {
      await this.db.$queryRaw`SELECT id FROM asset_audits WHERE id = ${auditId}::uuid FOR UPDATE`;
      const audit = await this.db.assetAudit.findUnique({ where: { id: auditId } });
      if (!audit) throw ApiError.notFound('Asset audit');
      if (audit.status !== 'OPEN') throw ApiError.conflict('The audit is closed', { status: audit.status });
      const prior = await this.db.assetAuditScan.findFirst({ where: { assetAuditId: auditId, OR: [{ scannedTag: tag }, ...(dto.clientScanId ? [{ clientScanId: dto.clientScanId }] : [])] } });
      if (prior) return { scan: prior, created: false };
      if (dto.scannedLocationId) await this.life.activeLocation(dto.scannedLocationId, 'scannedLocationId');
      const tagged = await this.db.asset.findUnique({ where: { tag }, select: { id: true } });
      const [locked] = tagged ? await this.life.lockMany([tagged.id]) : [];
      const asset = locked?.status === 'ORDERED' ? undefined : locked;
      let result: 'FOUND_OK' | 'WRONG_PLACE' | 'UNREGISTERED' = 'UNREGISTERED';
      if (asset) {
        const here = await this.db.asset.count({ where: { AND: [{ id: asset.id }, await this.subtreeWhere(audit.locationId)] } });
        result = here > 0 ? 'FOUND_OK' : 'WRONG_PLACE';
      }
      const scan = await this.db.assetAuditScan.create({
        data: {
          assetAuditId: auditId,
          scannedTag: tag,
          assetId: asset?.id ?? null,
          scannedLocationId: dto.scannedLocationId ?? null,
          result,
          scannedById: principal.userId,
          scannedAt: this.clock.now(),
          clientScanId: dto.clientScanId ?? null,
        },
      });
      await this.db.assetAudit.update({ where: { id: auditId }, data: { countedCount: { increment: 1 }, foundCount: { increment: result === 'FOUND_OK' ? 1 : 0 } } });
      await this.life.audit.record({ action: AuditAction.ASSETAUDIT_SCAN, entityType: 'asset_audit', entityId: auditId, after: { tag, result, scanId: scan.id, assetId: asset?.id ?? null } });
      return { scan, created: true };
    });
    return {
      id: out.scan.id,
      assetAuditId: auditId,
      tag: out.scan.scannedTag,
      assetId: out.scan.assetId,
      result: out.scan.result,
      scannedAt: out.scan.scannedAt.toISOString(),
      duplicate: !out.created,
    };
  }

  async close(auditId: string, principal: Principal) {
    await this.prisma.runInTx(async () => {
      await this.db.$queryRaw`SELECT id FROM asset_audits WHERE id = ${auditId}::uuid FOR UPDATE`;
      const a = await this.db.assetAudit.findUnique({ where: { id: auditId } });
      if (!a) throw ApiError.notFound('Asset audit');
      if (a.status !== 'OPEN') throw ApiError.conflict('The audit is already closed');
      const accuracy = accuracyPercent(a.foundCount, a.countedCount);
      await this.db.assetAudit.update({ where: { id: auditId }, data: { status: 'CLOSED', closedAt: this.clock.now(), closedById: principal.userId, accuracyPercent: accuracy } });
      await this.life.audit.record({
        action: AuditAction.ASSETAUDIT_CLOSE,
        entityType: 'asset_audit',
        entityId: auditId,
        before: { status: 'OPEN' },
        after: { status: 'CLOSED', expectedCount: a.expectedCount, countedCount: a.countedCount, foundCount: a.foundCount, accuracyPercent: accuracy?.toFixed(2) ?? null },
      });
    });
    return this.detail(auditId);
  }

  /** The audit with every scan, the expected assets nobody scanned (missing), wrong place and unregistered tags. */
  async detail(auditId: string) {
    const a = await this.db.assetAudit.findUnique({ where: { id: auditId } });
    if (!a) throw ApiError.notFound('Asset audit');
    const scans = await this.db.assetAuditScan.findMany({
      where: { assetAuditId: auditId },
      include: { asset: { select: { tag: true, itemModel: { select: { name: true } }, location: { select: { name: true } } } } },
      orderBy: { scannedAt: 'asc' },
    });
    const scannedIds = scans.map((s) => s.assetId).filter((x): x is string => !!x);
    const missingRows = await this.db.asset.findMany({
      where: { AND: [await this.subtreeWhere(a.locationId), { status: { in: EXPECTED_STATUSES } }, { id: { notIn: scannedIds } }] },
      select: { id: true, tag: true, status: true, itemModel: { select: { name: true } }, location: { select: { name: true } } },
      orderBy: { tag: 'asc' },
    });
    const row = (s: (typeof scans)[number]) => ({
      id: s.id,
      tag: s.scannedTag,
      assetId: s.assetId,
      model: s.asset?.itemModel.name ?? null,
      registeredLocation: s.asset?.location?.name ?? null,
      scannedAt: s.scannedAt.toISOString(),
      result: s.result,
    });
    return {
      ...this.view(a),
      scans: scans.map(row),
      missing: missingRows.map((m) => ({ assetId: m.id, tag: m.tag, status: m.status, model: m.itemModel.name, location: m.location?.name ?? null })),
      wrongPlace: scans.filter((s) => s.result === 'WRONG_PLACE').map(row),
      unregistered: scans.filter((s) => s.result === 'UNREGISTERED').map(row),
      startedDate: dateOnly(a.startedAt),
    };
  }
}
