import { Inject, Injectable } from '@nestjs/common';
import { AdjustmentReason, Prisma, StockMovementType } from '@prisma/client';
import { AuditAction } from '../audit/audit-actions';
import { ApprovalEngine } from '../approvals/approval-engine.service';
import { AuditService } from '../audit/audit.service';
import { ApiError } from '../common/api-error';
import { ClockService } from '../common/clock.service';
import { Page, parseFilters, parsePagination, toPage } from '../common/pagination';
import type { Principal } from '../common/permissions';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { FlatQuery } from '../assets/flat-query';
import { CancelAdjustmentBody, CreateAdjustmentBody, DecisionBody, ReverseBody } from './stock.dto';
import { STOCK_APPROVAL_PORT, StockApprovalPort } from './stock-approval.port';
import { StockLedgerService } from './stock-ledger.service';
import { assessAdjustment } from './stock-math';
import { ADJUSTMENT_STATUSES, PROOF_REASONS, StockPerm } from './stock-permissions';
import { REQUEST_LINE_REFERENCE_PREFIX } from './stock-issue.port';

const D = (v: Prisma.Decimal | string | number) => new Prisma.Decimal(v);

const ADJ_INCLUDE = {
  itemModel: { select: { id: true, name: true, unit: true } },
  stockLocation: { select: { id: true, name: true, kind: true } },
  requestedBy: { select: { id: true, name: true } },
  decidedBy: { select: { id: true, name: true } },
} satisfies Prisma.StockAdjustmentInclude;
type AdjRow = Prisma.StockAdjustmentGetPayload<{ include: typeof ADJ_INCLUDE }>;

export function toAdjustmentView(a: AdjRow) {
  return {
    id: a.id,
    number: a.number,
    status: a.status,
    stockLocation: a.stockLocation,
    itemModel: a.itemModel,
    delta: a.delta.toString(),
    reasonCode: a.reasonCode,
    valueAmount: a.valueAmount.toString(),
    percentOfLevel: a.percentOfLevel.toString(),
    reversesMovementId: a.reversesMovementId,
    stockCountLineId: a.stockCountLineId,
    requestedBy: a.requestedBy,
    decidedBy: a.decidedBy,
    decidedAt: a.decidedAt?.toISOString() ?? null,
    appliedAt: a.appliedAt?.toISOString() ?? null,
    rejectionReason: a.rejectionReason,
    note: a.note,
    createdAt: a.createdAt.toISOString(),
  };
}

export interface CreateAdjustmentInput {
  id?: string;
  stockLocationId: string;
  itemModelId: string;
  delta: Prisma.Decimal;
  reasonCode: AdjustmentReason;
  note: string;
  requestedById: string;
  attachmentId?: string;
  reversesMovementId?: string;
  stockCountLineId?: string;
  /** Cost to give units that come back (a reversed issue). */
  restoreUnitCost?: Prisma.Decimal | null;
  /** Audit action of the creation row: stock.adjust.request, or stock.reverse for a reversal, or none (counts audit themselves). */
  audit: 'REQUEST' | 'REVERSE' | 'NONE';
}

export interface DecisionContext {
  /** Approval row that made the final decision, when the engine decided. */
  approvalId?: string | null;
  deciderId: string;
  comment?: string | null;
}

/**
 * StockAdjustment lifecycle (SRS 4.5.11, FR-STK-017 to FR-STK-019, FR-STK-027, FR-STK-028): create (applied at once under
 * both limits, otherwise PENDING_APPROVAL through the approval port), apply on approval with a re-check of the level,
 * reject, cancel and reversal of a wrong movement.
 */
