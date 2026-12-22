import { Inject, Injectable, Logger } from '@nestjs/common';
import { JobTrigger } from '@prisma/client';
import { ClsService } from 'nestjs-cls';
import { AuditAction } from '../audit/audit-actions';
import { AuditService } from '../audit/audit.service';
import { ApiError } from '../common/api-error';
import { ClockService } from '../common/clock.service';
import { RequestContext } from '../common/request-context.service';
import { APP_CONFIG, AppConfig } from '../config';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { LoanNotifier } from './loan-notifier';
import { LoanRulesService } from './loan-rules.service';
import { LADDER_ACTIONS, companyDay, isDueTomorrow, nextLadderRung, overdueWorkingDays, workingDaysAfter } from './loan-math';
import { LoanReservationsService } from './loan-reservations.service';
import { LoansService } from './loans.service';
import { dateOnly } from '../assets/asset-view';

export const LOAN_LADDER_JOB = 'loan-ladder';
export const RESERVATION_EXPIRY_JOB = 'reservation-expiry';
/** 09:00 company time in UTC: the hour the schedule runs. */
const RUN_HOUR_UTC = 4;

export interface LoanJobResult {
  jobRunId: string;
  jobName: string;
  status: 'SUCCESS' | 'FAILED' | 'SKIPPED';
  itemsProcessed: number;
  itemsCreated: number;
  itemsSkipped: number;
  asOf: string;
  error?: string;
  details?: Record<string, unknown>;
}

export interface LoanJobOptions {
  trigger: JobTrigger;
  userId?: string | null;
  /** Business day `YYYY-MM-DD`. The HTTP route refuses it for `loan-ladder`; the seed and tests call the service with it. */
  asOf?: string;
}

type Work = { processed: number; created: number; skipped: number; details?: Record<string, unknown> };

/**
 * The loan jobs of SRS 5.4. `loan-ladder` sends LOAN_DUE one working day before the due date, marks loans OVERDUE and
 * walks the ladder +1, +3, +7 and +14 working days (borrower, manager, Admin, loss review flag). Every rung has a dedupe key
 * and `Loan.overdueStage`, so a second run changes nothing, and a missed run catches up because days are counted from the
 * due date (FR-ASG-017, 018). `reservation-expiry` releases holds that were not collected. Same JobRun and `job.run` pattern
 * as StockJobsService.
 */
@Injectable()
export class LoanJobsService {
  private readonly logger = new Logger(LoanJobsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly clock: ClockService,
    private readonly cls: ClsService,
    private readonly ctx: RequestContext,
    private readonly settings: SettingsService,
    private readonly rules: LoanRulesService,
    private readonly notifier: LoanNotifier,
    private readonly loans: LoansService,
    private readonly reservations: LoanReservationsService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  private get db() {
    return this.prisma.client;
  }

  /** The HTTP guard of `asOf` (5.2.1 time travel, NFR-SEC-42): never for the destructive ladder, development, test and demo only otherwise. */
  checkAsOf(job: string, asOf: string | undefined): void {
    if (asOf === undefined) return;
    if (job === LOAN_LADDER_JOB) throw new ApiError('ENV_NOT_ALLOWED', 'asOf is never accepted for loan-ladder: it changes loans');
    if (this.config.nodeEnv === 'production' && !this.config.demoMode) throw new ApiError('ENV_NOT_ALLOWED', 'asOf is not allowed in production');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(asOf) || Number.isNaN(Date.parse(asOf))) throw ApiError.validation([{ field: 'asOf', message: 'asOf must be a date (YYYY-MM-DD)' }]);
  }

  private async asActor<T>(name: string, opts: LoanJobOptions, body: () => Promise<T>): Promise<T> {
    if (opts.trigger === 'MANUAL' && this.ctx.actor) return body();
    return this.cls.run(async () => {
      this.ctx.setActor({ type: 'SYSTEM_JOB', id: null, name, jobName: name });
      return body();
    });
  }

