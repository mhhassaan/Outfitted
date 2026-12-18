import { Injectable } from '@nestjs/common';
import { WorkCalendar } from '../approvals/working-days';
import { ApiError } from '../common/api-error';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { HELD_LOAN_STATUSES } from './loan-math';

/** Checks shared by the loan and the reservation services (BR-035, BR-036, BR-043, BR-216). */
@Injectable()
export class LoanRulesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
  ) {}

  private get db() {
    return this.prisma.client;
  }

  async calendar(): Promise<WorkCalendar> {
    const [weekend, holidays] = await Promise.all([this.settings.get<string[]>('calendar.weekend'), this.settings.get<string[]>('calendar.holidays')]);
    return { weekend, holidays };
  }

  /** BR-036: a borrower with an overdue loan (or one waiting for a loss review) starts nothing new. */
  async assertNoOverdue(userId: string, today: string): Promise<void> {
    const overdue = await this.db.loan.findFirst({
      where: {
        borrowerId: userId,
        OR: [
          { status: 'OVERDUE' },
          { status: { in: ['ACTIVE', 'EXTENDED'] }, dueAt: { lt: new Date(`${today}T00:00:00Z`) } },
          { status: 'LOST', lostConfirmedAt: null, asset: { lossReviewPending: true } },
        ],
      },
      select: { id: true, asset: { select: { tag: true } } },
    });
    if (overdue) throw ApiError.businessRule('BR-036', 'The borrower has an overdue loan and cannot start a new loan or reservation', { loanId: overdue.id, tag: overdue.asset.tag });
  }

  /** BR-035: at most `loan.maxActivePerUser` loans in hand. */
  async assertUnderLimit(userId: string): Promise<void> {
    const max = await this.settings.get<number>('loan.maxActivePerUser');
    const held = await this.db.loan.count({ where: { borrowerId: userId, status: { in: [...HELD_LOAN_STATUSES] } } });
    if (held >= max) throw ApiError.businessRule('BR-035', `A person can hold at most ${max} active loan${max === 1 ? '' : 's'}`, { held, max });
  }

  /** The wipe gate of BR-043 and BR-216: the last return of a wipe category needs its record before the device goes out again. */
  async assertWiped(assetId: string, requiresDataWipe: boolean): Promise<void> {
    if (!requiresDataWipe) return;
    const last = await this.db.loan.findFirst({ where: { assetId, status: 'RETURNED' }, orderBy: { returnedAt: 'desc' }, select: { id: true, dataWipeMethod: true } });
    if (last && !last.dataWipeMethod) throw ApiError.businessRule('BR-216', 'The returned device needs a data wipe record before it can be loaned again', { loanId: last.id, needsWipe: true });
  }

  async isWiped(assetId: string, requiresDataWipe: boolean): Promise<boolean> {
    try {
      await this.assertWiped(assetId, requiresDataWipe);
      return true;
    } catch {
      return false;
    }
  }

  /** True when the person could start a loan now: active, under the limit, nothing overdue. Used by the queue to skip, not to refuse. */
  async canBorrow(userId: string, today: string): Promise<boolean> {
    const user = await this.db.user.findUnique({ where: { id: userId }, select: { status: true } });
    if (!user || user.status === 'INACTIVE') return false;
    try {
      await this.assertNoOverdue(userId, today);
      await this.assertUnderLimit(userId);
      return true;
    } catch {
      return false;
    }
  }
}
