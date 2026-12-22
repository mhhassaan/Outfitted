import { Injectable } from '@nestjs/common';
import type { AssetCondition } from '@prisma/client';
import { AssignmentsService } from '../assets/assignments.service';
import { DisposalsService } from '../disposals/disposals.service';
import { LicenseSeatsService } from '../licenses/license-seats.service';
import { LoanReservationsService } from '../loans/loan-reservations.service';
import { LoansService } from '../loans/loans.service';
import type { Principal } from '../common/permissions';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Adapter between the people slice and the custody tables (Assignment, Loan, LicenseSeat, tickets,
 * reservations). The assets and licenses slices own these rules; until the lead routes this class through
 * them, the people slice reads and writes the rows directly so a leaver or mover can be cleared.
 * Everything here runs in the caller's transaction (PrismaService.client) and writes no audit row: the
 * caller records the audit rows for what it changed.
 */

export interface AssetHolding {
  assignmentId: string;
  assetId: string;
  tag: string;
  disposalPending: boolean;
  serial: string | null;
  itemModel: string;
  category: string;
  deskBound: boolean;
  status: string;
  condition: string;
  assignedAt: string;
  acknowledgedAt: string | null;
  cost?: string;
}

export interface SeatHolding {
  seatId: string;
  licenseId: string;
  product: string;
  assignedAt: string;
  accessGrantedAt: string | null;
  accessRemovedAt: string | null;
}

export interface LoanHolding {
  loanId: string;
  assetId: string;
  tag: string;
  disposalPending: boolean;
  itemModel: string;
  status: string;
  loanedAt: string;
  dueAt: string | null;
}

export interface TicketHolding {
  ticketId: string;
  number: number;
  assetTag: string;
  title: string;
  status: string;
  priority: string;
  role: 'ASSIGNEE' | 'REPORTER';
}

export interface Holdings {
  assets: AssetHolding[];
  seats: SeatHolding[];
  loans: LoanHolding[];
  openTickets: TicketHolding[];
}

export const LIVE_LOAN_STATUSES = ['ACTIVE', 'EXTENDED', 'OVERDUE'] as const;
const OPEN_TICKET_STATUSES = ['OPEN', 'IN_PROGRESS', 'WAITING_VENDOR'] as const;
const RETURN_OK: AssetCondition[] = ['NEW', 'GOOD', 'FAIR'];

@Injectable()
export class HoldingsPort {
  constructor(
    private readonly prisma: PrismaService,
    private readonly seats: LicenseSeatsService,
    private readonly loans: LoansService,
    private readonly reservations: LoanReservationsService,
    private readonly assignments: AssignmentsService,
    private readonly disposals: DisposalsService,
  ) {}

  /** The clearance already checked who may act; the loan services only need an acting user and the category limit lifted. */
  private actingPrincipal(userId: string): Principal {
    return { userId, name: 'Clearance', sessionId: null, permissions: new Set(['loans.manage']), roleCodes: ['SYSTEM_ADMIN'] };
  }

  private get db() {
    return this.prisma.client;
  }

