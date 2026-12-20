import { Injectable, OnModuleInit } from '@nestjs/common';
import type { ApproverType } from '@prisma/client';
import { type ApprovalSubjectHandler, type ApprovalSubjectInfo, ApprovalSubjectRegistry, type DecisionContext } from '../approvals/approval-subject';
import { depreciationOf } from '../assets/asset-view';
import { AssetLifecycle } from '../assets/asset-lifecycle.service';
import { ClockService } from '../common/clock.service';
import { PrismaService } from '../prisma/prisma.service';
import { DisposalPerm, disposalSubject } from './disposals-query.service';
import { DisposalsService } from './disposals.service';

@Injectable()
export class DisposalApprovalHandler implements ApprovalSubjectHandler, OnModuleInit {
  readonly subject: 'DISPOSAL' | 'WRITE_OFF' = 'DISPOSAL';

  constructor(
    private readonly registry: ApprovalSubjectRegistry,
    private readonly prisma: PrismaService,
    private readonly life: AssetLifecycle,
    private readonly clock: ClockService,
    private readonly disposals: DisposalsService,
  ) {}

  onModuleInit() {
    this.registry.register(this);
  }

  approveCodeFor(type: ApproverType) {
    return this.subject === 'WRITE_OFF' && type === 'LINE_MANAGER' ? undefined : DisposalPerm.APPROVE;
  }

  async load(id: string): Promise<ApprovalSubjectInfo | null> {
    const row = await this.prisma.client.disposal.findUnique({
      where: { id },
      include: { proposedBy: { select: { departmentId: true } } },
    });
    if (!row || disposalSubject(row.method) !== this.subject) return null;
    const asset = await this.life.load(row.assetId);
    const holder = row.lossHolderId ? await this.prisma.client.user.findUnique({ where: { id: row.lossHolderId }, select: { departmentId: true } }) : null;
    return {
      subject: this.subject,
      id,
      requesterId: row.proposedById,
      managerSubjectId: row.lossHolderId,
      number: asset.tag,
      status: row.status,
      pending: row.status === 'PROPOSED',
      departmentId: holder?.departmentId ?? row.proposedBy.departmentId,
      categoryId: asset.itemModel.categoryId,
      requestTypeId: null,
      amount: depreciationOf(asset, this.clock.now()).bookValue.toNumber(),
      summary: `${row.method === 'WRITE_OFF' ? 'Write-off' : 'Disposal'} of ${asset.tag} (${asset.itemModel.name})`,
      link: `/disposals/${id}`,
    };
  }

  async lock(id: string) {
    await this.disposals.lock(id);
  }

  async onSubmitted() {}

  async onApproved(info: ApprovalSubjectInfo, ctx: DecisionContext) {
    await this.disposals.approved(info.id, ctx);
  }

  async onRejected(info: ApprovalSubjectInfo, ctx: DecisionContext) {
    await this.disposals.rejected(info.id, ctx);
  }
}

@Injectable()
export class WriteOffApprovalHandler extends DisposalApprovalHandler {
  override readonly subject = 'WRITE_OFF' as const;
}
