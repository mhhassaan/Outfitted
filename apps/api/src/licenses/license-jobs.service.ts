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
import { dayKey } from '../stock/stock-math';
import { LicenseNotifier } from './license-notifier';
import { LicenseReclaimService } from './license-reclaim.service';
import { LicenseRenewalsService } from './license-renewals.service';
import { daysBetween, renewalLead, unusedSeatCostPkr } from './license-math';
import { dateOnly } from './license-view';
import { LicensesService } from './licenses.service';

export interface LicenseJobResult {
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

export interface LicenseJobOptions {
  trigger: JobTrigger;
  userId?: string | null;
  /** Business day, `YYYY-MM-DD` (Asia/Karachi). Development, test and demo only. */
  asOf?: string;
}

/** 09:00 company time of a day, in UTC (Asia/Karachi is UTC+5): the hour a daily job sees as "now" when run for `asOf`. */
const jobInstant = (asOf: string) => new Date(`${asOf}T04:00:00.000Z`);

/**
 * The license jobs of SRS 5.4: `license-renewals`, `license-reclaim` and `license-unused-report`. Each run writes a JobRun
 * row and a `job.run` audit row, and is idempotent through the dedupe keys of its notifications and the state it keeps on
 * the records (a rolled renewal date, `reclaimTaskAt`), so a second run on the same day changes nothing.
 */
@Injectable()
export class LicenseJobsService {
  private readonly logger = new Logger(LicenseJobsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly clock: ClockService,
    private readonly cls: ClsService,
    private readonly ctx: RequestContext,
    private readonly settings: SettingsService,
    private readonly licenses: LicensesService,
    private readonly renewals: LicenseRenewalsService,
    private readonly reclaim: LicenseReclaimService,
    private readonly notifier: LicenseNotifier,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  private get db() {
    return this.prisma.client;
  }

  private async asActor<T>(name: string, opts: LicenseJobOptions, body: () => Promise<T>): Promise<T> {
    if (opts.trigger === 'MANUAL' && this.ctx.actor) return body();
    return this.cls.run(async () => {
      this.ctx.setActor({ type: 'SYSTEM_JOB', id: null, name, jobName: name });
      return body();
    });
  }

  private async run(
    name: string,
    opts: LicenseJobOptions,
    work: (asOf: string) => Promise<{ processed: number; created: number; skipped: number; details?: Record<string, unknown>; skip?: string }>,
  ): Promise<LicenseJobResult> {
    if (opts.asOf !== undefined) {
      if (this.config.isProduction && !this.config.demoMode) throw new ApiError('ENV_NOT_ALLOWED', 'asOf is not allowed in production');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(opts.asOf) || Number.isNaN(Date.parse(opts.asOf))) throw ApiError.validation([{ field: 'asOf', message: 'asOf must be a date (YYYY-MM-DD)' }]);
    }
    return this.asActor(name, opts, async () => {
      const exec = async (): Promise<LicenseJobResult> => {
        const asOf = opts.asOf ?? dayKey(this.clock.now());
        const run = await this.db.jobRun.create({
          data: { jobName: name, triggeredBy: opts.trigger, triggeredById: opts.userId ?? null, asOf: new Date(`${asOf}T00:00:00Z`), startedAt: this.clock.now() },
          select: { id: true },
        });
        try {
          const r = await this.prisma.runInTx(async () => {
            const out = await work(asOf);
            const status = out.skip ? ('SKIPPED' as const) : ('SUCCESS' as const);
            await this.audit.record({
              action: AuditAction.JOB_RUN,
              entityType: 'job_run',
              entityId: run.id,
              after: {
                job: name,
                status,
                asOf,
                trigger: opts.trigger,
                processed: out.processed,
                created: out.created,
                skipped: out.skipped,
                ...(out.skip && { skipReason: out.skip }),
                ...(out.details && { details: out.details }),
              },
            });
            return { out, status };
          });
          await this.db.jobRun.update({
            where: { id: run.id },
            data: {
              status: r.status,
              finishedAt: this.clock.now(),
              itemsProcessed: r.out.processed,
              itemsCreated: r.out.created,
              itemsSkipped: r.out.skipped,
              details: (r.out.details ?? (r.out.skip ? { reason: r.out.skip } : undefined)) as never,
            },
          });
          return { jobRunId: run.id, jobName: name, status: r.status, itemsProcessed: r.out.processed, itemsCreated: r.out.created, itemsSkipped: r.out.skipped, asOf, details: r.out.details };
        } catch (e) {
          const message = (e as Error).message;
          this.logger.error(`${name} failed: ${message}`);
          await this.db.jobRun.update({ where: { id: run.id }, data: { status: 'FAILED', finishedAt: this.clock.now(), error: message.slice(0, 2000) } });
          return { jobRunId: run.id, jobName: name, status: 'FAILED', itemsProcessed: 0, itemsCreated: 0, itemsSkipped: 0, asOf, error: message };
        }
      };
      return opts.asOf ? this.clock.runAt(jobInstant(opts.asOf), exec) : exec();
    });
  }

