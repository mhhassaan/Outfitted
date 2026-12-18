import { Injectable } from '@nestjs/common';
import type { RequestKind } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { ApprovalEngine } from '../approvals/approval-engine.service';
import { RequestsSystem } from '../requests/request-system.service';

/**
 * The people slice's view of the request engine. Creating the pre-approved kit of a joiner or mover, the RETURN request
 * of a leaver, cancelling a leaver's open requests and moving their approval steps go through the request and approval
 * services (audit rows, approval rows, engine rules). The remaining methods are the return-line bookkeeping of the
 * clearance checklist, which the employee services audit themselves (SRS 4.3 Request, RequestLine, Approval, Delegation).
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
  constructor(
    private readonly prisma: PrismaService,
    private readonly system: RequestsSystem,
    private readonly engine: ApprovalEngine,
  ) {}

  private get db() {
    return this.prisma.client;
  }

  /**
   * Joiner kit or mover addition (FR-ASG-028, BR-018): created APPROVED with a system Approval row and moved to
   * IN_FULFILMENT at once, one line per kit item, linked to the EmployeeEvent.
   */
  async createPreApprovedKitRequest(o: { eventId: string; userId: string; createdById: string; reason: string; lines: KitRequestLine[]; now: Date }): Promise<{ id: string; number: number }> {
    return this.system.createPreApprovedKit(o);
  }

  /** RETURN request of a leaver: no approval needed (request type RETURN), one line per open holding. */
  async createReturnRequest(o: { eventId: string; userId: string; createdById: string; reason: string; lines: ReturnRequestLine[]; now: Date }): Promise<{ id: string; number: number }> {
    return this.system.createReturn(o);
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
    await this.system.cancel(id, reason, byUserId, now);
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
    await this.engine.reassign(id, toUserId);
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
