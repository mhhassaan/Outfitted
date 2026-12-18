import { Injectable } from '@nestjs/common';
import { ApiError } from '../common/api-error';
import { PrismaService } from '../prisma/prisma.service';
import { StockAdjustmentsService } from './stock-adjustments.service';

/** Context the approval engine passes when it decides the subject. */
export interface StockApprovalDecision {
  /** The Approval row that completed the chain, stored as `approvalId` on the ADJUST movement. */
  approvalId?: string | null;
  deciderId: string;
  comment?: string | null;
}

/**
 * Subject handler for approval subject STOCK_ADJUSTMENT. Register it with the engine's handler registry:
 * `registry.register(handler.subject, handler)`. Every method joins the transaction of the engine's decision, so the
 * chain state and the stock change commit together (FR-STK-019).
 */
@Injectable()
export class StockAdjustmentApprovalHandler {
  readonly subject = 'STOCK_ADJUSTMENT' as const;

  constructor(
    private readonly adjustments: StockAdjustmentsService,
    private readonly prisma: PrismaService,
  ) {}

  /** Who asked, and what is at stake, for the approval screens. */
  async describe(adjustmentId: string): Promise<{ requesterId: string; amount: string; summary: string; status: string }> {
    const a = await this.prisma.client.stockAdjustment.findUnique({
      where: { id: adjustmentId },
      select: { number: true, requestedById: true, valueAmount: true, delta: true, reasonCode: true, status: true, itemModel: { select: { name: true } }, stockLocation: { select: { name: true } } },
    });
    if (!a) throw ApiError.notFound('Stock adjustment');
    return {
      requesterId: a.requestedById,
      amount: a.valueAmount.toString(),
      status: a.status,
      summary: `Adjustment ${a.number}: ${a.delta.toString()} ${a.itemModel.name} at ${a.stockLocation.name} (${a.reasonCode})`,
    };
  }

  /** Final approval or executive override: writes the ADJUST movement and sets APPLIED. 409 INSUFFICIENT_STOCK leaves it pending. */
  async onApproved(adjustmentId: string, decision: StockApprovalDecision): Promise<void> {
    await this.adjustments.applyPending(adjustmentId, decision);
  }

  /** Reject at any step: REJECTED with the reason, no stock change. */
  async onRejected(adjustmentId: string, decision: { deciderId: string; comment: string }): Promise<void> {
    await this.adjustments.reject(adjustmentId, decision);
  }
}
