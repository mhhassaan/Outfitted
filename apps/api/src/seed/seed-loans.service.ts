import { Injectable } from '@nestjs/common';
import { isWorkingDay, localYmd } from '../approvals/working-days';
import { ClockService } from '../common/clock.service';
import type { Principal, Scope } from '../common/permissions';
import { LoanJobsService } from '../loans/loan-jobs.service';
import { LoanReservationsService } from '../loans/loan-reservations.service';
import { addWorkingDays, companyDay } from '../loans/loan-math';
import { LoansService } from '../loans/loans.service';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { SeedRecorder } from './seed-recorder.service';
import { SeedMode } from './seed.options';

const DAY = 86_400_000;
const LADDER = [1, 3, 7, 14];

export interface SeedLoansInput {
  mode: SeedMode;
  /** Demo user keys to ids. */
  users: Record<string, string>;
}

/**
 * Pool loans for the demo (SRS 4.9, Phase 4): an overdue loan and one flagged for loss review (both walked up the ladder by
 * running the job on the historical days), an active and an extended loan, a model whose pool is fully out with two people queued,
 * a model with a reservation hold waiting for collection (a returned laptop offered to the first in the queue) and a returned
 * loan with its wipe record. Everything goes through the loan services with the clock set to the business day. A scenario is
 * identified by the `seed:<name>` marker in the loan or reservation note, so a second or an interrupted run continues and
 * changes nothing that exists. In small mode (three pool assets) the overdue, the lost review and the queue scenarios are made.
 */
