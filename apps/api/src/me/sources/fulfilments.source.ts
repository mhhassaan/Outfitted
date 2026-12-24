import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { waitingItem } from '../waiting-rules';
import { SOURCE_LIMIT, WaitingContext, WaitingItem, WaitingSource } from '../waiting.types';

export const REQUESTS_FULFIL = 'requests.fulfil';

/** Approved requests with something left to hand over, for holders of requests.fulfil. Loans and faults have their own screens. */
@Injectable()
export class FulfilmentsWaitingSource implements WaitingSource {
  readonly key = 'fulfilments' as const;

  constructor(private readonly prisma: PrismaService) {}

  async collect(ctx: WaitingContext): Promise<WaitingItem[]> {
    if (!ctx.principal.permissions.has(REQUESTS_FULFIL)) return [];
    const rows = await this.prisma.client.request.findMany({
      where: { status: { in: ['APPROVED', 'IN_FULFILMENT'] }, kind: { notIn: ['LOAN', 'FAULT'] } },
      include: { requester: { select: { name: true } }, requestLinesByRequest: { select: { fulfilledQuantity: true } } },
      orderBy: [{ decidedAt: 'asc' }, { createdAt: 'asc' }],
      take: SOURCE_LIMIT,
    });
    return rows.map((r) =>
      waitingItem(ctx, {
        kind: 'fulfilments',
        id: r.id,
        label: `Fulfil request ${r.number}`,
        detail: [r.requester.name, r.urgent ? 'Urgent' : null, r.requestLinesByRequest.some((l) => Number(l.fulfilledQuantity) > 0) ? 'Partly fulfilled' : null].filter(Boolean).join(' - '),
        href: `/requests/${r.id}`,
        since: r.decidedAt ?? r.submittedAt ?? r.createdAt,
        forceOverdue: r.urgent,
      }),
    );
  }
}