@Injectable()
export class StockAdjustmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly clock: ClockService,
    private readonly settings: SettingsService,
    private readonly ledger: StockLedgerService,
    @Inject(STOCK_APPROVAL_PORT) private readonly approvals: StockApprovalPort,
    private readonly engine: ApprovalEngine,
  ) {}

  private get db() {
    return this.prisma.client;
  }

  private async load(id: string): Promise<AdjRow> {
    const a = await this.db.stockAdjustment.findUnique({ where: { id }, include: ADJ_INCLUDE });
    if (!a) throw ApiError.notFound('Stock adjustment');
    return a;
  }

  async limits(): Promise<{ amount: number; percent: number }> {
    const [amount, percent] = await Promise.all([this.settings.get<number>('stock.adjustApprovalAmount'), this.settings.get<number>('stock.adjustApprovalPercent')]);
    return { amount: Number(amount), percent: Number(percent) };
  }

  // ---- queries -----------------------------------------------------------------------------------------------------

  async list(q: FlatQuery): Promise<Page<ReturnType<typeof toAdjustmentView>>> {
    const paging = parsePagination(q);
    const f = parseFilters(q as unknown as Record<string, unknown>, ['status', 'stockLocationId', 'itemModelId', 'reasonCode']);
    for (const s of f.status ?? []) if (!(ADJUSTMENT_STATUSES as readonly string[]).includes(s)) throw ApiError.validation([{ field: 'filter[status]', message: `unknown status ${s}` }]);
    const where: Prisma.StockAdjustmentWhereInput = {
      ...(f.status && { status: { in: f.status as never[] } }),
      ...(f.stockLocationId && { stockLocationId: { in: f.stockLocationId } }),
      ...(f.itemModelId && { itemModelId: { in: f.itemModelId } }),
      ...(f.reasonCode && { reasonCode: { in: f.reasonCode as never[] } }),
    };
    const [rows, total] = await Promise.all([
      this.db.stockAdjustment.findMany({ where, include: ADJ_INCLUDE, orderBy: [{ createdAt: 'desc' }, { number: 'desc' }], skip: paging.skip, take: paging.take }),
      this.db.stockAdjustment.count({ where }),
    ]);
    return toPage(rows.map(toAdjustmentView), total, paging);
  }

  async get(id: string) {
    const a = await this.load(id);
    const attachments = await this.db.attachment.findMany({ where: { ownerType: 'STOCK_ADJUSTMENT', ownerId: id }, select: { id: true, fileName: true, kind: true, sizeBytes: true } });
    const chain = await this.db.approval.count({ where: { subjectType: 'STOCK_ADJUSTMENT', subjectId: id } });
    return { ...toAdjustmentView(a), attachments, approvalChain: chain > 0 };
  }

  // ---- create ------------------------------------------------------------------------------------------------------

  /** POST /stock/adjustments. */
  async create(body: CreateAdjustmentBody, principal: Pick<Principal, 'userId'>) {
    const adj = await this.createInternal({
      id: body.id,
      stockLocationId: body.stockLocationId,
      itemModelId: body.itemModelId,
      delta: D(body.delta),
      reasonCode: body.reasonCode,
      note: body.note,
      requestedById: principal.userId,
      attachmentId: body.attachmentId,
      audit: 'REQUEST',
    });
    return this.get(adj.id);
  }

  /**
   * Shared by the endpoint, reversals and counts. Joins the caller's transaction. Returns the adjustment row; read
   * `status` to see whether it applied.
   */
  async createInternal(input: CreateAdjustmentInput): Promise<AdjRow> {
    return this.prisma.runInTx(async () => {
      if (input.delta.isZero()) throw ApiError.validation([{ field: 'delta', message: 'delta must not be 0' }]);
      const item = await this.ledger.stockableItem(input.itemModelId);
      const loc = await this.ledger.activeLocation(input.stockLocationId);
      this.ledger.assertQuantity(item, input.delta.abs(), 'delta');
      if (input.reasonCode === 'THEFT' && input.note.trim().length < 10) throw ApiError.validation([{ field: 'note', message: 'THEFT needs a note naming the report or reference' }]);
      if (input.id && (await this.db.stockAdjustment.findUnique({ where: { id: input.id }, select: { id: true } }))) throw ApiError.conflict('An adjustment with this id already exists');
      await this.ledger.lockLevels([{ itemModelId: item.id, stockLocationId: loc.id }]);
      const level = await this.ledger.levelOf(item.id, loc.id);
      if (level.quantity.plus(input.delta).isNegative()) {
        throw new ApiError('INSUFFICIENT_STOCK', `The adjustment would take ${item.name} at ${loc.name} below zero (${level.quantity.toString()} on hand)`, {
          itemModelId: item.id,
          stockLocationId: loc.id,
          available: level.quantity.toString(),
          requested: input.delta.abs().toString(),
        }).withDenied({
          action: AuditAction.STOCK_ADJUST_APPLY,
          entityType: 'stock_level',
          input: { itemModelId: item.id, stockLocationId: loc.id, delta: input.delta.toString(), reasonCode: input.reasonCode },
        });
      }
      const cost = level.avgUnitCost.gt(0) ? level.avgUnitCost : (item.defaultUnitCost ?? D(0));
      const assessment = assessAdjustment(input.delta, level.quantity, cost, await this.limits());
      if (input.attachmentId) {
        const ok = input.id ? await this.db.attachment.findFirst({ where: { id: input.attachmentId, ownerType: 'STOCK_ADJUSTMENT', ownerId: input.id }, select: { id: true } }) : null;
        if (!ok) throw ApiError.validation([{ field: 'attachmentId', message: 'attachment not found for this adjustment id (upload it with ownerType STOCK_ADJUSTMENT and the id sent here)' }]);
      }
      if (assessment.needsApproval && (PROOF_REASONS as readonly string[]).includes(input.reasonCode) && !input.attachmentId) {
        throw ApiError.businessRule('BR-223', `${input.reasonCode} above the approval limits needs a proof attachment`, { reasonCode: input.reasonCode });
      }
      const created = await this.db.stockAdjustment.create({
        data: {
          ...(input.id && { id: input.id }),
          stockLocationId: loc.id,
          itemModelId: item.id,
          delta: input.delta,
          reasonCode: input.reasonCode,
          reversesMovementId: input.reversesMovementId ?? null,
          stockCountLineId: input.stockCountLineId ?? null,
          valueAmount: assessment.valueAmount,
          percentOfLevel: assessment.percentOfLevel,
          status: 'PENDING_APPROVAL',
          requestedById: input.requestedById,
          note: input.note,
        },
        select: { id: true, number: true },
      });
      const state = {
        stockLocationId: loc.id,
        itemModelId: item.id,
        delta: input.delta.toString(),
        reasonCode: input.reasonCode,
        valueAmount: assessment.valueAmount.toString(),
        percentOfLevel: assessment.percentOfLevel.toString(),
        overAmount: assessment.overAmount,
        overPercent: assessment.overPercent,
        reversesMovementId: input.reversesMovementId ?? null,
        stockCountLineId: input.stockCountLineId ?? null,
      };
      if (input.audit === 'REQUEST') {
        await this.audit.record({
          action: AuditAction.STOCK_ADJUST_REQUEST,
          entityType: 'stock_adjustment',
          entityId: created.id,
          after: { ...state, number: created.number, status: 'PENDING_APPROVAL' },
          reason: input.note,
        });
      } else if (input.audit === 'REVERSE') {
        await this.audit.record({
          action: AuditAction.STOCK_REVERSE,
          entityType: 'stock_movement',
          entityId: input.reversesMovementId!,
          after: { ...state, adjustmentId: created.id, number: created.number },
          reason: input.note,
        });
      }
      if (assessment.needsApproval) {
        await this.approvals.submit({
          id: created.id,
          number: created.number,
          stockLocationId: loc.id,
          itemModelId: item.id,
          delta: input.delta.toString(),
          reasonCode: input.reasonCode,
          valueAmount: assessment.valueAmount.toString(),
          percentOfLevel: assessment.percentOfLevel.toString(),
          requestedById: input.requestedById,
          note: input.note,
        });
        await this.notifyApprovers(created.id, created.number, item.name, loc.name, input.requestedById);
      } else {
        await this.applyPending(created.id, { deciderId: input.requestedById }, { restoreUnitCost: input.restoreUnitCost ?? null, immediate: true });
      }
      return this.load(created.id);
    });
  }

  private async notifyApprovers(adjustmentId: string, number: number, item: string, location: string, requesterId: string): Promise<void> {
    const users = await this.db.user.findMany({
      where: {
        id: { not: requesterId },
        status: { not: 'INACTIVE' },
        userRolesByUser: { some: { role: { archivedAt: null, rolePermissionsByRole: { some: { permission: { code: StockPerm.APPROVE } } } } } },
      },
      select: { id: true },
    });
    if (!users.length) return;
    await this.db.notification.createMany({
      data: users.map((u) => ({
        userId: u.id,
        type: 'STOCK_ADJUST_PENDING' as const,
        title: 'Stock adjustment waiting',
        message: `Adjustment ${number} for ${item} at ${location} needs your decision.`.slice(0, 500),
        link: `/stock/adjustments?status=PENDING_APPROVAL`,
        entityType: 'stock_adjustment',
        entityId: adjustmentId,
        dedupeKey: `STOCK_ADJUST_PENDING:${adjustmentId}`,
      })),
      skipDuplicates: true,
    });
  }

  // ---- decide ------------------------------------------------------------------------------------------------------

  /** POST /stock/adjustments/{id}/decision: direct decision when no approval chain exists for the adjustment. */
  async decide(id: string, body: DecisionBody, principal: Principal) {
    return this.prisma.runInTx(async () => {
      const a = await this.load(id);
      if (a.status !== 'PENDING_APPROVAL') throw new ApiError('INVALID_TRANSITION', `The adjustment is ${a.status} and cannot be decided`, { status: a.status });
      // With a saved chain the shared engine decides: this endpoint decides the current step for the caller.
      const step = await this.db.approval.findFirst({
        where: { subjectType: 'STOCK_ADJUSTMENT', subjectId: id, status: { in: ['PENDING', 'ESCALATED'] } },
        orderBy: [{ stepOrder: 'asc' }, { attempt: 'desc' }],
        select: { id: true },
      });
      if (step) {
        await this.engine.decide(step.id, body.decision, { comment: body.comment ?? null }, principal);
        return this.get(id);
      }
      if (a.requestedById === principal.userId) {
        throw new ApiError('SELF_APPROVAL', 'The person who requested an adjustment cannot decide it', { requestedById: a.requestedById }).withDenied({
          action: body.decision === 'APPROVE' ? AuditAction.STOCK_ADJUST_APPLY : AuditAction.STOCK_ADJUST_REJECT,
          entityType: 'stock_adjustment',
          entityId: id,
          input: { decision: body.decision },
        });
      }
      if (body.decision === 'APPROVE') await this.applyPending(id, { deciderId: principal.userId, comment: body.comment ?? null });
      else {
        if (!body.comment || body.comment.trim().length < 10) throw ApiError.validation([{ field: 'comment', message: 'a rejection needs a comment of at least 10 characters' }]);
        await this.reject(id, { deciderId: principal.userId, comment: body.comment });
      }
      return this.get(id);
    });
  }

  /**
   * Writes the ADJUST movement of a pending adjustment in the caller's transaction: locks the level, re-checks that a
   * negative delta still fits (409 INSUFFICIENT_STOCK, the adjustment stays pending, FR-STK-019), sets APPLIED and
   * finishes the side effects (reopen of a request line, notice to the recipient, count completion).
   */
  async applyPending(id: string, ctx: DecisionContext, opts: { restoreUnitCost?: Prisma.Decimal | null; immediate?: boolean } = {}): Promise<void> {
    await this.prisma.runInTx(async () => {
      const a = await this.load(id);
      if (a.status !== 'PENDING_APPROVAL') throw new ApiError('INVALID_TRANSITION', `The adjustment is ${a.status} and cannot be applied`, { status: a.status });
      await this.ledger.lockLevels([{ itemModelId: a.itemModelId, stockLocationId: a.stockLocationId }]);
      const level = await this.ledger.levelOf(a.itemModelId, a.stockLocationId);
      let unitCost = opts.restoreUnitCost ?? null;
      if (!unitCost && a.delta.gt(0) && level.avgUnitCost.isZero()) {
        const item = await this.db.itemModel.findUnique({ where: { id: a.itemModelId }, select: { defaultUnitCost: true } });
        unitCost = item?.defaultUnitCost ?? null;
      }
      const original = a.reversesMovementId
        ? await this.db.stockMovement.findUnique({
            where: { id: a.reversesMovementId },
            select: { type: true, quantity: true, unitCost: true, reference: true, requestId: true, recipientUserId: true },
          })
        : null;
      if (original && !unitCost && a.delta.gt(0)) unitCost = original.unitCost;
      const now = this.clock.now();
      const m = await this.ledger.move({
        itemModelId: a.itemModelId,
        stockLocationId: a.stockLocationId,
        type: 'ADJUST' as StockMovementType,
        quantity: a.delta,
        unitCost,
        reasonCode: a.reasonCode,
        reversesMovementId: a.reversesMovementId,
        stockCountLineId: a.stockCountLineId,
        stockAdjustmentId: a.id,
        approvalId: ctx.approvalId ?? null,
        performedById: a.requestedById,
        reference: `ADJ-${a.number}`,
        note: a.note,
        deniedAction: AuditAction.STOCK_ADJUST_APPLY,
      });
      await this.db.stockAdjustment.update({ where: { id: a.id }, data: { status: 'APPLIED', ...(opts.immediate ? {} : { decidedById: ctx.deciderId, decidedAt: now }), appliedAt: now } });
      await this.audit.record({
        action: AuditAction.STOCK_ADJUST_APPLY,
        entityType: 'stock_adjustment',
        entityId: a.id,
        before: { status: a.status },
        after: {
          status: 'APPLIED',
          movementId: m.id,
          balanceAfter: m.balanceAfter.toString(),
          delta: a.delta.toString(),
          approvalId: ctx.approvalId ?? null,
          decidedById: opts.immediate ? null : ctx.deciderId,
        },
        reason: ctx.comment && ctx.comment.trim().length >= 10 ? ctx.comment : (a.note ?? 'Stock adjustment applied'),
      });
      if (original) await this.afterReversal(a, original, m.id);
      if (a.stockCountLineId) await this.completeCountIfDone(a.stockCountLineId);
      if (!opts.immediate && a.requestedById !== ctx.deciderId) {
        await this.db.notification.createMany({
          data: [
            {
              userId: a.requestedById,
              type: 'REQUEST_DECIDED' as const,
              title: 'Stock adjustment approved',
              message: `Adjustment ${a.number} for ${a.itemModel.name} at ${a.stockLocation.name} was approved and applied.`.slice(0, 500),
              link: '/stock/adjustments',
              entityType: 'stock_adjustment',
              entityId: a.id,
              dedupeKey: `STOCK_ADJUST_DECIDED:${a.id}`,
            },
          ],
          skipDuplicates: true,
        });
      }
    });
  }

  /** Reopens the request line of a reversed ISSUE and tells the recipient their record changed (FR-STK-028). */
  private async afterReversal(
    a: AdjRow,
    original: { type: StockMovementType; quantity: Prisma.Decimal; reference: string | null; requestId: string | null; recipientUserId: string | null },
    movementId: string,
  ): Promise<void> {
    if (original.type !== 'ISSUE' && original.type !== 'BULK_ISSUE') return;
    let reopened: string | null = null;
    const lineId = original.reference?.startsWith(REQUEST_LINE_REFERENCE_PREFIX) ? original.reference.slice(REQUEST_LINE_REFERENCE_PREFIX.length) : null;
    if (original.type === 'ISSUE' && lineId && /^[0-9a-f-]{36}$/i.test(lineId)) {
      const line = await this.db.requestLine.findUnique({ where: { id: lineId }, select: { id: true, requestId: true, fulfilledQuantity: true } });
      if (line) {
        const left = Prisma.Decimal.max(D(0), line.fulfilledQuantity.minus(original.quantity.abs()));
        await this.db.requestLine.update({ where: { id: line.id }, data: { fulfilledQuantity: left } });
        await this.db.request.updateMany({ where: { id: line.requestId, status: 'COMPLETED' }, data: { status: 'IN_FULFILMENT' } });
        reopened = line.id;
      }
    }
    if (original.recipientUserId) {
      await this.db.notification.createMany({
        data: [
          {
            userId: original.recipientUserId,
            type: 'REQUEST_FULFILLED' as const,
            title: 'An issue to you was corrected',
            message: `The ${a.itemModel.name} issued to you was reversed as a mistake${reopened ? '; your request line is open again' : ''}.`.slice(0, 500),
            link: original.requestId ? `/requests/${original.requestId}` : '/my/items',
            entityType: 'stock_movement',
            entityId: movementId,
            dedupeKey: `STOCK_REVERSED:${a.id}`,
          },
        ],
        skipDuplicates: true,
      });
    }
  }

  private async completeCountIfDone(stockCountLineId: string): Promise<void> {
    const line = await this.db.stockCountLine.findUnique({ where: { id: stockCountLineId }, select: { stockCountId: true } });
    if (line) await this.completeCount(line.stockCountId);
  }

  /** A SUBMITTED count becomes APPLIED once every adjustment it raised is APPLIED (FR-STK-015). */
  async completeCount(countId: string): Promise<boolean> {
    const count = await this.db.stockCount.findUnique({ where: { id: countId }, select: { id: true, status: true } });
    if (!count || count.status !== 'SUBMITTED') return false;
    const open = await this.db.stockAdjustment.count({ where: { stockCountLine: { stockCountId: count.id }, status: { not: 'APPLIED' } } });
    if (open > 0) return false;
    await this.db.stockCount.update({ where: { id: count.id }, data: { status: 'APPLIED', appliedAt: this.clock.now() } });
    await this.audit.record({
      action: AuditAction.STOCKCOUNT_APPLY,
      entityType: 'stock_count',
      entityId: count.id,
      before: { status: 'SUBMITTED' },
      after: { status: 'APPLIED' },
      reason: 'All count adjustments are applied',
    });
    return true;
  }

  /** Rejects a pending adjustment (no stock change). */
  async reject(id: string, ctx: { deciderId: string; comment: string }): Promise<void> {
    await this.prisma.runInTx(async () => {
      const a = await this.load(id);
      if (a.status !== 'PENDING_APPROVAL') throw new ApiError('INVALID_TRANSITION', `The adjustment is ${a.status} and cannot be rejected`, { status: a.status });
      await this.db.stockAdjustment.update({ where: { id }, data: { status: 'REJECTED', decidedById: ctx.deciderId, decidedAt: this.clock.now(), rejectionReason: ctx.comment } });
      await this.audit.record({
        action: AuditAction.STOCK_ADJUST_REJECT,
        entityType: 'stock_adjustment',
        entityId: id,
        before: { status: a.status },
        after: { status: 'REJECTED', rejectionReason: ctx.comment },
        reason: ctx.comment,
      });
      await this.db.notification.createMany({
        data: [
          {
            userId: a.requestedById,
            type: 'REQUEST_DECIDED' as const,
            title: 'Stock adjustment rejected',
            message: `Adjustment ${a.number} for ${a.itemModel.name} was rejected: ${ctx.comment}`.slice(0, 500),
            link: '/stock/adjustments',
            entityType: 'stock_adjustment',
            entityId: id,
            dedupeKey: `STOCK_ADJUST_DECIDED:${id}`,
          },
        ],
        skipDuplicates: true,
      });
    });
  }

  /** POST /stock/adjustments/{id}/cancel: the requester withdraws a pending adjustment. */
  async cancel(id: string, body: CancelAdjustmentBody, principal: Pick<Principal, 'userId'>) {
    await this.prisma.runInTx(async () => {
      const a = await this.load(id);
      if (a.requestedById !== principal.userId) throw ApiError.forbidden('Only the requester can cancel an adjustment');
      if (a.status !== 'PENDING_APPROVAL') throw new ApiError('INVALID_TRANSITION', `The adjustment is ${a.status} and cannot be cancelled`, { status: a.status });
      await this.db.stockAdjustment.update({ where: { id }, data: { status: 'CANCELLED' } });
      await this.audit.record({
        action: AuditAction.STOCK_ADJUST_REJECT,
        entityType: 'stock_adjustment',
        entityId: id,
        before: { status: a.status },
        after: { status: 'CANCELLED' },
        reason: body.reason.length >= 10 ? body.reason : `Cancelled by the requester: ${body.reason}`,
      });
    });
    return this.get(id);
  }

  // ---- reversal ----------------------------------------------------------------------------------------------------

  /**
   * POST /stock/movements/{id}/reverse (FR-STK-027). The reversal is an adjustment with `reversesMovementId` and delta
   * equal to minus the original quantity, applied at once under the limits and held for approval above them. A paired
   * movement (bulk issue, transfer, return) is reversed on both legs.
   */
  async reverse(movementId: string, body: ReverseBody, principal: Pick<Principal, 'userId'>) {
    return this.prisma.runInTx(async () => {
      const m = await this.db.stockMovement.findUnique({ where: { id: movementId } });
      if (!m) throw ApiError.notFound('Stock movement');
      const refuse = (message: string, why: string) =>
        new ApiError('REVERSAL_NOT_ALLOWED', message, { reason: why, movementId }).withDenied({
          action: AuditAction.STOCK_REVERSE,
          entityType: 'stock_movement',
          entityId: movementId,
          input: { reason: why },
        });
      if (m.goodsReceiptLineId) throw refuse('Reverse the goods receipt to correct this movement', 'GOODS_RECEIPT');
      if (m.type === 'ADJUST') throw refuse('An adjustment cannot be reversed; make a new adjustment', 'ADJUST');
      const partner = m.counterpartId ? await this.db.stockMovement.findUnique({ where: { id: m.counterpartId } }) : await this.db.stockMovement.findFirst({ where: { counterpartId: m.id } });
      const legs = partner ? [m, partner].sort((x, y) => (x.quantity.isNegative() === y.quantity.isNegative() ? 0 : x.quantity.isNegative() ? -1 : 1)) : [m];
      const days = Number(await this.settings.get<number>('stock.reverseWindowDays'));
      const earliest = new Date(this.clock.now().getTime() - days * 86_400_000);
      for (const leg of legs) {
        if (leg.type === 'ADJUST') throw refuse('An adjustment cannot be reversed', 'ADJUST');
        if (leg.occurredAt < earliest) throw refuse(`Movements can be reversed within ${days} days`, 'WINDOW');
        if (await this.db.stockAdjustment.findFirst({ where: { reversesMovementId: leg.id }, select: { id: true } })) throw refuse('This movement was already reversed', 'ALREADY_REVERSED');
      }
      const results: AdjRow[] = [];
      for (const leg of legs) {
        results.push(
          await this.createInternal({
            stockLocationId: leg.stockLocationId,
            itemModelId: leg.itemModelId,
            delta: leg.quantity.neg(),
            reasonCode: body.reasonCode,
            note: body.note,
            requestedById: principal.userId,
            reversesMovementId: leg.id,
            restoreUnitCost: leg.unitCost,
            audit: 'REVERSE',
          }),
        );
      }
      const first = results.find((r) => r.reversesMovementId === m.id) ?? results[0];
      const other = results.find((r) => r.id !== first.id);
      return { ...toAdjustmentView(first), ...(other && { pairedAdjustment: toAdjustmentView(other) }) };
    });
  }
}
