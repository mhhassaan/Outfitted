import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { waitingItem } from '../waiting-rules';
import { SOURCE_LIMIT, WaitingContext, WaitingItem, WaitingSource } from '../waiting.types';

/**
 * Repeat-loss reviews for HR (LOSS_REVIEW_HR, SRS 5.3). The item is the caller's own notice. It waits until HR marks
 * the notice as read (the "Mark reviewed" action on the list, or the inbox) or dismisses it. The item id is the
 * notice id, so POST /notifications/:id/read completes it. It opens the employee page, which HR can read.
 */
@Injectable()
export class LossReviewsWaitingSource implements WaitingSource {
  readonly key = 'lossReviews' as const;

  constructor(private readonly prisma: PrismaService) {}

  async collect(ctx: WaitingContext): Promise<WaitingItem[]> {
    const rows = await this.prisma.client.notification.findMany({
      where: { userId: ctx.principal.userId, type: 'LOSS_REVIEW_HR', readAt: null, dismissedAt: null },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: SOURCE_LIMIT,
    });
    return rows.map((n) =>
      waitingItem(ctx, {
        kind: 'lossReviews',
        id: n.id,
        label: n.title,
        detail: n.message,
        href: n.link,
        since: n.createdAt,
      }),
    );
  }
}