  /**
   * `license-renewals` (5.4). For each license: the 30 and 7 day alerts (once per lead and renewal date) and the final alert
   * on the day for a license without auto-renew; on the renewal date an auto-renew license is rolled forward and an "auto-renewed,
   * review" renewal recorded; a license without auto-renew whose date has passed becomes EXPIRED.
   */
  runRenewals(opts: LicenseJobOptions): Promise<LicenseJobResult> {
    return this.run('license-renewals', opts, async (today) => {
      const leads = (await this.settings.get<number[]>('alert.renewalDays')) ?? [30, 7];
      const rows = await this.db.softwareLicense.findMany({
        where: { archivedAt: null, renewalDate: { not: null } },
        select: { id: true, name: true, status: true, autoRenew: true, renewalDate: true, billingCycle: true },
        orderBy: { renewalDate: 'asc' },
      });
      let alerts = 0;
      let renewed = 0;
      let expired = 0;
      let skipped = 0;
      for (const l of rows) {
        const day = dateOnly(l.renewalDate) as string;
        if (l.status === 'EXPIRED') {
          skipped += 1;
          continue;
        }
        if (day < today && !l.autoRenew) {
          if ((await this.renewals.expire(l.id, today)) === 'EXPIRED') expired += 1;
          else skipped += 1;
          continue;
        }
        if (day <= today && l.autoRenew) {
          if ((await this.renewals.autoRenew(l.id, today)) === 'RENEWED') renewed += 1;
          else skipped += 1;
          continue;
        }
        // Upcoming: 30 and 7 days before, and the day itself for a license that does not renew by itself (BR-105).
        const left = daysBetween(today, day);
        const lead = left === 0 && !l.autoRenew ? 0 : renewalLead(day, today, leads);
        if (lead === null) {
          skipped += 1;
          continue;
        }
        const to = await this.licenses.renewalRecipients(l.id);
        const text =
          lead === 0 ? `${l.name} expires today (${day}) and does not renew by itself.` : `${l.name} ${l.autoRenew ? 'renews' : 'expires'} on ${day}, in ${left} day${left === 1 ? '' : 's'}.`;
        const n = await this.notifier.send(
          to.map((userId) => ({
            userId,
            type: 'LICENSE_RENEWAL' as const,
            title: lead === 0 ? `${l.name} expires today` : `${l.name} ${l.autoRenew ? 'renews' : 'expires'} in ${left} days`,
            message: text,
            dedupeKey: `LICENSE_RENEWAL:${l.id}:${day}:${lead}`,
            link: `/licenses/${l.id}`,
            entityType: 'software_license',
            entityId: l.id,
          })),
        );
        if (n > 0) alerts += n;
        else skipped += 1;
      }
      return { processed: rows.length, created: alerts + renewed + expired, skipped, details: { alerts, renewed, expired, today } };
    });
  }

  /** `license-reclaim` (5.4): notices past `license.reclaimNoticeDays` with no reply get a revoke task for IT. */
  runReclaim(opts: LicenseJobOptions): Promise<LicenseJobResult> {
    return this.run('license-reclaim', opts, async () => {
      const r = await this.reclaim.openRevokeTasks();
      const candidates = await this.reclaim.countCandidates();
      return { processed: r.checked, created: r.created, skipped: r.skipped, details: { tasksOpened: r.created, candidates } };
    });
  }

  /** `license-unused-report` (5.4): the monthly notice of unused seats, one per license and month. */
  runUnusedReport(opts: LicenseJobOptions): Promise<LicenseJobResult> {
    return this.run('license-unused-report', opts, async (today) => {
      const month = today.slice(0, 7);
      const rows = await this.db.softwareLicense.findMany({ where: { archivedAt: null, status: 'ACTIVE', licenseType: { not: 'USAGE_BASED' } }, orderBy: { name: 'asc' } });
      let created = 0;
      let skipped = 0;
      let wasted = 0;
      for (const l of rows) {
        const free = l.seatsBought - l.seatsAssigned;
        if (free <= 0) {
          skipped += 1;
          continue;
        }
        const cost = unusedSeatCostPkr(
          {
            licenseType: l.licenseType,
            billingCycle: l.billingCycle,
            seatsBought: l.seatsBought,
            costPerSeat: l.costPerSeat.toString(),
            currency: l.currency,
            exchangeRateToPkr: l.exchangeRateToPkr.toString(),
          },
          l.seatsAssigned,
        );
        wasted += Number(cost);
        const to = await this.licenses.renewalRecipients(l.id);
        created += await this.notifier.send(
          to.map((userId) => ({
            userId,
            type: 'LICENSE_UNUSED' as const,
            title: `${l.name}: ${free} unused seat${free === 1 ? '' : 's'}`,
            message: `${l.name} has ${free} of ${l.seatsBought} seats unused, about PKR ${cost} a month.`,
            dedupeKey: `LICENSE_UNUSED:${l.id}:${month}`,
            link: `/licenses/${l.id}`,
            entityType: 'software_license',
            entityId: l.id,
          })),
        );
      }
      return { processed: rows.length, created, skipped, details: { month, wastedPkrPerMonth: wasted.toFixed(2) } };
    });
  }
}
