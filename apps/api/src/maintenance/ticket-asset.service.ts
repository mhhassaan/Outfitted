import { Injectable } from '@nestjs/common';
import { AssetStatus, DataWipeMethod, Prisma } from '@prisma/client';
import { AssetLifecycle } from '../assets/asset-lifecycle.service';
import { AssetRow } from '../assets/asset-view';
import { AuditAction } from '../audit/audit-actions';
import { ApiError } from '../common/api-error';
import { ClockService } from '../common/clock.service';
import { PrismaService } from '../prisma/prisma.service';

export interface TicketRef {
  id: string;
  number: number;
  type: 'CORRECTIVE' | 'PREVENTIVE';
  assetId: string;
  assetStatusBefore: AssetStatus;
}

export type ReturnTarget = 'HOLDER' | 'STOCK';

/**
 * Everything a ticket does to its asset, in one place and always through the shared asset transition map
 * (AssetLifecycle.setStatus, SRS 4.5.1): the move to IN_REPAIR, the restore from `assetStatusBefore`, closing the
 * holder's assignment when the asset goes to stock or waits for disposal, and the loaner assignment (FR-MNT-008,
 * FR-MNT-009). Callers run inside runInTx and write the ticket audit row themselves.
 */
@Injectable()
export class TicketAssetService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly life: AssetLifecycle,
    private readonly clock: ClockService,
  ) {}

  private get db() {
    return this.prisma.client;
  }

  openAssignment(assetId: string) {
    return this.db.assignment.findFirst({ where: { assetId, returnedAt: null, loanerForTicketId: null }, select: { id: true, userId: true, locationId: true, note: true, assignedAt: true } });
  }

  /** The loaner assignment of a ticket that is still out, if any. */
  openLoaner(ticketId: string) {
    return this.db.assignment.findFirst({ where: { loanerForTicketId: ticketId, returnedAt: null }, select: { id: true, assetId: true, userId: true } });
  }

  /** Corrective ticket opened or preventive work started: the asset goes IN_REPAIR (a no-op when it already is). */
  async putInRepair(asset: AssetRow, ticket: TicketRef, actorId: string | null, reason: string): Promise<AssetRow> {
    if (asset.status === 'IN_REPAIR') return asset;
    return this.life.setStatus(asset, 'IN_REPAIR', { reason, actorId, refType: 'MaintenanceTicket', refId: ticket.id });
  }

  /**
   * Closes the holder's open assignment as returned (the asset goes to stock, or waits for its disposal proposal,
   * FR-MNT-010) and clears the holder. Returns the closed assignment id, or null when nobody held the asset.
   */
  async releaseHolder(asset: AssetRow, ticket: TicketRef, actorId: string | null, wipe: DataWipeMethod | undefined, reason: string): Promise<string | null> {
    const a = await this.openAssignment(asset.id);
    if (!a) return null;
    // A seeded or back-dated clock must never close an assignment before it started (ck_assignments_return).
    const now = new Date(Math.max(this.clock.now().getTime(), a.assignedAt.getTime()));
    await this.db.assignment.update({
      where: { id: a.id },
      data: {
        returnedAt: now,
        closeReason: 'RETURNED',
        conditionIn: asset.condition,
        receivedById: actorId,
        dataWipeMethod: wipe ?? null,
        wipedById: wipe ? actorId : null,
        wipedAt: wipe ? now : null,
        note: [a.note, reason].filter(Boolean).join('\n').slice(0, 2000),
      },
    });
    await this.db.asset.update({ where: { id: asset.id }, data: { currentHolderId: null } });
    if (a.userId) await this.life.history({ assetId: asset.id, eventType: 'HOLDER_CHANGE', fromHolderId: a.userId, toHolderId: null, reason, refType: 'MaintenanceTicket', refId: ticket.id }, actorId);
    return a.id;
  }

  /** The wipe rule of FR-ASG-023 for an asset going back to stock from a holder. */
  assertWipe(asset: AssetRow, wipe: DataWipeMethod | undefined, hasHolder: boolean): void {
    if (!hasHolder || !asset.itemModel.category.requiresDataWipe) return;
    if (!wipe) throw ApiError.businessRule('BR-216', 'A data wipe method is required before this device can go back to stock', { category: asset.itemModel.category.name, needsWipe: true });
    if (wipe === 'NOT_APPLICABLE') throw ApiError.businessRule('BR-216', 'NOT_APPLICABLE is allowed only for categories that hold no data', { category: asset.itemModel.category.name });
  }

  /**
   * Repair finished or ticket cancelled: the asset leaves IN_REPAIR for the holder (ASSIGNED) or stock (IN_STOCK).
   * `HOLDER` needs an open assignment; `STOCK` closes it. A cancel never leaves the asset stuck in repair (BR-232).
   */
  async restore(asset: AssetRow, ticket: TicketRef, to: ReturnTarget, actorId: string | null, o: { reason: string; wipe?: DataWipeMethod }): Promise<AssetStatus> {
    if (asset.status !== 'IN_REPAIR') return asset.status;
    const held = await this.openAssignment(asset.id);
    if (to === 'HOLDER') {
      if (!held) throw ApiError.conflict('The asset has no holder to return it to; choose stock', { returnTo: 'HOLDER', hasHolder: false });
      await this.life.setStatus(asset, 'ASSIGNED', { reason: o.reason, actorId, refType: 'MaintenanceTicket', refId: ticket.id });
      return 'ASSIGNED';
    }
    this.assertWipe(asset, o.wipe, !!held);
    if (held) await this.releaseHolder(asset, ticket, actorId, o.wipe, o.reason);
    const fresh = held ? await this.life.load(asset.id) : asset;
    await this.life.setStatus(fresh, 'IN_STOCK', { reason: o.reason, actorId, refType: 'MaintenanceTicket', refId: ticket.id });
    return 'IN_STOCK';
  }

  /** Where a repaired or cancelled asset goes when nobody chose: back to its holder when it had one. */
  async defaultTarget(asset: AssetRow, ticket: TicketRef): Promise<ReturnTarget> {
    return ticket.assetStatusBefore === 'ASSIGNED' && (await this.openAssignment(asset.id)) ? 'HOLDER' : 'STOCK';
  }

  /** True when this ticket, and not another one, took the asset to IN_REPAIR (a preventive ticket must not undo a corrective one). */
  async tookToRepair(assetId: string, ticket: TicketRef): Promise<boolean> {
    if (ticket.type === 'CORRECTIVE') return true;
    const last = await this.db.assetHistory.findFirst({ where: { assetId, toStatus: 'IN_REPAIR' }, orderBy: { occurredAt: 'desc' }, select: { refId: true } });
    return last?.refId === ticket.id;
  }

  // ---- loaner ---------------------------------------------------------------------------------------------------------

  /** Assigns a stock asset to the holder of the faulty one and links it to the ticket (Assignment.loanerForTicketId). */
  async issueLoaner(ticket: TicketRef & { holderId: string }, loaner: AssetRow, actorId: string, note: string): Promise<string> {
    if (loaner.id === ticket.assetId) throw ApiError.validation([{ field: 'assetId', message: 'the loaner cannot be the asset under repair' }]);
    if (loaner.status !== 'IN_STOCK') {
      throw new ApiError('INVALID_TRANSITION', `Only an IN_STOCK asset can be a loaner (it is ${loaner.status})`, { from: loaner.status, to: 'ASSIGNED', allowed: ['IN_STOCK'] });
    }
    if (loaner.isLoanPool) throw ApiError.businessRule('BR-029', 'A shared pool asset is loaned, not assigned');
    if (loaner.disposalPending) throw new ApiError('DISPOSAL_PENDING', 'The asset has a pending disposal', { disposalId: loaner.pendingDisposalId });
    if (await this.db.assignment.findFirst({ where: { assetId: loaner.id, returnedAt: null }, select: { id: true } })) throw ApiError.conflict('The asset is already assigned');
    await this.assertWiped(loaner);
    const now = this.clock.now();
    let id: string;
    try {
      const row = await this.db.assignment.create({
        data: { assetId: loaner.id, userId: ticket.holderId, assignedById: actorId, assignedAt: now, conditionOut: loaner.condition, loanerForTicketId: ticket.id, note },
        select: { id: true },
      });
      id = row.id;
    } catch (e) {
      if ((e as Prisma.PrismaClientKnownRequestError).code === 'P2002') throw ApiError.conflict('The asset is already assigned');
      throw e;
    }
    const locked = await this.life.lock(loaner.id);
    await this.life.setStatus(locked, 'ASSIGNED', {
      reason: note,
      actorId,
      data: { currentHolderId: ticket.holderId, ...(locked.inServiceDate ? {} : { inServiceDate: new Date(`${now.toISOString().slice(0, 10)}T00:00:00.000Z`) }) },
      refType: 'MaintenanceTicket',
      refId: ticket.id,
    });
    await this.life.history({ assetId: loaner.id, eventType: 'HOLDER_CHANGE', fromHolderId: null, toHolderId: ticket.holderId, reason: note, refType: 'MaintenanceTicket', refId: ticket.id }, actorId);
    await this.life.audit.record({
      action: AuditAction.ASSIGNMENT_CREATE,
      entityType: 'assignment',
      entityId: id,
      reason: note,
      after: { assetId: loaner.id, tag: loaner.tag, userId: ticket.holderId, loanerForTicketId: ticket.id, ticketNumber: ticket.number },
    });
    return id;
  }

  private async assertWiped(asset: AssetRow): Promise<void> {
    if (!asset.itemModel.category.requiresDataWipe) return;
    const last = await this.db.assignment.findFirst({ where: { assetId: asset.id, closeReason: 'RETURNED' }, orderBy: { returnedAt: 'desc' }, select: { id: true, dataWipeMethod: true } });
    if (last && !last.dataWipeMethod) throw ApiError.businessRule('BR-216', 'The returned device needs a data wipe record before it can be assigned again', { assignmentId: last.id, needsWipe: true });
  }

  /** Takes the loaner back: closes its assignment as returned and puts the asset IN_STOCK. Returns the loaner asset id or null. */
  async collectLoaner(ticket: TicketRef & { loanerAssetId: string | null }, actorId: string | null, wipe?: DataWipeMethod, reason = 'Loaner returned'): Promise<string | null> {
    const a = await this.openLoaner(ticket.id);
    if (!a) return null;
    const asset = await this.life.lock(a.assetId);
    const now = this.clock.now();
    await this.db.assignment.update({
      where: { id: a.id },
      data: {
        returnedAt: now,
        closeReason: 'RETURNED',
        conditionIn: asset.condition,
        receivedById: actorId,
        dataWipeMethod: wipe ?? null,
        wipedById: wipe ? actorId : null,
        wipedAt: wipe ? now : null,
      },
    });
    if (asset.status === 'ASSIGNED') await this.life.setStatus(asset, 'IN_STOCK', { reason, actorId, data: { currentHolderId: null }, refType: 'MaintenanceTicket', refId: ticket.id });
    if (a.userId) await this.life.history({ assetId: asset.id, eventType: 'HOLDER_CHANGE', fromHolderId: a.userId, toHolderId: null, reason, refType: 'MaintenanceTicket', refId: ticket.id }, actorId);
    await this.life.audit.record({
      action: AuditAction.ASSIGNMENT_RETURN,
      entityType: 'assignment',
      entityId: a.id,
      reason,
      before: { state: 'OPEN', userId: a.userId },
      after: { state: 'RETURNED', assetId: asset.id, tag: asset.tag, loanerForTicketId: ticket.id, ticketNumber: ticket.number, assetStatus: 'IN_STOCK' },
    });
    return asset.id;
  }
}
