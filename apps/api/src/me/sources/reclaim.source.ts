import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { SettingsService } from '../../settings/settings.service';
import { waitingItem } from '../waiting-rules';
import { SOURCE_LIMIT, WaitingContext, WaitingItem, WaitingSource } from '../waiting.types';

/** Seats the caller got a reclaim notice for and has not answered yet (FR-LIC reclaim). Own seats only. */
@Injectable()
export class ReclaimNoticesWaitingSource implements WaitingSource {
  readonly key = 'reclaimNotices' as const;

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
  ) {}

  async collect(ctx: WaitingContext): Promise<WaitingItem[]> {
    const noticeDays = await this.settings.get<number>('license.reclaimNoticeDays');
    const rows = await this.prisma.client.licenseSeat.findMany({
      where: { userId: ctx.principal.userId, revokedAt: null, reclaimNoticeAt: { not: null }, reclaimRepliedAt: null },
      include: { license: { select: { name: true } } },
      orderBy: [{ reclaimNoticeAt: 'asc' }, { id: 'asc' }],
      take: SOURCE_LIMIT,
    });
    return rows.map((s) => {
      const since = s.reclaimNoticeAt as Date;
      const deadline = new Date(since.getTime() + noticeDays * 86_400_000);
      return waitingItem(ctx, {
        kind: 'reclaimNotices',
        id: s.id,
        label: `Answer the reclaim notice for ${s.license.name}`,
        detail: `Reply by ${deadline.toISOString().slice(0, 10)} or the seat is taken back`,
        href: '/my-items',
        since,
        forceOverdue: deadline.getTime() <= ctx.now.getTime(),
      });
    });
  }
}