  async openHoldings(userId: string, opts: { withCost?: boolean } = {}): Promise<Holdings> {
    const [assignments, seats, loans, tickets] = await Promise.all([
      this.db.assignment.findMany({
        where: { userId, returnedAt: null },
        include: { asset: { include: { itemModel: { include: { category: true } } } } },
        orderBy: { assignedAt: 'asc' },
      }),
      this.db.licenseSeat.findMany({ where: { userId, revokedAt: null }, include: { license: { select: { name: true } } }, orderBy: { assignedAt: 'asc' } }),
      this.db.loan.findMany({
        where: { borrowerId: userId, status: { in: [...LIVE_LOAN_STATUSES] } },
        include: { asset: { include: { itemModel: true } } },
        orderBy: { loanedAt: 'asc' },
      }),
      this.db.maintenanceTicket.findMany({
        where: { status: { in: [...OPEN_TICKET_STATUSES] }, OR: [{ assigneeId: userId }, { reportedById: userId }] },
        include: { asset: { select: { tag: true } } },
        orderBy: { number: 'asc' },
      }),
    ]);
    return {
      assets: assignments.map((a) => ({
        assignmentId: a.id,
        assetId: a.assetId,
        tag: a.asset.tag,
        disposalPending: a.asset.disposalPending,
        serial: a.asset.serial,
        itemModel: `${a.asset.itemModel.manufacturer ?? ''} ${a.asset.itemModel.name}`.trim(),
        category: a.asset.itemModel.category.name,
        deskBound: a.asset.itemModel.category.isDeskBound,
        status: a.asset.status,
        condition: a.asset.condition,
        assignedAt: a.assignedAt.toISOString(),
        acknowledgedAt: a.acknowledgedAt?.toISOString() ?? null,
        ...(opts.withCost ? { cost: a.asset.purchaseCost.toFixed(2) } : {}),
      })),
      seats: seats.map((s) => ({
        seatId: s.id,
        licenseId: s.licenseId,
        product: s.license.name,
        assignedAt: s.assignedAt.toISOString(),
        accessGrantedAt: s.accessGrantedAt?.toISOString() ?? null,
        accessRemovedAt: s.accessRemovedAt?.toISOString() ?? null,
      })),
      loans: loans.map((l) => ({
        loanId: l.id,
        assetId: l.assetId,
        tag: l.asset.tag,
        disposalPending: l.asset.disposalPending,
        itemModel: l.asset.itemModel.name,
        status: l.status,
        loanedAt: l.loanedAt.toISOString(),
        dueAt: (l.extendedUntil ?? l.dueAt)?.toISOString().slice(0, 10) ?? null,
      })),
      openTickets: tickets.map((t) => ({
        ticketId: t.id,
        number: t.number,
        assetTag: t.asset.tag,
        title: t.title,
        status: t.status,
        priority: t.priority,
        role: t.assigneeId === userId ? 'ASSIGNEE' : 'REPORTER',
      })),
    };
  }

  async countOpenHoldings(userId: string): Promise<number> {
    const [a, s, l] = await Promise.all([
      this.db.assignment.count({ where: { userId, returnedAt: null } }),
      this.db.licenseSeat.count({ where: { userId, revokedAt: null } }),
      this.db.loan.count({ where: { borrowerId: userId, status: { in: [...LIVE_LOAN_STATUSES] } } }),
    ]);
    return a + s + l;
  }

  // ---- closing a clearance line -----------------------------------------------------------------------------------------

  /** Returns an open Assignment: closes it, frees the asset (IN_STOCK, or IN_REPAIR when damaged or already in repair). */
  async returnAssignment(
    assignmentId: string,
    o: { damaged: boolean; byUserId: string; now: Date; reason: string },
  ): Promise<{ assetId: string; fromStatus: string; toStatus: string; closed: boolean }> {
    const a = await this.db.assignment.findUnique({ where: { id: assignmentId }, include: { asset: true } });
    if (!a) throw new Error(`assignment ${assignmentId} not found`);
    if (a.returnedAt) return { assetId: a.assetId, fromStatus: a.asset.status, toStatus: a.asset.status, closed: false };
    const condition: AssetCondition = o.damaged ? 'DAMAGED' : RETURN_OK.includes(a.asset.condition) ? a.asset.condition : 'GOOD';
    const toStatus = o.damaged || a.asset.status === 'IN_REPAIR' ? 'IN_REPAIR' : 'IN_STOCK';
    await this.db.assignment.update({ where: { id: a.id }, data: { returnedAt: o.now, closeReason: 'RETURNED', conditionIn: condition, receivedById: o.byUserId } });
    await this.db.asset.update({
      where: { id: a.assetId },
      data: { status: toStatus, currentHolderId: null, condition, statusChangedAt: o.now, version: { increment: 1 } },
    });
    await this.db.assetHistory.create({
      data: {
        assetId: a.assetId,
        eventType: 'HOLDER_CHANGE',
        fromStatus: a.asset.status,
        toStatus,
        fromHolderId: a.userId,
        toHolderId: null,
        fromCondition: a.asset.condition,
        toCondition: condition,
        actorId: o.byUserId,
        reason: o.reason.slice(0, 500),
        refType: 'assignment',
        refId: a.id,
        occurredAt: o.now,
      },
    });
    return { assetId: a.assetId, fromStatus: a.asset.status, toStatus, closed: true };
  }