@Injectable()
export class SeedLoansService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: ClockService,
    private readonly settings: SettingsService,
    private readonly loans: LoansService,
    private readonly reservations: LoanReservationsService,
    private readonly jobs: LoanJobsService,
    private readonly rec: SeedRecorder,
  ) {}

  private get db() {
    return this.prisma.client;
  }

  private async cal() {
    return { weekend: await this.settings.get<string[]>('calendar.weekend'), holidays: await this.settings.get<string[]>('calendar.holidays') };
  }

  /** 10:00 company time of the working day `n` working days before today (n = 0: today or the last working day). */
  private async workingDaysAgo(n: number): Promise<Date> {
    const cal = await this.cal();
    let at = new Date(this.clock.now().getTime());
    let left = n;
    while (left > 0 || !isWorkingDay(localYmd(at), cal)) {
      at = new Date(at.getTime() - DAY);
      if (isWorkingDay(localYmd(at), cal)) left -= 1;
    }
    at.setUTCHours(5, 0, 0, 0);
    return at;
  }

  private count(created: boolean): void {
    const t = this.rec.tally.get('loans') ?? { created: 0, existing: 0 };
    this.rec.tally.set('loans', t);
    if (created) t.created += 1;
    else t.existing += 1;
  }

  async run(input: SeedLoansInput, log: (line: string) => void): Promise<{ created: number; skipped: boolean }> {
    const it = input.users.it;
    if (!it) return { created: 0, skipped: true };
    const principal: Principal = {
      userId: it,
      name: 'IT Support',
      sessionId: null,
      permissions: new Set(['loans.manage', 'assets.read', 'requests.create']),
      scopes: new Map<string, Scope>([
        ['loans.manage', 'ALL'],
        ['assets.read', 'ALL'],
        ['requests.create', 'ALL'],
      ]),
      roleCodes: ['IT_ASSET_MANAGER'],
    };
    const full = input.mode === 'full';
    const excluded = ['it', 'store', 'ceo', 'cto', 'financeHead', 'hr'].map((k) => input.users[k]).filter(Boolean);
    const borrowers = (await this.db.user.findMany({ where: { status: 'ACTIVE', managerId: { not: null }, id: { notIn: excluded } }, select: { id: true }, orderBy: { employeeCode: 'asc' } })).map(
      (u) => u.id,
    );
    let nextUser = 0;
    const person = (): string => borrowers[nextUser++ % Math.max(borrowers.length, 1)];
    if (borrowers.length < 6) {
      log('seed: too few active users for the loan scenarios, loans skipped');
      return { created: 0, skipped: true };
    }

    // Pool assets that are free now, grouped by item model; the smallest groups carry the queue scenarios.
    const pool = await this.db.asset.findMany({
      where: { isLoanPool: true, status: 'IN_STOCK', loansByAsset: { none: { status: { in: ['RESERVED', 'ACTIVE', 'EXTENDED', 'OVERDUE'] } } } },
      select: { id: true, tag: true, itemModelId: true, itemModel: { select: { name: true } } },
      orderBy: { tag: 'asc' },
    });
    const marked = await this.db.loan.findMany({ where: { note: { startsWith: 'seed:' } }, select: { note: true, assetId: true } });
    if (pool.length === 0 && marked.length === 0) {
      log('seed: no free pool assets, loans skipped');
      return { created: 0, skipped: true };
    }
    const done = (name: string): boolean => marked.some((m) => m.note?.startsWith(`seed:${name}`));
    const groups = new Map<string, typeof pool>();
    for (const a of pool) groups.set(a.itemModelId, [...(groups.get(a.itemModelId) ?? []), a]);
    const order = [...groups.values()].sort((a, b) => a.length - b.length || a[0].itemModel.name.localeCompare(b[0].itemModel.name));
    // Marked scenarios from an earlier run already used their assets; use the next free ones for what is missing.
    const take = (): (typeof pool)[number] | undefined => {
      for (const g of [...order].reverse()) if (g.length) return g.shift();
      return undefined;
    };
    let created = 0;
    const checkout = async (name: string, daysAgo: number, borrowerId: string, asset: (typeof pool)[number]): Promise<string> => {
      const at = await this.workingDaysAgo(daysAgo);
      const loan = await this.clock.runAt(at, () =>
        this.loans.checkout({ assetId: asset.id, borrowerId, conditionOut: 'GOOD', note: `seed:${name} ${asset.tag} issued for the pool loan` }, principal),
      );
      created += 1;
      this.count(true);
      return loan.id;
    };

    // 1. A model whose pool is fully out, with two people waiting in the queue.
    const queueGroup = order.find((g) => g.length > 0);
    if (queueGroup && !done('queue')) {
      order.splice(order.indexOf(queueGroup), 1);
      const assets = [...queueGroup];
      for (const a of assets) await checkout('queue', 3, person(), a);
      for (const [daysAgo, note] of [
        [2, 'Needed for the client visit'],
        [1, 'Travelling next week'],
      ] as const) {
        const at = await this.workingDaysAgo(daysAgo);
        await this.clock.runAt(at, () => this.reservations.create({ itemModelId: assets[0].itemModelId, userId: person(), note: `seed:queue ${note}` }, principal));
        created += 1;
        this.count(true);
      }
    } else if (done('queue')) {
      this.count(false);
    }

    // 2. A reservation hold waiting for collection: a returned laptop offered to the first in the queue.
    if (full && !done('hold')) {
      const holdGroup = order.find((g) => g.length > 0 && g.length <= 3);
      if (holdGroup) {
        order.splice(order.indexOf(holdGroup), 1);
        const assets = [...holdGroup];
        const ids: string[] = [];
        for (const a of assets) ids.push(await checkout('hold', 4, person(), a));
        const at = await this.workingDaysAgo(3);
        await this.clock.runAt(at, () => this.reservations.create({ itemModelId: assets[0].itemModelId, userId: person(), note: 'seed:hold Needs a laptop for training' }, principal));
        created += 1;
        this.count(true);
        const back = await this.workingDaysAgo(1);
        await this.clock.runAt(back, () => this.loans.returnLoan(ids[0], { conditionIn: 'GOOD', dataWipeMethod: 'CLEAR', note: 'Returned clean' }, principal));
        created += 1;
        this.count(true);
      }
    }

    // 3. The overdue loan and the loan flagged for loss review, walked up the ladder day by day.
    const cal = await this.cal();
    const ladderDays = async (loanId: string, rungs: number[]): Promise<void> => {
      const l = await this.db.loan.findUniqueOrThrow({ where: { id: loanId }, select: { dueAt: true } });
      const due = l.dueAt!.toISOString().slice(0, 10);
      for (const r of rungs) {
        const day = addWorkingDays(due, r, cal);
        if (day > companyDay(this.clock.now())) continue;
        await this.jobs.runLadder({ trigger: 'SCHEDULE', asOf: day });
      }
    };
    if (!done('overdue')) {
      const a = take();
      if (a) {
        const id = await checkout('overdue', 9, person(), a);
        await ladderDays(id, [1, 3]);
      }
    }
    if (!done('lost-review')) {
      const a = take();
      if (a) {
        const id = await checkout('lost-review', 20, person(), a);
        await ladderDays(id, LADDER);
      }
    }
    // Make sure a pending ladder day of an earlier, interrupted run is not lost: one run for today.
    if (created > 0) await this.jobs.runLadder({ trigger: 'SCHEDULE', asOf: companyDay(this.clock.now()) });

    if (full) {
      // 4. An active loan, an extended loan, and a finished loan with its wipe record.
      if (!done('active')) {
        const a = take();
        if (a) await checkout('active', 2, person(), a);
      }
      if (!done('extended')) {
        const a = take();
        if (a) {
          const id = await checkout('extended', 4, person(), a);
          await this.loans.extend(id, { reason: 'Project deadline moved by a week' }, principal);
          created += 1;
          this.count(true);
        }
      }
      if (!done('returned')) {
        const a = take();
        if (a) {
          const id = await checkout('returned', 12, person(), a);
          const back = await this.workingDaysAgo(8);
          await this.clock.runAt(back, () => this.loans.returnLoan(id, { conditionIn: 'GOOD', dataWipeMethod: 'CLEAR', note: 'Returned on time, wiped and re-imaged' }, principal));
        }
      }
    }
    log(`seed: loans ${created} created (overdue, loss review, queue${full ? ', hold, active, extended, returned' : ''})`);
    return { created, skipped: false };
  }
}
