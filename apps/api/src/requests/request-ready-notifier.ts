import { Injectable } from '@nestjs/common';
import { ApprovalNotifier } from '../approvals/approval-notifier';
import { PrismaService } from '../prisma/prisma.service';

/** The role that fulfils a line when its category has no managing role up the chain, and for license lines. */
const DEFAULT_FULFILER_ROLE = 'IT_ASSET_MANAGER';

/**
 * Tells the people who fulfil a request that it is ready (APPROVED, or a pre-approved kit). One notification for each
 * holder of a fulfilling role. The roles come from the categories of the lines: IT for IT items and licenses, the
 * store for desks, chairs and so on. The dedupe key makes a second call change nothing. Runs in the caller's transaction.
 */
@Injectable()
export class RequestReadyNotifier {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifier: ApprovalNotifier,
  ) {}

  private get db() {
    return this.prisma.client;
  }

  private async roleOfCategory(categoryId: string): Promise<string | null> {
    let id: string | null = categoryId;
    for (let i = 0; id && i < 10; i++) {
      const c: { parentId: string | null; managedByRole: { code: string } | null } | null = await this.db.category.findUnique({
        where: { id },
        select: { parentId: true, managedByRole: { select: { code: true } } },
      });
      if (!c) return null;
      if (c.managedByRole) return c.managedByRole.code;
      id = c.parentId;
    }
    return null;
  }

  async notifyReady(requestId: string): Promise<number> {
    const r = await this.db.request.findUnique({
      where: { id: requestId },
      select: {
        id: true,
        number: true,
        requesterId: true,
        requester: { select: { name: true } },
        requestLinesByRequest: { where: { cancelledAt: null }, select: { itemModel: { select: { categoryId: true } }, asset: { select: { itemModel: { select: { categoryId: true } } } } } },
      },
    });
    if (!r) return 0;
    const roles = new Set<string>();
    for (const l of r.requestLinesByRequest) {
      const categoryId = l.itemModel?.categoryId ?? l.asset?.itemModel.categoryId ?? null;
      roles.add((categoryId ? await this.roleOfCategory(categoryId) : null) ?? DEFAULT_FULFILER_ROLE);
    }
    if (roles.size === 0) roles.add(DEFAULT_FULFILER_ROLE);
    const holders = (await this.notifier.holdersOf([...roles])).filter((u) => u !== r.requesterId);
    return this.notifier.notify(
      holders.map((userId) => ({
        userId,
        type: 'REQUEST_DECIDED' as const,
        title: `Request ${r.number} ready to fulfil`,
        message: `Request ${r.number} for ${r.requester.name} is approved. Hand over the items.`,
        key: `${r.id}:READY`,
        link: `/requests/${r.id}`,
        entityType: 'request',
        entityId: r.id,
      })),
    );
  }
}
