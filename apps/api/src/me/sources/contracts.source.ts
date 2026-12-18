import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { SettingsService } from '../../settings/settings.service';
import { daysUntil } from '../waiting-rules';
import { SOURCE_LIMIT, WaitingContext, WaitingItem, WaitingSource } from '../waiting.types';

export const EMPLOYEES_MANAGE = 'employees.manage';
export const CONTRACT_WINDOW_DAYS = 30;
/** A contract this close to its end date is highlighted. */
export const CONTRACT_URGENT_DAYS = 7;

/** Non-employee contracts that end within 30 days, for HR (employees.manage). The deadline is the date, not a wait, so there is no age. */
@Injectable()
export class ContractsWaitingSource implements WaitingSource {
  readonly key = 'contractsEnding' as const;

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
  ) {}

  async collect(ctx: WaitingContext): Promise<WaitingItem[]> {
    if (!ctx.principal.permissions.has(EMPLOYEES_MANAGE)) return [];
    const tz = await this.settings.get<string>('company.timeZone');
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(ctx.now);
    const until = new Date(Date.parse(`${today}T00:00:00Z`) + CONTRACT_WINDOW_DAYS * 86_400_000);
    const rows = await this.prisma.client.user.findMany({
      where: { employmentType: { not: 'EMPLOYEE' }, status: { not: 'INACTIVE' }, contractEndsAt: { not: null, lte: until } },
      select: { id: true, name: true, employmentType: true, contractEndsAt: true },
      orderBy: [{ contractEndsAt: 'asc' }, { name: 'asc' }],
      take: SOURCE_LIMIT,
    });
    return rows.map((u) => {
      const ends = (u.contractEndsAt as Date).toISOString().slice(0, 10);
      const left = daysUntil(today, ends);
      return {
        id: u.id,
        kind: 'contractsEnding' as const,
        label: `${u.name}: ${u.employmentType.toLowerCase()} contract ends ${ends}`,
        detail: left < 0 ? `Ended ${-left} days ago` : left === 0 ? 'Ends today' : `Ends in ${left} days`,
        href: `/employees/${u.id}`,
        since: null,
        ageDays: null,
        overdue: left <= CONTRACT_URGENT_DAYS,
        escalated: false,
      };
    });
  }
}
