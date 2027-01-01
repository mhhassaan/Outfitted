import { Injectable, OnModuleInit } from '@nestjs/common';
import { ApprovalNotifier } from '../approvals/approval-notifier';
import { ApprovalSubjectHandler, ApprovalSubjectInfo, ApprovalSubjectRegistry, DecisionContext } from '../approvals/approval-subject';
import { ClockService } from '../common/clock.service';
import { PrismaService } from '../prisma/prisma.service';
import { RequestReadyNotifier } from './request-ready-notifier';
import { summaryOf } from './request-view';

/**
 * The REQUEST subject of the approval engine: what a decision does to a Request (SRS 3.7 FR-REQ-015, FR-REQ-044).
 * An urgent request fulfilled before approval stays IN_FULFILMENT, and its approval is still decided afterwards
 * (FR-REQ-023); a rejection then ends it as REJECTED with `fulfilledBeforeApproval` true, which the urgent report lists.
 */
@Injectable()
export class RequestApprovalHandler implements ApprovalSubjectHandler, OnModuleInit {
  readonly subject = 'REQUEST' as const;

  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: ClockService,
    private readonly registry: ApprovalSubjectRegistry,
    private readonly notifier: ApprovalNotifier,
    private readonly ready: RequestReadyNotifier,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  private get db() {
    return this.prisma.client;
  }

  async lock(id: string): Promise<void> {
    await this.db.$queryRaw`SELECT id FROM requests WHERE id = ${id}::uuid FOR UPDATE`;
  }

  async load(id: string): Promise<ApprovalSubjectInfo | null> {
    const r = await this.db.request.findUnique({
      where: { id },
      include: {
        requester: { select: { departmentId: true } },
        requestLinesByRequest: {
          orderBy: { createdAt: 'asc' },
          include: {
            itemModel: { select: { name: true, categoryId: true } },
            softwareLicense: { select: { name: true, categoryId: true } },
            asset: { select: { tag: true, itemModel: { select: { categoryId: true } } } },
          },
        },
      },
    });
    if (!r) return null;
    const first = r.requestLinesByRequest[0];
    return {
      subject: 'REQUEST',
      id: r.id,
      number: r.number,
      status: r.status,
      pending: r.status === 'PENDING_APPROVAL' || (r.status === 'IN_FULFILMENT' && r.fulfilledBeforeApproval && r.decidedAt === null),
      requesterId: r.requesterId,
      departmentId: r.requester.departmentId,
      categoryId: first?.itemModel?.categoryId ?? first?.softwareLicense?.categoryId ?? first?.asset?.itemModel.categoryId ?? null,
      requestTypeId: r.requestTypeId,
      amount: Number(r.estimatedValue),
      summary: summaryOf(r.requestLinesByRequest) || r.reason.slice(0, 80),
      link: `/requests/${r.id}`,
    };
  }

  async onSubmitted(info: ApprovalSubjectInfo, currentStep: number): Promise<void> {
    await this.db.request.update({ where: { id: info.id }, data: { status: 'PENDING_APPROVAL', currentStep, version: { increment: 1 } } });
  }

  async onStepActivated(info: ApprovalSubjectInfo, stepOrder: number): Promise<void> {
    await this.db.request.update({ where: { id: info.id }, data: { currentStep: stepOrder, version: { increment: 1 } } });
  }

  async onApproved(info: ApprovalSubjectInfo, ctx: DecisionContext): Promise<void> {
    const now = this.clock.now();
    const r = await this.db.request.findUniqueOrThrow({
      where: { id: info.id },
      select: { status: true, requestLinesByRequest: { select: { quantity: true, fulfilledQuantity: true, cancelledAt: true } } },
    });
    const allDone = r.status === 'IN_FULFILMENT' && r.requestLinesByRequest.every((l) => l.cancelledAt !== null || Number(l.fulfilledQuantity) >= Number(l.quantity));
    await this.db.request.update({
      where: { id: info.id },
      data: {
        // APPROVED waits for IT; a request already in fulfilment (urgent) keeps going, and completes when every line is done.
        status: r.status === 'PENDING_APPROVAL' ? 'APPROVED' : allDone ? 'COMPLETED' : r.status,
        ...(allDone ? { completedAt: now } : {}),
        decidedAt: now,
        currentStep: 0,
        version: { increment: 1 },
        ...(ctx.override ? { overriddenById: ctx.decidedById, overrideReason: ctx.comment, overriddenAt: now } : {}),
      },
    });
    await this.notifier.notify({
      userId: info.requesterId,
      type: 'REQUEST_DECIDED',
      title: `Request ${info.number} approved`,
      message: `Your request ${info.number} was approved.${ctx.override ? ' It was approved ahead by an executive override.' : ''}`,
      key: `${info.id}:APPROVED`,
      link: info.link,
      entityType: 'request',
      entityId: info.id,
    });
    // The people who fulfil the lines hear of it now. A request that is already in fulfilment (urgent) told them at submit.
    if (r.status === 'PENDING_APPROVAL') await this.ready.notifyReady(info.id);
  }

  async onRejected(info: ApprovalSubjectInfo, ctx: DecisionContext): Promise<void> {
    const now = this.clock.now();
    const r = await this.db.request.findUniqueOrThrow({ where: { id: info.id }, select: { fulfilledBeforeApproval: true } });
    await this.db.request.update({
      where: { id: info.id },
      data: { status: 'REJECTED', rejectionReason: ctx.comment, decidedAt: now, currentStep: 0, version: { increment: 1 } },
    });
    await this.notifier.notify({
      userId: info.requesterId,
      type: 'REQUEST_DECIDED',
      title: `Request ${info.number} rejected`,
      message: `Your request ${info.number} was rejected. ${ctx.comment ?? ''}`,
      key: `${info.id}:REJECTED`,
      link: info.link,
      entityType: 'request',
      entityId: info.id,
    });
    if (r.fulfilledBeforeApproval) {
      // FR-REQ-024: the items were handed out before the approval. Tell IT and the store, the Urgent requests report lists it.
      const holders = await this.notifier.holdersOf(['IT_ASSET_MANAGER', 'ADMIN_STORE']);
      await this.notifier.notify(
        holders.map((userId) => ({
          userId,
          type: 'URGENT_REQUEST' as const,
          title: `Urgent request ${info.number} rejected after fulfilment`,
          message: `Urgent request ${info.number} was fulfilled before approval and then rejected. Review what was handed out. Reason: ${ctx.comment ?? ''}`,
          key: `${info.id}:REJECTED_AFTER_FULFIL`,
          link: info.link,
          entityType: 'request',
          entityId: info.id,
        })),
      );
    }
  }
}