  /**
   * A clearance return goes through the normal asset return, so the rules are the same as at the IT desk: the data wipe
   * gate (BR-216), the corrective ticket for damage (FR-ASG-024), the return receipt and the audit row (FR-ASG-022).
   */
  async returnAssetViaAssignments(
    assetId: string,
    o: { damaged: boolean; note: string; dataWipeMethod?: 'CLEAR' | 'PURGE' | 'DESTROY' | 'NOT_APPLICABLE'; wipedById?: string; wipedAt?: string },
    principal: Principal,
  ): Promise<void> {
    const asset = await this.db.asset.findUniqueOrThrow({ where: { id: assetId }, select: { condition: true } });
    const conditionIn: AssetCondition = o.damaged ? 'DAMAGED' : RETURN_OK.includes(asset.condition) ? asset.condition : 'GOOD';
    await this.assignments.returnAsset(
      assetId,
      { conditionIn, lineStatus: o.damaged ? 'RETURNED_DAMAGED' : 'RETURNED', note: o.note, dataWipeMethod: o.dataWipeMethod, wipedById: o.wipedById, wipedAt: o.wipedAt },
      principal,
    );
  }

  /** A MISSING line opens the write-off approval at once (FR-ASG-025): line manager, then the Finance head. A repeat call keeps the open one. */
  async openLossForMissingLine(assetId: string, reason: string, principal: Principal): Promise<void> {
    await this.disposals.openLossForClearance(principal, assetId, reason);
  }

  /** The person no longer has the item and it is not coming back: assignment closes as LOST, asset is flagged for loss review. */
  async markAssignmentLost(assignmentId: string, o: { byUserId: string; now: Date; reason: string }): Promise<{ assetId: string }> {
    const a = await this.db.assignment.findUnique({ where: { id: assignmentId }, include: { asset: true } });
    if (!a) throw new Error(`assignment ${assignmentId} not found`);
    if (!a.returnedAt) {
      await this.db.assignment.update({ where: { id: a.id }, data: { returnedAt: o.now, closeReason: 'LOST', receivedById: o.byUserId } });
      await this.db.asset.update({ where: { id: a.assetId }, data: { status: 'LOST', currentHolderId: null, lossReviewPending: true, statusChangedAt: o.now, version: { increment: 1 } } });
      await this.db.assetHistory.create({
        data: {
          assetId: a.assetId,
          eventType: 'STATUS_CHANGE',
          fromStatus: a.asset.status,
          toStatus: 'LOST',
          fromHolderId: a.userId,
          toHolderId: null,
          actorId: o.byUserId,
          reason: o.reason.slice(0, 500),
          refType: 'assignment',
          refId: a.id,
          occurredAt: o.now,
        },
      });
    }
    return { assetId: a.assetId };
  }

  /** The leaver is still the holder but the item is missing: the asset is flagged for loss review, the line stays blocking. */
  async flagLossReview(assetId: string): Promise<void> {
    await this.db.asset.update({ where: { id: assetId }, data: { lossReviewPending: true } });
  }

  /** Returns the loan through the loans service (asset back in stock or in repair, the queue offered); the wipe record may follow (BR-043). */
  async returnLoan(loanId: string, o: { damaged: boolean; byUserId: string; now: Date; reason: string }): Promise<{ assetId: string }> {
    return this.loans.returnForClearance(loanId, { damaged: o.damaged, byUserId: o.byUserId, reason: o.reason }, this.actingPrincipal(o.byUserId));
  }

  /** Loan that will not come back (waived or escalated): LOST pending loss review, as the overdue ladder does. */
  async markLoanLost(loanId: string, _o: { now: Date }): Promise<{ assetId: string }> {
    const l = await this.db.loan.findUniqueOrThrow({ where: { id: loanId }, select: { assetId: true, status: true } });
    if (l.status !== 'LOST') await this.loans.flagLost(loanId, 'Not returned at the leaver clearance', null, { skipAudit: true }, 'mark_lost');
    return { assetId: l.assetId };
  }

  /**
   * Seat revocation is Phase 4. Until then IT ticks "removed in the vendor console" on the clearance line and the
   * seat is revoked here (frees the seat, keeps `seatsAssigned` in step).
   */
  /** Revokes the seat through the license service (row lock, counter, version); the clearance closing a line is IT's tick, so access removed is set too. The caller writes the audit row. */
  async revokeSeat(seatId: string, o: { byUserId: string; now: Date }): Promise<{ licenseId: string; changed: boolean }> {
    const r = await this.seats.revokeRow(seatId, { byUserId: o.byUserId, now: o.now, accessRemoved: true });
    return { licenseId: r.licenseId, changed: r.changed };
  }