  private run(name: string, opts: LoanJobOptions, work: (asOf: string) => Promise<Work>): Promise<LoanJobResult> {
    const exec = () =>
      this.asActor(name, opts, async () => {
        const asOf = opts.asOf ?? companyDay(this.clock.now());
        const run = await this.db.jobRun.create({
          data: { jobName: name, triggeredBy: opts.trigger, triggeredById: opts.userId ?? null, asOf: new Date(`${asOf}T00:00:00Z`), startedAt: this.clock.now() },
          select: { id: true },
        });
        try {
          const out = await this.prisma.runInTx(async () => {
            const w = await work(asOf);
            await this.audit.record({
              action: AuditAction.JOB_RUN,
              entityType: 'job_run',
              entityId: run.id,
              after: { job: name, status: 'SUCCESS', asOf, trigger: opts.trigger, processed: w.processed, created: w.created, skipped: w.skipped },
            });
            return w;
          });
          await this.db.jobRun.update({
            where: { id: run.id },
            data: {
              status: 'SUCCESS',
              finishedAt: this.clock.now(),
              itemsProcessed: out.processed,
              itemsCreated: out.created,
              itemsSkipped: out.skipped,
              details: (out.details ?? undefined) as never,
            },
          });
          return { jobRunId: run.id, jobName: name, status: 'SUCCESS' as const, itemsProcessed: out.processed, itemsCreated: out.created, itemsSkipped: out.skipped, asOf, details: out.details };
        } catch (e) {
          const message = (e as Error).message;
          this.logger.error(`${name} failed: ${message}`);
          await this.db.jobRun.update({ where: { id: run.id }, data: { status: 'FAILED', finishedAt: this.clock.now(), error: message.slice(0, 2000) } });
          return { jobRunId: run.id, jobName: name, status: 'FAILED' as const, itemsProcessed: 0, itemsCreated: 0, itemsSkipped: 0, asOf, error: message };
        }
      });
    // A business day other than today runs the whole job with the clock at 09:00 company time of that day.
    return opts.asOf ? this.clock.runAt(new Date(`${opts.asOf}T0${RUN_HOUR_UTC}:00:00Z`), exec) : exec();
  }

