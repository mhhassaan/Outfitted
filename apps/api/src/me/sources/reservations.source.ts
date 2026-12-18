import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { waitingItem } from '../waiting-rules';
import { SOURCE_LIMIT, WaitingContext, WaitingItem, WaitingSource } from '../waiting.types';

/** Pool-loan places offered to the caller (reservation OFFERED, BR-033) and loans reserved for them to collect. Own records only. */
@Injectable()
export class ReservationOffersWaitingSource implements WaitingSource {
  readonly key = 'reservationOffers' as const;

  constructor(private readonly prisma: PrismaService) {}

  async collect(ctx: WaitingContext): Promise<WaitingItem[]> {
    const me = ctx.principal.userId;
    const db = this.prisma.client;
    const [offers, reserved] = await Promise.all([
      db.loanReservation.findMany({
        where: { userId: me, status: 'OFFERED' },
        include: { itemModel: { select: { name: true } } },
        orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
        take: SOURCE_LIMIT,
      }),
      db.loan.findMany({
        where: { borrowerId: me, status: 'RESERVED' },
        include: { asset: { select: { tag: true, itemModel: { select: { name: true } } } } },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take: SOURCE_LIMIT,
      }),
    ]);
    const items: WaitingItem[] = [
      ...offers.map((r) =>
        waitingItem(ctx, {
          kind: 'reservationOffers',
          id: r.id,
          label: `Collect ${r.itemModel.name}`,
          detail: r.expiresAt ? `Offer held until ${r.expiresAt.toISOString().slice(0, 10)}` : 'A unit is held for you',
          href: '/loans/reservations',
          since: r.updatedAt,
          forceOverdue: !!r.expiresAt && r.expiresAt.getTime() - ctx.now.getTime() < 24 * 3_600_000,
        }),
      ),
      ...reserved.map((l) =>
        waitingItem(ctx, {
          kind: 'reservationOffers',
          id: l.id,
          label: `Collect ${l.asset.itemModel?.name ?? l.asset.tag}`,
          detail: `Reserved loan of ${l.asset.tag}`,
          href: '/loans',
          since: l.createdAt,
        }),
      ),
    ];
    return items.slice(0, SOURCE_LIMIT);
  }
}
