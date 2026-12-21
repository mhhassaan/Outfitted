import { Inject, Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { SchedulerRegistry } from '@nestjs/schedule';
import { PrismaClient } from '@prisma/client';
import { CronJob } from 'cron';
import { ApprovalNotifier } from '../approvals/approval-notifier';
import { ApprovalRemindersJob } from '../approvals/approval-reminders.job';
import { isWorkingDay } from '../approvals/working-days';
import { ApiError } from '../common/api-error';
import { ClockService } from '../common/clock.service';
import { JobOptions, JobRunner, JobRunResult } from '../common/job-runner';
import { Principal } from '../common/permissions';
import { APP_CONFIG, AppConfig } from '../config';
import { LicenseJobsService } from '../licenses/license-jobs.service';
import { LoanJobsService } from '../loans/loan-jobs.service';
import { MaintenanceJobsService } from '../maintenance/maintenance-jobs.service';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { SnapshotService } from '../snapshots/snapshot.service';
import { StockJobsService } from '../stock/stock-jobs.service';
import { dayKey } from '../stock/stock-math';
import { JobName, monthEnd, names, schedules, TIME_ZONE, validateAsOf } from './catalogue';
import { CheckJobs } from './check-jobs';
import { PeopleJobs } from './people-jobs';
import { RetentionJobs } from './retention-jobs';

@Injectable()
export class JobDispatcher implements OnModuleDestroy {
  private readonly logger = new Logger(JobDispatcher.name);
  // Keep lock holders out of the business pool. A job may need many independent transactions.
  private locks?: PrismaClient;
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly registry: SchedulerRegistry,
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly clock: ClockService,
    private readonly notify: ApprovalNotifier,
    private readonly runner: JobRunner,
    private readonly stock: StockJobsService,
    private readonly licenses: LicenseJobsService,
    private readonly loans: LoanJobsService,
    private readonly maintenance: MaintenanceJobsService,
    private readonly reminders: ApprovalRemindersJob,
    private readonly snapshots: SnapshotService,
    private readonly people: PeopleJobs,
    private readonly checks: CheckJobs,
    private readonly retention: RetentionJobs,
  ) {}
  async onModuleDestroy() {
    await this.locks?.$disconnect();
  }

  // Only main.ts starts timers. Standalone CLI, seed and test contexts cannot accidentally schedule writes.
  start() {
    if (!this.config.schedulerEnabled || this.config.nodeEnv === 'test') return;
    for (const name of names) {
      if (this.registry.doesExist('cron', name)) continue;
      const job = CronJob.from({
        cronTime: schedules[name],
        timeZone: TIME_ZONE,
        onTick: async () => {
          try {
            await this.scheduled(name);
          } catch (e) {
            this.logger.error(`Failed to run ${name}: ${e instanceof Error ? e.message : String(e)}`);
          }
        },
      });
      this.registry.addCronJob(name, job);
      job.start();
    }
  }
  async scheduled(name: JobName) {
    const now = this.clock.now();
    const day = dayKey(now);
    if (name === 'monthly-depreciation' && !monthEnd(day)) return;
    return this.locked(name, { trigger: 'SCHEDULE' }, now);
  }
  manual(name: JobName, p: Principal, asOf?: string) {
    validateAsOf(name, this.config, asOf);
    if ((name === 'year-end-snapshot' || name === 'monthly-depreciation') && !p.permissions.has('reports.finance')) throw ApiError.forbidden();
    return this.locked(name, { trigger: 'MANUAL', userId: p.userId, asOf }, this.clock.now());
  }

  private async locked(name: JobName, opts: JobOptions, now: Date) {
    if (!this.locks) {
      const url = new URL(this.config.databaseUrl);
      url.searchParams.set('connection_limit', '4');
      this.locks = new PrismaClient({ datasourceUrl: url.toString() });
    }
    const skip = (reason: string) => this.runner.run(name, opts, async () => ({ processed: 0, created: 0, skipped: 1, skip: reason }));
    const result = await this.locks.$transaction(
      async (tx) => {
        const [lock] = await tx.$queryRaw<{ held: boolean }[]>`SELECT pg_try_advisory_xact_lock(6026,hashtext(${name})) AS held`;
        if (!lock.held) return skip('Already running');
        if (opts.trigger === 'SCHEDULE') {
          const minute = new Date(Math.floor(now.getTime() / 60000) * 60000);
          if (
            await this.prisma.jobRun.findFirst({
              where: { jobName: name, triggeredBy: 'SCHEDULE', startedAt: { gte: minute, lt: new Date(+minute + 60000) }, status: { not: 'SKIPPED' } },
              select: { id: true },
            })
          )
            return skip('Already dispatched this minute');
          if (schedules[name].endsWith('1-5')) {
            const [weekend, holidays] = await Promise.all([this.settings.get<string[]>('calendar.weekend'), this.settings.get<string[]>('calendar.holidays')]);
            if (!isWorkingDay(dayKey(now), { weekend, holidays })) return skip('Non-working day');
          }
        }
        return this.dispatch(name, opts);
      },
      { timeout: 3600000, maxWait: 30000 },
    );
    if (result.status === 'FAILED') {
      const admins = await this.notify.holdersOf(['SYSTEM_ADMIN']);
      await this.notify.notify(
        admins.map((userId) => ({
          userId,
          type: 'JOB_FAILED' as const,
          key: result.jobRunId,
          title: 'Job failed',
          message: `${name} failed. Review the run history.`,
          link: '/settings/jobs',
          entityType: 'job_run',
          entityId: result.jobRunId,
        })),
      );
    }
    return { ...result, runId: result.jobRunId };
  }

  private async dispatch(name: JobName, opts: JobOptions): Promise<JobRunResult> {
    switch (name) {
      case 'low-stock':
        return this.stock.runLowStock(opts);
      case 'stock-count-reminder':
        return this.stock.runCountReminder(opts);
      case 'license-renewals':
        return this.licenses.runRenewals(opts);
      case 'license-unused-report':
        return this.licenses.runUnusedReport(opts);
      case 'license-reclaim':
        return this.licenses.runReclaim(opts);
      case 'loan-ladder':
        return this.loans.runLadder(opts);
      case 'reservation-expiry':
        return this.loans.runReservationExpiry(opts);
      case 'maintenance-schedules':
        return this.maintenance.runSchedules(opts);
      case 'ticket-auto-close':
        return this.maintenance.runAutoClose(opts);
      case 'approval-reminders': {
        const r = await this.reminders.run({ asOf: this.reminders.resolveAsOf(opts.asOf), triggeredBy: opts.trigger, triggeredById: opts.userId });
        return { ...r, jobName: name, status: 'SUCCESS', itemsProcessed: r.examined, itemsCreated: r.reminded + r.escalated, itemsSkipped: r.skipped };
      }
      case 'year-end-snapshot':
      case 'monthly-depreciation': {
        const userId = opts.userId ?? (await this.notify.holdersOf(['FINANCE'])).sort()[0] ?? (await this.notify.holdersOf(['SYSTEM_ADMIN'])).sort()[0];
        if (!userId)
          return this.runner.run(name, opts, async () => {
            throw new Error('No active Finance officer available for closing');
          });
        return this.snapshots.run(name === 'year-end-snapshot', { ...opts, userId });
      }
      case 'contract-expiry':
      case 'employee-events':
      case 'clearance-reminders':
      case 'delegation-window':
      case 'admin-change-expiry':
        return this.people.run(name, opts);
      case 'consistency-check':
      case 'warranty-ending':
      case 'backup-check':
      case 'daily-digest':
        return this.checks.run(name, opts);
      case 'import-cleanup':
      case 'anonymise-leavers':
      case 'token-cleanup':
      case 'notification-purge':
      case 'audit-verify':
      case 'audit-purge':
        return this.retention.run(name, opts);
    }
  }
}
