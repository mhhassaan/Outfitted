import { Injectable } from '@nestjs/common';
import type { RequestKind } from '@prisma/client';
import { ApprovalEngine } from '../approvals/approval-engine.service';
import { AuditAction } from '../audit/audit-actions';
import { AuditService } from '../audit/audit.service';
import { ApiError } from '../common/api-error';
import { ClockService } from '../common/clock.service';
import { PrismaService } from '../prisma/prisma.service';
import { RequestReadyNotifier } from './request-ready-notifier';
import { centsToDecimal, lineValueCents } from './request-rules';

export interface SystemKitLine {
  itemModelId?: string | null;
  softwareLicenseId?: string | null;
  quantity: number;
  estimatedUnitCost: number;
}

export interface SystemReturnLine {
  assetId?: string;
  softwareLicenseId?: string;
}

const OPEN = ['DRAFT', 'SUBMITTED', 'PENDING_APPROVAL', 'APPROVED', 'IN_FULFILMENT'] as const;

/**
 * Requests that the system raises for the people flows: the pre-approved kit of a joiner or mover (FR-REQ-032, BR-018),
 * the RETURN request of a leaver, and the cancel of a leaver's open requests. They share the request tables, the
 * audit trail and the engine with the requests of people, so every one of them has its audit row and its approval rows.
 */
@Injectable()
export class RequestsSystem {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly clock: ClockService,
    private readonly engine: ApprovalEngine,
    private readonly ready: RequestReadyNotifier,
  ) {}

  private get db() {
    return this.prisma.client;
  }

  private async typeId(code: string, kind: RequestKind): Promise<{ id: string; code: string }> {
    const t =
      (await this.db.requestType.findFirst({ where: { code, archivedAt: null }, select: { id: true, code: true } })) ??
      (await this.db.requestType.findFirst({ where: { kind, archivedAt: null }, select: { id: true, code: true } }));
    if (!t) throw ApiError.internal(`No request type for ${code}; the reference data is not set up`);
    return t;
  }

  /** Joiner kit or mover addition: created APPROVED with a system Approval row and moved to IN_FULFILMENT at once. */
  async createPreApprovedKit(o: { eventId: string; userId: string; createdById: string; reason: string; lines: SystemKitLine[]; now: Date }): Promise<{ id: string; number: number }> {
    return this.prisma.runInTx(async () => {
      const value = centsToDecimal(o.lines.reduce((s, l) => s + lineValueCents(l.quantity, l.estimatedUnitCost.toFixed(2)), 0n));
      const type = await this.typeId('JOINER_KIT', 'NEW_ITEM');
      const req = await this.db.request.create({
        data: {
          requestTypeId: type.id,
          kind: 'NEW_ITEM',
          status: 'IN_FULFILMENT',
          requesterId: o.userId,
          beneficiaryId: o.userId,
          createdById: o.createdById,
          reason: o.reason.slice(0, 1000),
          employeeEventId: o.eventId,
          estimatedValue: value,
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
          amountSnapshot: value,
        },
      });
      await this.audit.record({
        action: AuditAction.REQUEST_SUBMIT,
        entityType: 'request',
        entityId: req.id,
        after: {
          number: req.number,
          status: 'IN_FULFILMENT',
          preApproved: true,
          source: 'employee_event',
          employeeEventId: o.eventId,
          requesterId: o.userId,
          lines: o.lines.length,
          estimatedValue: value,
        },
      });
      await this.ready.notifyReady(req.id);
      return req;
    });
  }

  /** RETURN request of a leaver: no approval needed (request type RETURN), one line per open holding. */
  async createReturn(o: { eventId: string; userId: string; createdById: string; reason: string; lines: SystemReturnLine[]; now: Date }): Promise<{ id: string; number: number }> {
    return this.prisma.runInTx(async () => {
      const type = await this.typeId('RETURN', 'RETURN');
      const req = await this.db.request.create({
        data: {
          requestTypeId: type.id,
          kind: 'RETURN',
          status: 'IN_FULFILMENT',
          requesterId: o.userId,
          beneficiaryId: o.userId,
          createdById: o.createdById,
          reason: o.reason.slice(0, 1000),
          employeeEventId: o.eventId,
          submittedAt: o.now,
          decidedAt: o.now,
          requestLinesByRequest: { create: o.lines.map((l) => ({ assetId: l.assetId ?? null, softwareLicenseId: l.softwareLicenseId ?? null, quantity: 1, returnStatus: 'OPEN' as const })) },
        },
        select: { id: true, number: true },
      });
      await this.audit.record({
        action: AuditAction.REQUEST_SUBMIT,
        entityType: 'request',
        entityId: req.id,
        after: { number: req.number, status: 'IN_FULFILMENT', preApproved: true, source: 'employee_event', employeeEventId: o.eventId, requesterId: o.userId, lines: o.lines.length },
      });
      return req;
    });
  }

  /** Cancels an open request on behalf of a flow (leaver, cancelled event): open approval steps are cancelled and the cancel is audited. */
  async cancel(id: string, reason: string, byUserId: string, now: Date): Promise<boolean> {
    return this.prisma.runInTx(async () => {
      await this.db.$queryRaw`SELECT id FROM requests WHERE id = ${id}::uuid FOR UPDATE`;
      const row = await this.db.request.findUnique({ where: { id }, select: { status: true, number: true } });
      if (!row) return false;
      const won = await this.db.request.updateMany({
        where: { id, status: { in: [...OPEN] } },
        data: { status: 'CANCELLED', cancelledAt: now, cancelledById: byUserId, cancelReason: reason.slice(0, 1000), version: { increment: 1 } },
      });
      if (won.count !== 1) return false;
      const steps = await this.engine.cancelOpen('REQUEST', id);
      await this.db.loanReservation.updateMany({ where: { requestId: id, status: { in: ['WAITING', 'OFFERED'] } }, data: { status: 'CANCELLED' } });
      await this.audit.record({
        action: AuditAction.REQUEST_CANCEL,
        entityType: 'request',
        entityId: id,
        reason: reason.length >= 10 ? reason : `Cancelled: ${reason}`,
        before: { status: row.status },
        after: { status: 'CANCELLED', number: row.number, cancelledApprovals: steps, source: 'system' },
      });
      return true;
    });
  }
}
