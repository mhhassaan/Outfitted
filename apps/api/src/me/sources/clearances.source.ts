import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { SettingsService } from '../../settings/settings.service';
import { waitingItem } from '../waiting-rules';
import { SOURCE_LIMIT, WaitingContext, WaitingItem, WaitingSource } from '../waiting.types';

export const CLEARANCE_SIGNOFF = 'clearance.signoff';

/**
 * Leaver clearances that still need the caller's side of the sign-off (BR-058): the first role of Setting
 * `clearance.signoffRoles` signs for IT, the second for Admin. The same person cannot sign both sides.
 */
@Injectable()
export class ClearancesWaitingSource implements WaitingSource {
  readonly key = 'clearances' as const;

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
  ) {}

  async collect(ctx: WaitingContext): Promise<WaitingItem[]> {
    if (!ctx.principal.permissions.has(CLEARANCE_SIGNOFF)) return [];
    const roles = await this.settings.get<string[]>('clearance.signoffRoles');
    const held = ctx.principal.roleCodes ?? [];
    const me = ctx.principal.userId;
    const itSide = !!roles[0] && held.includes(roles[0]);
    const adminSide = !!roles[1] && held.includes(roles[1]);
    if (!itSide && !adminSide) return [];
    const events = await this.prisma.client.employeeEvent.findMany({
      where: { type: 'LEAVER', status: { in: ['PLANNED', 'IN_PROGRESS'] } },
      include: { user: { select: { name: true } } },
      orderBy: [{ effectiveDate: 'asc' }, { id: 'asc' }],
      take: SOURCE_LIMIT * 2,
    });
    const today = ctx.now.toISOString().slice(0, 10);
    const items: WaitingItem[] = [];
    for (const e of events) {
      const sides: string[] = [];
      if (itSide && !e.itSignedAt && e.adminSignedById !== me) sides.push('IT');
      if (adminSide && !e.adminSignedAt && e.itSignedById !== me) sides.push('Admin');
      if (!sides.length) continue;
      const last = e.effectiveDate.toISOString().slice(0, 10);
      items.push(
        waitingItem(ctx, {
          kind: 'clearances',
          id: e.id,
          label: `Sign off clearance of ${e.user.name}`,
          detail: `${sides.join(' and ')} sign-off, last working day ${last}`,
          href: `/clearances/${e.id}`,
          since: e.createdAt,
          forceOverdue: last < today,
        }),
      );
    }
    return items.slice(0, SOURCE_LIMIT);
  }
}
