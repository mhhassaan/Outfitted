import { Injectable } from '@nestjs/common';
import type { RequestKind } from '@prisma/client';
import { ApiError } from '../common/api-error';
import { PrismaService } from '../prisma/prisma.service';

/**
 * The request engine is Phase 3. Until it exists, the people slice creates the RETURN request of a leaver, the
 * pre-approved kit request of a joiner or mover, and cancels or moves a leaver's open requests and approval steps
 * with Prisma, in the shape of SRS 4.3 (Request, RequestLine, Approval, Delegation). Phase 3 replaces this one file.
 */

export interface KitRequestLine {
  itemModelId?: string | null;
  softwareLicenseId?: string | null;
  quantity: number;
  estimatedUnitCost: number;
}

export interface ReturnRequestLine {
  assetId?: string;
  softwareLicenseId?: string;
}

export interface OpenRequestRow {
  id: string;
  number: number;
  kind: string;
  status: string;
  reason: string;
}

const OPEN_REQUEST_STATUSES = ['DRAFT', 'SUBMITTED', 'PENDING_APPROVAL', 'APPROVED', 'IN_FULFILMENT'] as const;

@Injectable()
export class RequestsAdapter {
  constructor(private readonly prisma: PrismaService) {}

  private get db() {
    return this.prisma.client;
  }

  private async typeId(code: string, kind: RequestKind): Promise<string> {
    const t =
      (await this.db.requestType.findFirst({ where: { code, archivedAt: null }, select: { id: true } })) ??
      (await this.db.requestType.findFirst({ where: { kind, archivedAt: null }, select: { id: true } }));
    if (!t) throw ApiError.internal(`No request type for ${code}; the reference data is not set up`);
    return t.id;
  }

  /**
   * Joiner kit or mover addition (FR-ASG-028, BR-018): created APPROVED with a system Approval row and moved to
   * IN_FULFILMENT at once, one line per kit item, linked to the EmployeeEvent.
   */
  async createPreApprovedKitRequest(o: { eventId: string; userId: string; createdById: string; reason: string; lines: KitRequestLine[]; now: Date }): Promise<{ id: string; number: number }> {
    const value = o.lines.reduce((s, l) => s + l.quantity * l.estimatedUnitCost, 0);
    const req = await this.db.request.create({
      data: {
        requestTypeId: await this.typeId('JOINER_KIT', 'NEW_ITEM'),
        kind: 'NEW_ITEM',
        status: 'IN_FULFILMENT',
        requesterId: o.userId,
        beneficiaryId: o.userId,
        createdById: o.createdById,
        reason: o.reason.slice(0, 1000),
        employeeEventId: o.eventId,
        estimatedValue: value.toFixed(2),
        submittedAt: o.now,
        decidedAt: o.now,
        requestLinesByRequest: {
          create: o.lines.map((l) => ({
            itemModelId: l.itemModelId ?? null,
            softwareLicenseId: l.softwareLicenseId ?? null,
            quantity: l.quantity,
            estimatedUnitCost: l.estimatedUnitCost.toFixed(2),
          })),
        },
      },
      select: { id: true, number: true },
    });
    // The system approval (BR-018): the kit is a standing decision, recorded under the HR user who started the event.
    await this.db.approval.create({
      data: {
        subjectType: 'REQUEST',
        subjectId: req.id,
        stepOrder: 1,
        approverType: 'USER',
        approverId: o.createdById,
        status: 'APPROVED',
        decidedById: o.createdById,
        decidedAt: o.now,
        activatedAt: o.now,
        comment: 'System approval: the kit is pre-approved (BR-018)',
        amountSnapshot: value.toFixed(2),
      },
    });
    return req;
  }

  /** RETURN request of a leaver: no approval needed (request type RETURN), one line per open holding. */
  async createReturnRequest(o: { eventId: string; userId: string; createdById: string; reason: string; lines: ReturnRequestLine[]; now: Date }): Promise<{ id: string; number: number }> {
    return this.db.request.create({
      data: {
        requestTypeId: await this.typeId('RETURN', 'RETURN'),
        kind: 'RETURN',
        status: 'IN_FULFILMENT',
        requesterId: o.userId,
        beneficiaryId: o.userId,
        createdById: o.createdById,
        reason: o.reason.slice(0, 1000),
        employeeEventId: o.eventId,
        submittedAt: o.now,
        decidedAt: o.now,
        requestLinesByRequest: {
          create: o.lines.map((l) => ({ assetId: l.assetId ?? null, softwareLicenseId: l.softwareLicenseId ?? null, quantity: 1, returnStatus: 'OPEN' as const })),
        },
      },
      select: { id: true, number: true },
    });
  }

