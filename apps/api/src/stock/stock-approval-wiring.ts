import { Injectable, OnModuleInit } from '@nestjs/common';
import { ApprovalEngine } from '../approvals/approval-engine.service';
import { ApprovalSubjectHandler, ApprovalSubjectInfo, ApprovalSubjectRegistry, DecisionContext } from '../approvals/approval-subject';
import { PrismaService } from '../prisma/prisma.service';
import { StockIssuePort as RequestStockIssuePort, StockIssueInput, StockIssueResult } from '../requests/request-ports';
import { AdjustmentForApproval, StockApprovalPort } from './stock-approval.port';
import { StockAdjustmentApprovalHandler } from './stock-adjustment-approval.handler';
import { StockAdjustmentsService } from './stock-adjustments.service';
import { StockIssueService } from './stock-issue.service';

/** Builds the approval chain of the shared engine for an adjustment over the limits (SRS 3.7, FR-REQ-031). */
@Injectable()
export class EngineStockApprovalPort implements StockApprovalPort {
  constructor(private readonly engine: ApprovalEngine) {}

  async submit(adjustment: AdjustmentForApproval): Promise<{ chain: boolean }> {
    await this.engine.submit('STOCK_ADJUSTMENT', adjustment.id);
    return { chain: true };
  }
}

/** Registers the STOCK_ADJUSTMENT subject with the approval engine, delegating the effects to StockAdjustmentApprovalHandler. */
@Injectable()
export class StockAdjustmentSubject implements ApprovalSubjectHandler, OnModuleInit {
  readonly subject = 'STOCK_ADJUSTMENT' as const;
  readonly approveCode = 'stock.approve';

  constructor(
    private readonly registry: ApprovalSubjectRegistry,
    private readonly prisma: PrismaService,
    private readonly handler: StockAdjustmentApprovalHandler,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  async load(id: string): Promise<ApprovalSubjectInfo | null> {
    const a = await this.prisma.client.stockAdjustment.findUnique({
      where: { id },
      select: { number: true, status: true, requestedById: true, valueAmount: true, itemModel: { select: { categoryId: true } }, requestedBy: { select: { departmentId: true } } },
    });
    if (!a) return null;
    const d = await this.handler.describe(id);
    return {
      subject: 'STOCK_ADJUSTMENT',
      id,
      number: a.number,
      status: a.status,
      pending: a.status === 'PENDING_APPROVAL',
      requesterId: a.requestedById,
      departmentId: a.requestedBy.departmentId ?? null,
      categoryId: a.itemModel.categoryId ?? null,
      requestTypeId: null,
      amount: Number(a.valueAmount),
      summary: d.summary,
      link: `/stock/adjustments`,
    };
  }

  async lock(id: string): Promise<void> {
    await this.prisma.client.$queryRaw`SELECT id FROM stock_adjustments WHERE id = ${id}::uuid FOR UPDATE`;
  }

  async onSubmitted(): Promise<void> {
    // The adjustment is created PENDING_APPROVAL; the chain only adds the approvers.
  }

  async onApproved(info: ApprovalSubjectInfo, ctx: DecisionContext): Promise<void> {
    await this.handler.onApproved(info.id, { approvalId: ctx.approval.approvalId, deciderId: ctx.decidedById, comment: ctx.comment });
  }

  async onRejected(info: ApprovalSubjectInfo, ctx: DecisionContext): Promise<void> {
    await this.handler.onRejected(info.id, { deciderId: ctx.decidedById, comment: ctx.comment ?? 'Rejected' });
  }
}

/** Binds consumable request lines to the stock ledger (SRS FR-STK-007) and reverses issues of a cancelled request. */
@Injectable()
export class StockIssueAdapter implements RequestStockIssuePort {
  constructor(
    private readonly issues: StockIssueService,
    private readonly adjustments: StockAdjustmentsService,
    private readonly prisma: PrismaService,
  ) {}

  async issue(input: StockIssueInput): Promise<StockIssueResult> {
    const r = await this.issues.issueForRequestLine({
      requestId: input.requestId,
      requestLineId: input.requestLineId,
      itemModelId: input.itemModelId,
      quantity: input.quantity,
      recipientUserId: input.recipientUserId,
      stockLocationId: input.stockLocationId,
      performedById: input.performedById,
    });
    return { movementId: r.movementId, balanceAfter: Number(r.balanceAfter) };
  }

  async reverseIssues(input: { requestId: string; performedById: string; reason: string }): Promise<{ movementIds: string[] }> {
    const moves = await this.prisma.client.stockMovement.findMany({ where: { requestId: input.requestId, type: 'ISSUE' }, select: { id: true }, orderBy: { occurredAt: 'asc' } });
    const ids: string[] = [];
    for (const m of moves) {
      const reversed = await this.prisma.client.stockAdjustment.findFirst({ where: { reversesMovementId: m.id }, select: { id: true } });
      if (reversed) continue;
      const note = input.reason.length >= 10 ? input.reason : `Request cancelled: ${input.reason}`;
      const r = await this.adjustments.reverse(m.id, { reasonCode: 'ISSUE_ERROR', note }, { userId: input.performedById });
      ids.push(r.id);
    }
    return { movementIds: ids };
  }
}
