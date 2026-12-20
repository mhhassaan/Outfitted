import { Injectable } from '@nestjs/common';
import { AssetCondition, AssetHistoryType, AssetStatus, Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { ApiError } from '../common/api-error';
import { ClockService } from '../common/clock.service';
import type { Principal } from '../common/permissions';
import { RequestContext } from '../common/request-context.service';
import { PrismaService } from '../prisma/prisma.service';
import { assertCanManageCategory } from './asset-scope';
import { assertTransition } from './asset-transitions';
import { ASSET_INCLUDE, AssetRow } from './asset-view';

export interface HistoryEntry {
  assetId: string;
  eventType: AssetHistoryType;
  fromStatus?: AssetStatus | null;
  toStatus?: AssetStatus | null;
  fromHolderId?: string | null;
  toHolderId?: string | null;
  fromLocationId?: string | null;
  toLocationId?: string | null;
  fromCondition?: AssetCondition | null;
  toCondition?: AssetCondition | null;
  reason?: string | null;
  refType?: string | null;
  refId?: string | null;
}

/**
 * The shared core of every asset write: row lock, category domain limit, status change through the one
 * transition map, and the append-only AssetHistory row (FR-AST-006, FR-AST-007). Callers run it inside runInTx
 * and write their own audit row last.
 */
@Injectable()
export class AssetLifecycle {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: ClockService,
    private readonly ctx: RequestContext,
    readonly audit: AuditService,
  ) {}

  get db() {
    return this.prisma.client;
  }

  /** Acting user id: the verified principal, else the context actor (seed and jobs). */
  actorId(principal?: Pick<Principal, 'userId'> | null): string | null {
    return principal?.userId ?? this.ctx.actor?.id ?? null;
  }

  /** Rows written from here on share this correlation id (one bulk action, one scan-to-move session). */
  setCorrelation(correlationId: string): void {
    this.ctx.setMeta({ correlationId });
  }

  async load(id: string): Promise<AssetRow> {
    const row = await this.db.asset.findUnique({ where: { id }, include: ASSET_INCLUDE });
    if (!row) throw ApiError.notFound('Asset');
    return row;
  }

  /** Locks the asset row until the end of the transaction, then returns it fresh (call inside runInTx). */
  async lock(id: string): Promise<AssetRow> {
    const locked = await this.db.$queryRaw<{ id: string }[]>`SELECT id::text AS id FROM assets WHERE id = ${id}::uuid FOR UPDATE`;
    if (locked.length === 0) throw ApiError.notFound('Asset');
    return this.load(id);
  }

  /** Locks several rows in id order (no deadlock between two bulk actions), returns them in the same order. */
  async lockMany(ids: string[]): Promise<AssetRow[]> {
    const sorted = [...new Set(ids)].sort();
    await this.db.$queryRaw`SELECT id FROM assets WHERE id = ANY(${sorted}::uuid[]) ORDER BY id FOR UPDATE`;
    const rows = await this.db.asset.findMany({ where: { id: { in: sorted } }, include: ASSET_INCLUDE, orderBy: { id: 'asc' } });
    return rows;
  }

  /** The role code that manages a category: the first managedByRole up the chain (FR-AST-004). */
  async managingRole(categoryId: string): Promise<string | null> {
    let id: string | null = categoryId;
    for (let i = 0; id && i < 10; i++) {
      const c: { parentId: string | null; managedByRole: { code: string } | null } | null = await this.db.category.findUnique({
        where: { id },
        select: { parentId: true, managedByRole: { select: { code: true } } },
      });
      if (!c) return null;
      if (c.managedByRole) return c.managedByRole.code;
      id = c.parentId;
    }
    return null;
  }

  async assertCategoryAllowed(principal: Principal, row: Pick<AssetRow, 'itemModel'>): Promise<void> {
    const role = await this.managingRole(row.itemModel.categoryId);
    assertCanManageCategory(principal, role, row.itemModel.category.name);
  }

  async history(e: HistoryEntry, actorId: string | null): Promise<void> {
    await this.db.assetHistory.create({
      data: {
        assetId: e.assetId,
        eventType: e.eventType,
        fromStatus: e.fromStatus ?? null,
        toStatus: e.toStatus ?? null,
        fromHolderId: e.fromHolderId ?? null,
        toHolderId: e.toHolderId ?? null,
        fromLocationId: e.fromLocationId ?? null,
        toLocationId: e.toLocationId ?? null,
        fromCondition: e.fromCondition ?? null,
        toCondition: e.toCondition ?? null,
        actorId,
        reason: e.reason ? e.reason.slice(0, 500) : null,
        refType: e.refType ?? null,
        refId: e.refId ?? null,
        occurredAt: this.clock.now(),
      },
    });
  }

  /**
   * Changes the status through the one transition map (409 INVALID_TRANSITION with the allowed targets otherwise),
   * bumps the version and writes the STATUS_CHANGE history row. `data` carries the other columns of the same update.
   */
  async setStatus(
    row: AssetRow,
    to: AssetStatus,
    o: { reason: string | null; actorId: string | null; manual?: boolean; flow?: 'writeoff'; data?: Prisma.AssetUncheckedUpdateInput; refType?: string; refId?: string },
  ): Promise<AssetRow> {
    assertTransition(row.status, to, o.manual ?? false, row.id, o.flow);
    await this.db.asset.update({ where: { id: row.id }, data: { ...o.data, status: to, statusChangedAt: this.clock.now(), version: { increment: 1 } } });
    await this.history({ assetId: row.id, eventType: 'STATUS_CHANGE', fromStatus: row.status, toStatus: to, reason: o.reason, refType: o.refType, refId: o.refId }, o.actorId);
    return this.load(row.id);
  }

  /** Active (not archived) location or 400 VALIDATION_FAILED on `field`. */
  async activeLocation(id: string, field = 'locationId') {
    const loc = await this.db.location.findUnique({ where: { id }, select: { id: true, name: true, type: true, path: true, archivedAt: true } });
    if (!loc) throw ApiError.validation([{ field, message: 'location not found' }]);
    if (loc.archivedAt) throw ApiError.validation([{ field, message: 'location is archived' }]);
    return loc;
  }
}
