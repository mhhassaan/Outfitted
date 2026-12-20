import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { vendorReturnHref } from '../../receipts/receipt-support';
import { waitingItem } from '../waiting-rules';
import { SOURCE_LIMIT, WaitingContext, WaitingItem, WaitingSource } from '../waiting.types';

/** Vendor returns the caller raised that are still open or sent and wait for the debit note or the credit (BR-097). Own records only. */
@Injectable()
export class VendorReturnsWaitingSource implements WaitingSource {
  readonly key = 'vendorReturns' as const;

  constructor(private readonly prisma: PrismaService) {}

  async collect(ctx: WaitingContext): Promise<WaitingItem[]> {
    const rows = await this.prisma.client.vendorReturn.findMany({
      where: { createdById: ctx.principal.userId, status: { in: ['OPEN', 'SENT'] } },
      include: { vendor: { select: { name: true } } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: SOURCE_LIMIT,
    });
    return rows.map((v) =>
      waitingItem(ctx, {
        kind: 'vendorReturns',
        id: v.id,
        label: `Vendor return ${v.number} to ${v.vendor.name}`,
        detail: v.status === 'OPEN' ? 'Not sent yet' : 'Sent, waiting for the credit or replacement',
        href: vendorReturnHref(v.id),
        since: v.sentAt ?? v.createdAt,
      }),
    );
  }
}
