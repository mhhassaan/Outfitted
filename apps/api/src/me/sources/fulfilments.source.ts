import { Injectable } from '@nestjs/common';
import { canManageCategory } from '../../assets/asset-scope';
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
    const all = await this.prisma.client.request.findMany({
      where: { status: { in: ['APPROVED', 'IN_FULFILMENT'] }, kind: { notIn: ['LOAN', 'FAULT'] } },
      include: {
        requester: { select: { name: true } },
        requestLinesByRequest: {
          select: { fulfilledQuantity: true, cancelledAt: true, itemModel: { select: { categoryId: true } }, asset: { select: { itemModel: { select: { categoryId: true } } } } },
        },
      },
      orderBy: [{ decidedAt: 'asc' }, { createdAt: 'asc' }],
    });
    // EMP-07: list only what the caller can hand over, that is, a request with a line in a category the caller's role manages.
    const managing = await this.managingRoles();
    const canDo = (lines: (typeof all)[number]['requestLinesByRequest']) =>
      lines.some((l) => {
        if (l.cancelledAt) return false;
        const categoryId = l.itemModel?.categoryId ?? l.asset?.itemModel.categoryId;
        return !categoryId || canManageCategory(ctx.principal, managing(categoryId));
      });
    const rows = all.filter((r) => r.requestLinesByRequest.length === 0 || canDo(r.requestLinesByRequest)).slice(0, SOURCE_LIMIT);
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

  /** Role code that manages a category, following the parent chain (FR-AST-004). */
  private async managingRoles(): Promise<(categoryId: string) => string | null> {
    const cats = await this.prisma.client.category.findMany({ select: { id: true, parentId: true, managedByRole: { select: { code: true } } } });
    const byId = new Map(cats.map((c) => [c.id, c]));
    return (categoryId) => {
      let c = byId.get(categoryId);
      for (let i = 0; c && i < 10; i++) {
        if (c.managedByRole) return c.managedByRole.code;
        c = c.parentId ? byId.get(c.parentId) : undefined;
      }
      return null;
    };
  }
}