  async seatAccessRemoved(seatId: string): Promise<boolean> {
    const s = await this.db.licenseSeat.findUnique({ where: { id: seatId }, select: { accessRemovedAt: true, revokedAt: true } });
    return !!s && !!s.accessRemovedAt && !!s.revokedAt;
  }

  // ---- mover: desk-bound items stay with the desk ---------------------------------------------------------------------

  /**
   * Moves the mover's open desk-bound assignments (desk, chair, monitors, tower: category flag isDeskBound) to the
   * old desk location, so they stay with the desk (BR-067). One AssetTransfer per item, the old Assignment closes as
   * TRANSFERRED and a new one opens for the location.
   */
  async moveDeskBoundToDesk(userId: string, deskLocationId: string, o: { byUserId: string; now: Date; reason: string }): Promise<{ assetId: string; tag: string }[]> {
    const rows = await this.db.assignment.findMany({
      where: { userId, returnedAt: null, asset: { itemModel: { category: { isDeskBound: true } } } },
      include: { asset: true },
    });
    const moved: { assetId: string; tag: string }[] = [];
    for (const a of rows) {
      const transfer = await this.db.assetTransfer.create({
        data: { assetId: a.assetId, kind: 'LOCATION_MOVE', fromUserId: userId, toLocationId: deskLocationId, reason: o.reason.slice(0, 500), performedById: o.byUserId, occurredAt: o.now },
      });
      await this.db.assignment.update({ where: { id: a.id }, data: { returnedAt: o.now, closeReason: 'TRANSFERRED', closedByTransferId: transfer.id } });
      await this.db.assignment.create({
        data: { assetId: a.assetId, locationId: deskLocationId, assignedById: o.byUserId, assignedAt: o.now, conditionOut: a.asset.condition, openedByTransferId: transfer.id },
      });
      await this.db.asset.update({ where: { id: a.assetId }, data: { currentHolderId: null, locationId: deskLocationId, version: { increment: 1 } } });
      await this.db.assetHistory.create({
        data: {
          assetId: a.assetId,
          eventType: 'HOLDER_CHANGE',
          fromHolderId: userId,
          toHolderId: null,
          toLocationId: deskLocationId,
          actorId: o.byUserId,
          reason: o.reason.slice(0, 500),
          refType: 'asset_transfer',
          refId: transfer.id,
          occurredAt: o.now,
        },
      });
      moved.push({ assetId: a.assetId, tag: a.asset.tag });
    }
    return moved;
  }

  // ---- departure: tickets and reservations --------------------------------------------------------------------------------

  openTicketsAssignedTo(userId: string) {
    return this.db.maintenanceTicket.findMany({
      where: { assigneeId: userId, status: { in: [...OPEN_TICKET_STATUSES] } },
      select: { id: true, number: true, title: true, status: true, priority: true, asset: { select: { tag: true } } },
      orderBy: { number: 'asc' },
    });
  }

  async reassignTicket(ticketId: string, assigneeId: string): Promise<void> {
    await this.db.maintenanceTicket.update({ where: { id: ticketId }, data: { assigneeId } });
  }

  activeReservationsOf(userId: string) {
    return this.db.loanReservation.findMany({
      where: { userId, status: { in: ['WAITING', 'OFFERED'] } },
      select: { id: true, status: true, queuedAt: true, itemModel: { select: { name: true } } },
      orderBy: { queuedAt: 'asc' },
    });
  }

  /** Cancels a reservation. The next WAITING reservation of the model is offered the asset by the loans slice. */
  async cancelReservation(id: string): Promise<void> {
    await this.reservations.cancelSystem(id, { reason: 'Leaver' });
  }

  licensesOwnedBy(userId: string) {
    return this.db.softwareLicense.findMany({ where: { ownerId: userId, archivedAt: null }, select: { id: true, name: true }, orderBy: { name: 'asc' } });
  }

  async setLicenseOwner(licenseId: string, ownerId: string): Promise<void> {
    await this.db.softwareLicense.update({ where: { id: licenseId }, data: { ownerId } });
  }

  stockLocationsOf(userId: string) {
    return this.db.stockLocation.findMany({ where: { responsiblePersonId: userId }, select: { id: true, name: true }, orderBy: { name: 'asc' } });
  }

  async setStockContact(stockLocationId: string, responsiblePersonId: string): Promise<void> {
    await this.db.stockLocation.update({ where: { id: stockLocationId }, data: { responsiblePersonId } });
  }
}