  async setReturnLineStatus(eventId: string, ref: ReturnRequestLine, status: 'OPEN' | 'RETURNED' | 'RETURNED_DAMAGED' | 'MISSING' | 'WAIVED' | 'ESCALATED_HR', note?: string | null): Promise<void> {
    await this.db.requestLine.updateMany({
      where: { request: { employeeEventId: eventId, kind: 'RETURN' }, ...(ref.assetId ? { assetId: ref.assetId } : { softwareLicenseId: ref.softwareLicenseId }) },
      data: { returnStatus: status, ...(note ? { note: note.slice(0, 1000) } : {}), fulfilledQuantity: status === 'OPEN' ? 0 : 1 },
    });
  }

  async completeRequest(id: string, now: Date): Promise<void> {
    await this.db.request.updateMany({ where: { id, status: { in: ['APPROVED', 'IN_FULFILMENT'] } }, data: { status: 'COMPLETED', completedAt: now, version: { increment: 1 } } });
  }

  async completeReturnRequests(eventId: string, now: Date): Promise<void> {
    await this.db.request.updateMany({
      where: { employeeEventId: eventId, kind: 'RETURN', status: { in: ['APPROVED', 'IN_FULFILMENT'] } },
      data: { status: 'COMPLETED', completedAt: now, version: { increment: 1 } },
    });
  }

  async cancelRequest(id: string, reason: string, byUserId: string, now: Date): Promise<void> {
    await this.db.request.update({ where: { id }, data: { status: 'CANCELLED', cancelledAt: now, cancelledById: byUserId, cancelReason: reason.slice(0, 1000), version: { increment: 1 } } });
    await this.db.approval.updateMany({ where: { subjectType: 'REQUEST', subjectId: id, status: { in: ['PENDING', 'ESCALATED'] } }, data: { status: 'CANCELLED' } });
  }

  /** Requests spawned by an event that are still open, cancelled when the event is cancelled. */
  async cancelSpawnedRequests(eventId: string, reason: string, byUserId: string, now: Date): Promise<{ id: string; number: number }[]> {
    const open = await this.db.request.findMany({ where: { employeeEventId: eventId, status: { in: [...OPEN_REQUEST_STATUSES] } }, select: { id: true, number: true } });
    for (const r of open) await this.cancelRequest(r.id, reason, byUserId, now);
    return open;
  }

  spawnedRequests(eventId: string) {
    return this.db.request.findMany({
      where: { employeeEventId: eventId },
      select: {
        id: true,
        number: true,
        kind: true,
        status: true,
        reason: true,
        estimatedValue: true,
        requestLinesByRequest: { select: { id: true, itemModelId: true, softwareLicenseId: true, assetId: true, quantity: true, returnStatus: true } },
      },
      orderBy: { number: 'asc' },
    });
  }

  async spawnedAllClosed(eventId: string, kinds?: RequestKind[]): Promise<boolean> {
    const n = await this.db.request.count({ where: { employeeEventId: eventId, ...(kinds ? { kind: { in: kinds } } : {}), status: { notIn: ['COMPLETED', 'CANCELLED', 'REJECTED'] } } });
    return n === 0;
  }

  /** Requests the person raised that are not RETURN requests and are still open (FR-ASG-046). */
  async openRequestsOf(userId: string): Promise<OpenRequestRow[]> {
    const rows = await this.db.request.findMany({
      where: { requesterId: userId, kind: { not: 'RETURN' }, status: { in: [...OPEN_REQUEST_STATUSES] } },
      select: { id: true, number: true, kind: true, status: true, reason: true },
      orderBy: { number: 'asc' },
    });
    return rows;
  }

  async cancelOpenRequestsOf(userId: string, byUserId: string, now: Date): Promise<OpenRequestRow[]> {
    const rows = await this.openRequestsOf(userId);
    for (const r of rows) await this.cancelRequest(r.id, 'leaver', byUserId, now);
    return rows;
  }

  /** Pending or escalated approval steps assigned to the person (BR-014). */
  pendingApprovalsOf(userId: string) {
    return this.db.approval.findMany({
      where: { approverId: userId, status: { in: ['PENDING', 'ESCALATED'] } },
      select: { id: true, subjectType: true, subjectId: true, stepOrder: true, status: true },
      orderBy: { createdAt: 'asc' },
    });
  }

  async reassignApproval(id: string, toUserId: string): Promise<void> {
    await this.db.approval.update({ where: { id }, data: { approverId: toUserId } });
  }

  /** Ends the person's Delegations, given and received. Returns the ones ended. */
  async endDelegationsOf(userId: string, now: Date): Promise<{ id: string; delegatorId: string; delegateId: string }[]> {
    const rows = await this.db.delegation.findMany({
      where: { revokedAt: null, endsAt: { gt: now }, OR: [{ delegatorId: userId }, { delegateId: userId }] },
      select: { id: true, delegatorId: true, delegateId: true },
    });
    if (rows.length) await this.db.delegation.updateMany({ where: { id: { in: rows.map((r) => r.id) } }, data: { revokedAt: now } });
    return rows;
  }
}
