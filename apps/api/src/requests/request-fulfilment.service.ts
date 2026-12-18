import { Inject, Injectable } from '@nestjs/common';
import type { AssetCondition } from '@prisma/client';
import { AssignmentsService } from '../assets/assignments.service';
import { AuditAction } from '../audit/audit-actions';
import { AuditService } from '../audit/audit.service';
import { ApprovalNotifier } from '../approvals/approval-notifier';
import { ApiError } from '../common/api-error';
import { ClockService } from '../common/clock.service';
import type { Principal } from '../common/permissions';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { LICENSE_SEAT_PORT, LicenseSeatPort, STOCK_ISSUE_PORT, StockIssuePort } from './request-ports';
import { centsToDecimal, lineValueCents, urgentBypass } from './request-rules';
import { RequestDetailView } from './request-view';
import type { FulfilBody, FulfilLineBody } from './requests.dto';
import { RequestsService } from './requests.service';

/**
 * Fulfilment of an approved request, line by line (SRS 3.7 FR-REQ-027 to FR-REQ-029, FR-REQ-023). One transaction per call:
 * the first line moves APPROVED to IN_FULFILMENT, each line goes through the owning service (assets for assign, transfer
 * and return, the license seat port, the stock issue port), and the request is COMPLETED when every line is done.
 */
