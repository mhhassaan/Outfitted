import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { waitingItem } from '../waiting-rules';
import { SOURCE_LIMIT, WaitingContext, WaitingItem, WaitingSource } from '../waiting.types';

/** Items and pool loans handed to the caller that they have not yet acknowledged (BR-044, BR-048). Own records only. */
@Injectable()
export class AcknowledgementsWaitingSource implements WaitingSource {
  readonly key = 'acknowledgements' as const;

  constructor(private readonly prisma: PrismaService) {}

  async collect(ctx: WaitingContext): Promise<WaitingItem[]> {
    const rows = await this.prisma.client.assignment.findMany({
      where: { userId: ctx.principal.userId, returnedAt: null, voidedAt: null, acknowledgedAt: null },
      include: { asset: { select: { id: true, tag: true, itemModel: { select: { name: true } } } } },
      orderBy: [{ assignedAt: 'asc' }, { id: 'asc' }],
      take: SOURCE_LIMIT,
    });
    const loans = await this.prisma.client.loan.findMany({
      where: { borrowerId: ctx.principal.userId, status: { in: ['ACTIVE', 'EXTENDED', 'OVERDUE'] }, acknowledgedAt: null },
      include: { asset: { select: { id: true, tag: true, itemModel: { select: { name: true } } } } },
      orderBy: [{ loanedAt: 'asc' }, { id: 'asc' }],
      take: SOURCE_LIMIT,
    });
    return [
      ...rows.map((a) =>
        waitingItem(ctx, {
          kind: 'acknowledgements',
          id: a.id,
          label: `Acknowledge ${a.asset.tag}`,
          detail: a.asset.itemModel?.name ?? null,
          href: '/my-items',
          since: a.assignedAt,
        }),
      ),
      ...loans.map((l) =>
        waitingItem(ctx, {
          kind: 'acknowledgements',
          id: l.id,
          label: `Acknowledge loan ${l.asset.tag}`,
          detail: l.asset.itemModel?.name ?? null,
          href: '/my-items',
          since: l.loanedAt,
        }),
      ),
    ].slice(0, SOURCE_LIMIT);
  }
}
