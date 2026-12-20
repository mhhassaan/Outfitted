import { Injectable, OnModuleInit } from '@nestjs/common';
import { ApprovalNotifier } from '../approvals/approval-notifier';
import { ApprovalSubjectHandler, ApprovalSubjectInfo, ApprovalSubjectRegistry, DecisionContext } from '../approvals/approval-subject';
import { AuditAction } from '../audit/audit-actions';
import { AuditService } from '../audit/audit.service';
import { ClockService } from '../common/clock.service';
import { PrismaService } from '../prisma/prisma.service';
import { PURCHASE_APPROVE, PurchaseAccess } from './purchase-access.service';

@Injectable()
export class PurchaseApprovalHandler implements ApprovalSubjectHandler, OnModuleInit {
  readonly subject = 'PURCHASE' as const;
  readonly approveCode = PURCHASE_APPROVE;

  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: ClockService,
    private readonly registry: ApprovalSubjectRegistry,
    private readonly notifier: ApprovalNotifier,
    private readonly access: PurchaseAccess,
    private readonly audit: AuditService,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  lock(id: string): Promise<void> {
    return this.access.lockRequest(id);
  }

  async load(id: string): Promise<ApprovalSubjectInfo | null> {
    const row = await this.prisma.client.purchaseRequest.findUnique({
      where: { id },
      select: {
        number: true,
        status: true,
        requesterId: true,
        departmentId: true,
        totalEstimate: true,
        justification: true,
        purchaseRequestLinesByPurchaseRequest: {
          select: { itemModel: { select: { categoryId: true } }, softwareLicense: { select: { categoryId: true } } },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        },
      },
    });
    if (!row) return null;
    const categoryIds = [
      ...new Set(
        row.purchaseRequestLinesByPurchaseRequest.flatMap((line) => {
          const categoryId = line.itemModel?.categoryId ?? line.softwareLicense?.categoryId;
          return categoryId ? [categoryId] : [];
        }),
      ),
    ];
    return {
      subject: this.subject,
      id,
      number: row.number,
      status: row.status,
      pending: row.status === 'PENDING_APPROVAL',
      requesterId: row.requesterId,
      departmentId: row.departmentId,
      requestTypeId: null,
      categoryId: categoryIds[0] ?? null,
      categoryIds,
      amount: row.totalEstimate.toNumber(),
      summary: row.justification.slice(0, 80),
      link: `/purchases/requests/${id}`,
    };
  }

  async onSubmitted(info: ApprovalSubjectInfo): Promise<void> {
    await this.prisma.client.purchaseRequest.update({
      where: { id: info.id },
      data: { status: 'PENDING_APPROVAL', submittedAt: this.clock.now(), decidedAt: null, rejectionReason: null, version: { increment: 1 } },
    });
  }

  onApproved(info: ApprovalSubjectInfo, ctx: DecisionContext): Promise<void> {
    return this.decide(info, ctx, 'APPROVED');
  }

  onRejected(info: ApprovalSubjectInfo, ctx: DecisionContext): Promise<void> {
    return this.decide(info, ctx, 'REJECTED');
  }

  private async decide(info: ApprovalSubjectInfo, ctx: DecisionContext, status: 'APPROVED' | 'REJECTED') {
    await this.prisma.client.purchaseRequest.update({
      where: { id: info.id },
      data: { status, decidedAt: ctx.now, rejectionReason: status === 'REJECTED' ? ctx.comment : null, version: { increment: 1 } },
    });
    const decision = status === 'APPROVED' ? 'approved' : 'rejected';
    await this.notifier.notify({
      userId: info.requesterId,
      type: 'PURCHASE_DECIDED',
      title: `Purchase request ${info.number} ${decision}`,
      message: `Purchase request ${info.number} was ${decision}.${ctx.comment ? ' ' + ctx.comment : ''}`,
      key: `${info.id}:${ctx.approval.approvalId}`,
      link: info.link,
      entityType: 'purchase_request',
      entityId: info.id,
    });
    await this.audit.record({
      action: status === 'APPROVED' ? AuditAction.PURCHASE_APPROVE : AuditAction.PURCHASE_REJECT,
      entityType: 'purchase_request',
      entityId: info.id,
      before: { status: info.status },
      after: { status, approvalId: ctx.approval.approvalId, decidedById: ctx.decidedById, onBehalfOfId: ctx.onBehalfOfId },
      reason: ctx.comment,
    });
  }
}