@Injectable()
export class RequestFulfilment {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly clock: ClockService,
    private readonly settings: SettingsService,
    private readonly notifier: ApprovalNotifier,
    private readonly assignments: AssignmentsService,
    private readonly requests: RequestsService,
    @Inject(STOCK_ISSUE_PORT) private readonly stock: StockIssuePort,
    @Inject(LICENSE_SEAT_PORT) private readonly seats: LicenseSeatPort,
  ) {}

  private get db() {
    return this.prisma.client;
  }

  async fulfil(id: string, body: FulfilBody, principal: Principal): Promise<RequestDetailView> {
    const denied = (e: ApiError) => e.withDenied({ action: 'request.fulfil', entityType: 'request', entityId: id, input: { urgentBeforeApproval: body.urgentBeforeApproval ?? false } });
    await this.prisma.runInTx(async () => {
      const now = this.clock.now();
      await this.db.$queryRaw`SELECT id FROM requests WHERE id = ${id}::uuid FOR UPDATE`;
      const req = await this.db.request.findUnique({ where: { id }, include: { requestType: true, requestLinesByRequest: { orderBy: { createdAt: 'asc' } } } });
      if (!req) throw ApiError.notFound('Request');

      // Status gate: APPROVED or IN_FULFILMENT, or an urgent request under the limit before approval (FR-REQ-023).
      let startedBeforeApproval = false;
      if (req.status === 'PENDING_APPROVAL') {
        const limit = Number(await this.settings.get<number>('urgent.maxValue'));
        const lines = req.requestLinesByRequest;
        const decision = urgentBypass({
          urgent: req.urgent && body.urgentBeforeApproval === true,
          allowUrgent: req.requestType.allowUrgent,
          lineUnitCostsKnown: lines.every((l) => Number(l.estimatedUnitCost) > 0),
          valueCents: lines.reduce((s, l) => s + lineValueCents(Number(l.quantity), l.estimatedUnitCost.toFixed(2)), 0n),
          limitCents: BigInt(Math.round(limit * 100)),
        });
        if (!decision.ok) {
          throw denied(
            decision.code === 'FORBIDDEN'
              ? ApiError.forbidden(decision.message, { limit: centsToDecimal(BigInt(Math.round(limit * 100))) })
              : new ApiError('NOT_FULLY_APPROVED', decision.message, { status: req.status }),
          );
        }
        startedBeforeApproval = true;
      } else if (req.status === 'DRAFT' || req.status === 'SUBMITTED') {
        throw denied(new ApiError('NOT_FULLY_APPROVED', `The request is ${req.status}, not approved`, { status: req.status }));
      } else if (req.status !== 'APPROVED' && req.status !== 'IN_FULFILMENT') {
        throw denied(new ApiError('INVALID_TRANSITION', `The request is ${req.status} and cannot be fulfilled`, { from: req.status, to: 'IN_FULFILMENT' }));
      }
      if (req.employeeEventId && req.kind === 'RETURN') {
        throw denied(ApiError.businessRule('EVENT_RETURN', 'This return belongs to a leaver or mover event; record the returns on its clearance checklist'));
      }
      if (req.status !== 'IN_FULFILMENT') {
        await this.db.request.update({ where: { id }, data: { status: 'IN_FULFILMENT', ...(startedBeforeApproval ? { fulfilledBeforeApproval: true } : {}), version: { increment: 1 } } });
      }

      const recipientId = req.beneficiaryId ?? req.requesterId;
      const seen = new Set<string>();
      for (const input of body.lines) {
        if (seen.has(input.lineId)) throw ApiError.validation([{ field: 'lines', message: 'a line can be fulfilled once per call' }]);
        seen.add(input.lineId);
        const line = req.requestLinesByRequest.find((l) => l.id === input.lineId);
        if (!line) throw ApiError.validation([{ field: 'lines', message: `line ${input.lineId} does not belong to this request` }]);
        const open = Number(line.quantity) - Number(line.fulfilledQuantity);
        if (open <= 0) throw denied(ApiError.conflict('The line is already fulfilled', { lineId: line.id }));
        const quantity = input.quantity ?? open;
        if (quantity > open) throw ApiError.validation([{ field: 'lines', message: `only ${open} left to fulfil on this line` }]);
        const linked = await this.fulfilLine(req, line, input, quantity, recipientId, principal);
        const updated = await this.db.requestLine.update({
          where: { id: line.id },
          data: { fulfilledQuantity: { increment: quantity }, ...(linked.assetId ? { assetId: linked.assetId } : {}), ...(linked.returnStatus ? { returnStatus: linked.returnStatus } : {}) },
        });
        await this.audit.record({
          action: AuditAction.REQUEST_FULFIL,
          entityType: 'request',
          entityId: id,
          before: { lineId: line.id, fulfilledQuantity: Number(line.fulfilledQuantity) },
          after: {
            lineId: line.id,
            fulfilledQuantity: Number(updated.fulfilledQuantity),
            quantity: Number(line.quantity),
            by: principal.userId,
            number: req.number,
            ...linked.refs,
            ...(startedBeforeApproval ? { beforeApproval: true } : {}),
          },
        });
      }

      // FR-REQ-029: complete when every line is done. An urgent request still waiting for its approval stays IN_FULFILMENT.
      const lines = await this.db.requestLine.findMany({ where: { requestId: id }, select: { quantity: true, fulfilledQuantity: true } });
      const all = lines.every((l) => Number(l.fulfilledQuantity) >= Number(l.quantity));
      const cur = await this.db.request.findUniqueOrThrow({ where: { id }, select: { fulfilledBeforeApproval: true, decidedAt: true } });
      const approvalPending = cur.fulfilledBeforeApproval && cur.decidedAt === null;
      if (all && !approvalPending) {
        await this.db.request.update({ where: { id }, data: { status: 'COMPLETED', completedAt: now, version: { increment: 1 } } });
        const names = await this.db.requestLine.findMany({
          where: { requestId: id },
          select: { itemModel: { select: { name: true } }, softwareLicense: { select: { name: true } }, asset: { select: { tag: true } } },
        });
        await this.notifier.notify({
          userId: req.requesterId,
          type: 'REQUEST_FULFILLED',
          title: `Request ${req.number} is ready`,
          message: `Your request ${req.number} is ready: ${names.map((n) => n.itemModel?.name ?? n.softwareLicense?.name ?? n.asset?.tag).join(', ')}. Please acknowledge receipt.`,
          key: id,
          link: `/requests/${id}`,
          entityType: 'request',
          entityId: id,
        });
      }
    });
    return this.requests.detailById(id);
  }

  private async fulfilLine(
    req: { id: string; number: number; kind: string; reason: string; requesterId: string },
    line: { id: string; itemModelId: string | null; softwareLicenseId: string | null; assetId: string | null; quantity: unknown },
    input: FulfilLineBody,
    quantity: number,
    recipientId: string,
    principal: Principal,
  ): Promise<{ assetId?: string; returnStatus?: 'RETURNED' | 'RETURNED_DAMAGED'; refs: Record<string, unknown> }> {
    switch (req.kind) {
      case 'NEW_ITEM':
      case 'REPLACEMENT': {
        const assetId = input.assetId;
        if (!assetId) throw ApiError.validation([{ field: 'lines', message: 'give the assetId to hand over' }]);
        const asset = await this.db.asset.findUnique({ where: { id: assetId }, select: { id: true, itemModelId: true, condition: true, tag: true } });
        if (!asset) throw ApiError.validation([{ field: 'lines', message: 'asset not found' }]);
        if (line.itemModelId && asset.itemModelId !== line.itemModelId) throw ApiError.validation([{ field: 'lines', message: `${asset.tag} is not the requested model` }]);
        const a = await this.assignments.assign(
          assetId,
          { userId: recipientId, conditionOut: asset.condition as AssetCondition, note: input.note ?? `Request ${req.number}`, requestId: req.id },
          principal,
        );
        return { assetId: Number(line.quantity) === 1 ? assetId : undefined, refs: { assignmentId: a.id, assetId, assetTag: asset.tag } };
      }
      case 'TRANSFER': {
        const assetId = line.assetId ?? input.assetId;
        if (!assetId) throw ApiError.validation([{ field: 'lines', message: 'the line names no asset' }]);
        const a = await this.assignments.transfer(
          assetId,
          { toUserId: recipientId, reason: input.note && input.note.length >= 10 ? input.note : `Transfer request ${req.number}: ${req.reason}`.slice(0, 500), requestId: req.id },
          principal,
        );
        return { refs: { assignmentId: a.id, assetId } };
      }
      case 'LICENSE': {
        const licenseId = line.softwareLicenseId ?? input.softwareLicenseId;
        if (!licenseId) throw ApiError.validation([{ field: 'lines', message: 'give the softwareLicenseId' }]);
        const seat = await this.seats.assign({ licenseId, userId: recipientId, requestId: req.id, performedById: principal.userId, note: input.note });
        return { refs: { seatId: seat.seatId, licenseId } };
      }
      case 'CONSUMABLE': {
        if (!input.stockLocationId) throw ApiError.validation([{ field: 'lines', message: 'give the stockLocationId to issue from' }]);
        if (!line.itemModelId) throw ApiError.validation([{ field: 'lines', message: 'the line names no item model' }]);
        const moved = await this.stock.issue({
          requestId: req.id,
          requestLineId: line.id,
          itemModelId: line.itemModelId,
          stockLocationId: input.stockLocationId,
          quantity,
          recipientUserId: recipientId,
          performedById: principal.userId,
          note: input.note,
        });
        return { refs: { movementId: moved.movementId, balanceAfter: moved.balanceAfter, stockLocationId: input.stockLocationId } };
      }
      case 'RETURN': {
        if (line.assetId) {
          const condition = (input.conditionIn ?? 'GOOD') as AssetCondition;
          await this.assignments.returnAsset(line.assetId, { conditionIn: condition, note: input.note }, principal);
          const damaged = condition === 'DAMAGED' || condition === 'MISSING_PARTS';
          return { returnStatus: damaged ? 'RETURNED_DAMAGED' : 'RETURNED', refs: { assetId: line.assetId } };
        }
        if (line.softwareLicenseId) {
          const seat = await this.seats.revoke({ licenseId: line.softwareLicenseId, userId: req.requesterId, performedById: principal.userId, reason: `Returned through request ${req.number}` });
          return { returnStatus: 'RETURNED', refs: { seatId: seat?.seatId ?? null, licenseId: line.softwareLicenseId } };
        }
        throw ApiError.validation([{ field: 'lines', message: 'the return line names nothing to return' }]);
      }
      case 'LOAN':
        throw ApiError.businessRule('LOAN_FULFIL', 'Loans are handed out from the loans screen, not through a request fulfil');
      case 'FAULT':
        throw ApiError.businessRule('FAULT_FULFIL', 'A fault report is handled through a maintenance ticket, not fulfilled');
      default:
        throw ApiError.internal(`unknown request kind ${req.kind}`);
    }
  }
}