  /** `loan-ladder`: LOAN_DUE reminders, OVERDUE marking, the +1/+3/+7 notices and the +14 loss review flag. */
  runLadder(opts: LoanJobOptions): Promise<LoanJobResult> {
    return this.run(LOAN_LADDER_JOB, opts, async () => {
      const today = companyDay(this.clock.now());
      const todayDate = new Date(`${today}T00:00:00Z`);
      const cal = await this.rules.calendar();
      const ladder = await this.settings.get<number[]>('loan.overdueLadder');
      let created = 0;
      let skipped = 0;
      let overdueMarked = 0;
      let rungs = 0;
      let flagged = 0;
      let dueReminders = 0;

      // 1. due tomorrow (working days): LOAN_DUE to the borrower
      const upcoming = await this.db.loan.findMany({
        where: { status: { in: ['ACTIVE', 'EXTENDED'] }, dueAt: { gte: todayDate } },
        select: { id: true, borrowerId: true, dueAt: true, asset: { select: { tag: true, itemModel: { select: { name: true } } } } },
        orderBy: { dueAt: 'asc' },
      });
      for (const l of upcoming) {
        const due = dateOnly(l.dueAt) as string;
        if (!isDueTomorrow(due, today, cal)) continue;
        const n = await this.notifier.send([l.borrowerId], {
          type: 'LOAN_DUE',
          title: 'Your loan is due tomorrow',
          message: `${l.asset.tag} (${l.asset.itemModel.name}) is due back on ${due}. Return it to IT, or ask for an extension if nobody is waiting.`,
          link: '/my/items?tab=loans',
          entityType: 'loan',
          entityId: l.id,
          dedupeKey: `LOAN_DUE:${l.id}:${due}`,
        });
        created += n;
        dueReminders += n;
      }

      // 1b. BR-044: no acknowledgement after loan.ackReminderDays working days, one reminder to the borrower
      const ackDays = await this.settings.get<number>('loan.ackReminderDays');
      const unacknowledged = await this.db.loan.findMany({
        where: { status: { in: ['ACTIVE', 'EXTENDED', 'OVERDUE'] }, acknowledgedAt: null, ackRemindedAt: null },
        select: { id: true, borrowerId: true, loanedAt: true, asset: { select: { tag: true, itemModel: { select: { name: true } } } } },
        orderBy: { loanedAt: 'asc' },
      });
      for (const l of unacknowledged) {
        if (workingDaysAfter(companyDay(l.loanedAt), today, cal) < ackDays) continue;
        const n = await this.notifier.send([l.borrowerId], {
          type: 'ASSET_ASSIGNED',
          title: 'Please confirm you received your loan',
          message: `Confirm in the app that you received ${l.asset.tag} (${l.asset.itemModel.name}) and its condition.`,
          link: '/my-items',
          entityType: 'loan',
          entityId: l.id,
          dedupeKey: `LOAN_ACK_REMINDER:${l.id}`,
        });
        await this.db.loan.update({ where: { id: l.id }, data: { ackRemindedAt: this.clock.now() } });
        created += n;
      }

      // 2. past due: mark OVERDUE, then the highest rung reached
      const late = await this.db.loan.findMany({
        where: { status: { in: ['ACTIVE', 'EXTENDED', 'OVERDUE'] }, dueAt: { lt: todayDate } },
        select: {
          id: true,
          status: true,
          dueAt: true,
          overdueStage: true,
          borrowerId: true,
          borrower: { select: { name: true, managerId: true } },
          asset: { select: { tag: true, itemModel: { select: { name: true } } } },
        },
        orderBy: [{ dueAt: 'asc' }, { id: 'asc' }],
      });
      for (const l of late) {
        const due = dateOnly(l.dueAt) as string;
        const days = overdueWorkingDays(due, today, cal);
        let changed = false;
        if (l.status !== 'OVERDUE') {
          await this.db.loan.update({ where: { id: l.id }, data: { status: 'OVERDUE' } });
          overdueMarked += 1;
          changed = true;
        }
        const rung = nextLadderRung(ladder, days, l.overdueStage);
        if (rung) {
          const action = LADDER_ACTIONS[rung.index];
          const what = `${l.asset.tag} (${l.asset.itemModel.name})`;
          const link = '/loans';
          if (action === 'BORROWER') {
            created += await this.notifier.send([l.borrowerId], {
              type: 'LOAN_OVERDUE',
              title: 'Your loan is overdue',
              message: `${what} was due on ${due}. Please return it to IT today.`,
              link: '/my/items?tab=loans',
              entityType: 'loan',
              entityId: l.id,
              dedupeKey: `LOAN_OVERDUE:${l.id}:${rung.rung}`,
            });
          } else if (action === 'MANAGER') {
            if (l.borrower.managerId)
              created += await this.notifier.send([l.borrower.managerId], {
                type: 'LOAN_OVERDUE_MANAGER',
                title: `${l.borrower.name}'s loan is overdue`,
                message: `${what} borrowed by ${l.borrower.name} was due on ${due} (${days} working days ago).`,
                link,
                entityType: 'loan',
                entityId: l.id,
                dedupeKey: `LOAN_OVERDUE_MANAGER:${l.id}:${rung.rung}`,
              });
          } else if (action === 'ADMIN') {
            created += await this.notifier.send(await this.notifier.holdersOfRole('ADMIN_STORE'), {
              type: 'LOAN_OVERDUE_ADMIN',
              title: 'A pool loan is long overdue',
              message: `${what} borrowed by ${l.borrower.name} was due on ${due} (${days} working days ago).`,
              link,
              entityType: 'loan',
              entityId: l.id,
              dedupeKey: `LOAN_OVERDUE_ADMIN:${l.id}:${rung.rung}`,
            });
          } else {
            if (await this.loans.flagLost(l.id, `Not returned ${days} working days after the due date ${due}`, null, {}, 'ladder')) flagged += 1;
          }
          await this.db.loan.update({ where: { id: l.id }, data: { overdueStage: rung.rung } });
          await this.audit.record({
            action: AuditAction.LOAN_OVERDUE,
            entityType: 'loan',
            entityId: l.id,
            before: { status: l.status, overdueStage: l.overdueStage },
            after: { status: action === 'LOST_REVIEW' ? 'LOST' : 'OVERDUE', overdueStage: rung.rung, overdueWorkingDays: days, action, tag: l.asset.tag },
          });
          rungs += 1;
          changed = true;
        } else if (changed) {
          await this.audit.record({
            action: AuditAction.LOAN_OVERDUE,
            entityType: 'loan',
            entityId: l.id,
            before: { status: l.status, overdueStage: l.overdueStage },
            after: { status: 'OVERDUE', overdueStage: l.overdueStage, overdueWorkingDays: days, tag: l.asset.tag },
          });
        }
        if (!changed) skipped += 1;
      }
      return { processed: upcoming.length + late.length, created, skipped, details: { asOf: today, dueReminders, overdueMarked, rungsActioned: rungs, flaggedForLossReview: flagged } };
    });
  }

  /** `reservation-expiry`: holds past their expiry are released and the next person in the queue is offered the asset. */
  runReservationExpiry(opts: LoanJobOptions): Promise<LoanJobResult> {
    return this.run(RESERVATION_EXPIRY_JOB, opts, async () => {
      const r = await this.reservations.expireDue();
      return { processed: r.expired, created: r.offered, skipped: 0, details: { expired: r.expired, offered: r.offered } };
    });
  }
}
