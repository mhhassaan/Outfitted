import { Inject, Injectable } from '@nestjs/common';
import type { AssetCondition } from '@prisma/client';
import { AssetLifecycle } from '../assets/asset-lifecycle.service';
import { assertCanManageCategory } from '../assets/asset-scope';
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
    private readonly life: AssetLifecycle,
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
        if (line.cancelledAt) throw denied(ApiError.conflict('The line was cancelled', { lineId: line.id }));
        const open = Number(line.quantity) - Number(line.fulfilledQuantity);
        if (open <= 0) throw denied(ApiError.conflict('The line is already fulfilled', { lineId: line.id }));
        // One asset is one unit: without a quantity, an asset hand over counts 1, not every open unit of the line.
        const quantity = input.quantity ?? (input.assetId ? 1 : open);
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

      await this.completeIfDone(id, req, principal, now);
    });
    return this.requests.detailById(id);
  }

  /** FR-REQ-029: complete when every line is fulfilled or cancelled, and record who did it. An urgent request still waiting for its approval stays IN_FULFILMENT. */
  private async completeIfDone(id: string, req: { number: number; requesterId: string }, principal: Principal, now: Date): Promise<void> {
    const lines = await this.db.requestLine.findMany({ where: { requestId: id }, select: { quantity: true, fulfilledQuantity: true, cancelledAt: true } });
    const all = lines.every((l) => l.cancelledAt !== null || Number(l.fulfilledQuantity) >= Number(l.quantity));
    const cur = await this.db.request.findUniqueOrThrow({ where: { id }, select: { fulfilledBeforeApproval: true, decidedAt: true } });
    const approvalPending = cur.fulfilledBeforeApproval && cur.decidedAt === null;
    if (!all || approvalPending) return;
    await this.db.request.update({ where: { id }, data: { status: 'COMPLETED', completedAt: now, completedById: principal.userId, version: { increment: 1 } } });
    const names = await this.db.requestLine.findMany({
      where: { requestId: id, cancelledAt: null },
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

  /**
   * Cancel one line of an approved request and give a note (FR-ASG-030, FR-REQ-029). A held asset is released. The line counts as done.
   * The fulfiller cancels the whole request instead when no line would be left to fulfil.
   */
  async cancelLine(id: string, lineId: string, note: string, principal: Principal): Promise<RequestDetailView> {
    const denied = (e: ApiError) => e.withDenied({ action: 'request.line.cancel', entityType: 'request', entityId: id, input: { lineId } });
    await this.prisma.runInTx(async () => {
      const now = this.clock.now();
      await this.db.$queryRaw`SELECT id FROM requests WHERE id = ${id}::uuid FOR UPDATE`;
      const req = await this.db.request.findUnique({ where: { id }, select: { id: true, number: true, status: true, requesterId: true, kind: true } });
      if (!req) throw ApiError.notFound('Request');
      if (req.status !== 'APPROVED' && req.status !== 'IN_FULFILMENT') {
        throw denied(new ApiError('INVALID_TRANSITION', `The request is ${req.status}; only an approved request can lose a line`, { from: req.status }));
      }
      const lines = await this.db.requestLine.findMany({ where: { requestId: id }, orderBy: { createdAt: 'asc' } });
      const line = lines.find((l) => l.id === lineId);
      if (!line) throw ApiError.notFound('Request line');
      if (line.cancelledAt) throw denied(ApiError.conflict('The line is already cancelled', { lineId }));
      if (line.itemModelId) {
        // The same category limit as reserve and fulfil: a role cannot cancel a line it cannot fulfil.
        const model = await this.db.itemModel.findUnique({ where: { id: line.itemModelId }, select: { categoryId: true, category: { select: { name: true } } } });
        if (model) {
          try {
            assertCanManageCategory(principal, await this.life.managingRole(model.categoryId), model.category.name);
          } catch (e) {
            throw e instanceof ApiError ? denied(e) : e;
          }
        }
      }
      if (Number(line.fulfilledQuantity) >= Number(line.quantity)) throw denied(ApiError.conflict('The line is already fulfilled', { lineId }));
      const stillOpen = lines.filter((l) => l.id !== lineId && !l.cancelledAt);
      const anyFulfilled = lines.some((l) => Number(l.fulfilledQuantity) > 0);
      if (stillOpen.length === 0 && !anyFulfilled) {
        throw denied(ApiError.businessRule('LAST_LINE', 'This is the last line and nothing is fulfilled. Cancel the whole request instead.'));
      }
      const released = line.assetId && (req.kind === 'NEW_ITEM' || req.kind === 'REPLACEMENT') && Number(line.fulfilledQuantity) === 0 ? line.assetId : null;
      await this.db.requestLine.update({
        where: { id: lineId },
        data: { cancelledAt: now, cancelledById: principal.userId, cancelNote: note.trim(), ...(released ? { assetId: null } : {}) },
      });
      if (req.status === 'APPROVED') await this.db.request.update({ where: { id }, data: { status: 'IN_FULFILMENT', version: { increment: 1 } } });
      await this.audit.record({
        action: AuditAction.REQUEST_LINE_CANCEL,
        entityType: 'request',
        entityId: id,
        reason: note.trim(),
        before: { lineId, quantity: Number(line.quantity), fulfilledQuantity: Number(line.fulfilledQuantity), heldAssetId: released },
        after: { lineId, cancelled: true, number: req.number, by: principal.userId, heldAssetReleased: released !== null },
      });
      await this.completeIfDone(id, req, principal, now);
    });
    return this.requests.detailById(id);
  }

  /**
   * Hold an IN_STOCK asset for one line (FR-REQ-028). The first hold starts fulfilment: APPROVED moves to IN_FULFILMENT, so the
   * requester can no longer cancel (BR-015). Only a line for one piece of a NEW_ITEM or REPLACEMENT request can hold an asset.
   */
  async reserve(id: string, lineId: string, assetId: string, principal: Principal): Promise<RequestDetailView> {
    const denied = (e: ApiError) => e.withDenied({ action: 'request.reserve', entityType: 'request', entityId: id, input: { lineId, assetId } });
    await this.prisma.runInTx(async () => {
      await this.db.$queryRaw`SELECT id FROM requests WHERE id = ${id}::uuid FOR UPDATE`;
      const req = await this.db.request.findUnique({ where: { id }, select: { id: true, number: true, status: true, kind: true } });
      if (!req) throw ApiError.notFound('Request');
      const line = await this.db.requestLine.findFirst({ where: { id: lineId, requestId: id } });
      if (!line) throw ApiError.notFound('Request line');
      if (req.status !== 'APPROVED' && req.status !== 'IN_FULFILMENT') {
        throw denied(new ApiError('INVALID_TRANSITION', `The request is ${req.status}; only an approved request can hold assets`, { from: req.status }));
      }
      if (req.kind !== 'NEW_ITEM' && req.kind !== 'REPLACEMENT') throw ApiError.validation([{ field: 'lineId', message: 'only a new item or replacement line can hold an asset' }]);
      if (!line.itemModelId || Number(line.quantity) !== 1) throw ApiError.validation([{ field: 'lineId', message: 'only a line for one item of a model can hold an asset' }]);
      if (line.cancelledAt) throw denied(ApiError.conflict('The line was cancelled', { lineId }));
      if (Number(line.fulfilledQuantity) > 0) throw denied(ApiError.conflict('The line is already fulfilled', { lineId }));
      if (line.assetId) throw denied(ApiError.conflict('The line already holds an asset; release it first', { assetId: line.assetId }));
      const asset = await this.db.asset.findUnique({
        where: { id: assetId },
        select: { id: true, tag: true, status: true, itemModelId: true, disposalPending: true, isLoanPool: true, itemModel: { select: { categoryId: true, category: { select: { name: true } } } } },
      });
      if (!asset) throw ApiError.validation([{ field: 'assetId', message: 'asset not found' }]);
      // The same category limit as the hand over: a role that cannot hand the asset over cannot hold it either.
      assertCanManageCategory(principal, await this.life.managingRole(asset.itemModel.categoryId), asset.itemModel.category.name);
      if (asset.itemModelId !== line.itemModelId) throw ApiError.validation([{ field: 'assetId', message: `${asset.tag} is not the requested model` }]);
      if (asset.status !== 'IN_STOCK' || asset.disposalPending || asset.isLoanPool) {
        throw denied(ApiError.conflict(`${asset.tag} is not free to hold`, { status: asset.status, disposalPending: asset.disposalPending, loanPool: asset.isLoanPool }));
      }
      const other = await this.db.requestLine.findFirst({
        where: { assetId, fulfilledQuantity: 0, request: { status: { in: ['APPROVED', 'IN_FULFILMENT'] } } },
        select: { request: { select: { number: true } } },
      });
      if (other) throw denied(ApiError.conflict(`${asset.tag} is already held for request ${other.request.number}`, { requestNumber: other.request.number }));
      await this.db.requestLine.update({ where: { id: lineId }, data: { assetId } });
      if (req.status === 'APPROVED') await this.db.request.update({ where: { id }, data: { status: 'IN_FULFILMENT', version: { increment: 1 } } });
      await this.audit.record({
        action: AuditAction.REQUEST_RESERVE,
        entityType: 'request',
        entityId: id,
        before: { status: req.status, lineId, assetId: null },
        after: { status: 'IN_FULFILMENT', lineId, assetId, assetTag: asset.tag, number: req.number, by: principal.userId },
      });
    });
    return this.requests.detailById(id);
  }

  /** Release the asset a line holds. The request stays IN_FULFILMENT: fulfilment has started (BR-015). */
  async release(id: string, lineId: string, principal: Principal): Promise<RequestDetailView> {
    await this.prisma.runInTx(async () => {
      await this.db.$queryRaw`SELECT id FROM requests WHERE id = ${id}::uuid FOR UPDATE`;
      const req = await this.db.request.findUnique({ where: { id }, select: { id: true, number: true, status: true } });
      if (!req) throw ApiError.notFound('Request');
      const line = await this.db.requestLine.findFirst({ where: { id: lineId, requestId: id }, include: { asset: { select: { tag: true } } } });
      if (!line) throw ApiError.notFound('Request line');
      if (!line.assetId || Number(line.fulfilledQuantity) > 0) throw ApiError.conflict('The line holds no asset to release', { lineId });
      if (req.status !== 'APPROVED' && req.status !== 'IN_FULFILMENT') throw new ApiError('INVALID_TRANSITION', `The request is ${req.status}`, { from: req.status });
      await this.db.requestLine.update({ where: { id: lineId }, data: { assetId: null } });
      await this.audit.record({
        action: AuditAction.REQUEST_RESERVE_RELEASE,
        entityType: 'request',
        entityId: id,
        before: { lineId, assetId: line.assetId, assetTag: line.asset?.tag ?? null },
        after: { lineId, assetId: null, number: req.number, by: principal.userId },
      });
    });
    return this.requests.detailById(id);
  }

  private async fulfilLine(
    req: { id: string; number: number; kind: string; reason: string; requesterId: string; toLocationId: string | null },
    line: { id: string; itemModelId: string | null; softwareLicenseId: string | null; assetId: string | null; quantity: unknown },
    input: FulfilLineBody,
    quantity: number,
    recipientId: string,
    principal: Principal,
  ): Promise<{ assetId?: string; returnStatus?: 'RETURNED' | 'RETURNED_DAMAGED'; refs: Record<string, unknown> }> {
    // A consumable item (a pen, paper) has no asset to hand over. It is issued from stock, whatever the request kind.
    let kind: string = req.kind;
    // A software license line of a NEW_ITEM request (the joiner kit holds licenses) gives a seat, not an asset.
    if (kind === 'NEW_ITEM' && line.softwareLicenseId && !line.itemModelId) kind = 'LICENSE';
    if ((kind === 'NEW_ITEM' || kind === 'REPLACEMENT') && line.itemModelId && !line.assetId) {
      const model = await this.db.itemModel.findUnique({ where: { id: line.itemModelId }, select: { isSerialised: true, category: { select: { kind: true } } } });
      if (model && !model.isSerialised && model.category.kind === 'CONSUMABLE') kind = 'CONSUMABLE';
    }
    switch (kind) {
      case 'NEW_ITEM':
      case 'REPLACEMENT': {
        if (line.assetId && input.assetId && input.assetId !== line.assetId) {
          throw ApiError.validation([{ field: 'lines', message: 'the line holds another asset; release it first' }]);
        }
        const assetId = input.assetId ?? line.assetId;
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
          {
            ...(req.toLocationId ? { toLocationId: req.toLocationId } : { toUserId: recipientId }),
            reason: input.note && input.note.length >= 10 ? input.note : `Transfer request ${req.number}: ${req.reason}`.slice(0, 500),
            requestId: req.id,
          },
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
