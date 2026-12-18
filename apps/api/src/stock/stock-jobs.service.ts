import { Injectable, Logger } from '@nestjs/common';
import { JobTrigger } from '@prisma/client';
import { ClsService } from 'nestjs-cls';
import { AuditAction } from '../audit/audit-actions';
import { AuditService } from '../audit/audit.service';
import { ClockService } from '../common/clock.service';
import { RequestContext } from '../common/request-context.service';
import { PrismaService } from '../prisma/prisma.service';
import { StockNotifier } from './stock-notifier.service';
import { dayKey, isFirstWorkingDay, monthStart } from './stock-math';

export interface JobRunResult {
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

export interface JobOptions {
  trigger: JobTrigger;
  /** The user who started a manual run. */
  userId?: string | null;
  /** Business day the job runs for, `YYYY-MM-DD` in Asia/Karachi. Defaults to today of the clock. */
  asOf?: string;
}

/**
 * The stock jobs of SRS 5.4: `low-stock` and `stock-count-reminder`. Each run writes one JobRun row and one
 * `job.run` audit row, and is idempotent: LOW_STOCK alerts are deduped by item, location and day, and the count
 * reminder by location and month, so a second run on the same day creates nothing.
 */
@Injectable()
export class StockJobsService {
  private readonly logger = new Logger(StockJobsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly clock: ClockService,
    private readonly cls: ClsService,
    private readonly ctx: RequestContext,
    private readonly notifier: StockNotifier,
  ) {}

  private get db() {
    return this.prisma.client;
  }

  /** Runs `body` as the job actor when the job is scheduled, as the signed-in user when a person started it. */
  private async asActor<T>(name: string, opts: JobOptions, body: () => Promise<T>): Promise<T> {
    if (opts.trigger === 'MANUAL' && this.ctx.actor) return body();
    return this.cls.run(async () => {
      this.ctx.setActor({ type: 'SYSTEM_JOB', id: null, name, jobName: name });
      return body();
    });
  }

  private async run(
    name: string,
    opts: JobOptions,
    work: (asOf: string) => Promise<{ processed: number; created: number; skipped: number; details?: Record<string, unknown>; skip?: string }>,
  ): Promise<JobRunResult> {
    return this.asActor(name, opts, async () => {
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
            after: { job: name, status, asOf, trigger: opts.trigger, processed: out.processed, created: out.created, skipped: out.skipped, ...(out.skip && { skipReason: out.skip }) },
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
    });
  }

  /** `low-stock` (5.4): levels at or below the reorder point get an alert once, then once a day; recovered levels are cleared. */
  runLowStock(opts: JobOptions): Promise<JobRunResult> {
    return this.run('low-stock', opts, async () => {
      const ids = await this.db.$queryRaw<{ id: string }[]>`
        SELECT l.id::text AS id
          FROM stock_levels l
          JOIN item_models m ON m.id = l.item_model_id AND m.archived_at IS NULL
          JOIN stock_locations s ON s.id = l.stock_location_id AND s.archived_at IS NULL
         WHERE l.low_stock_notified_at IS NOT NULL
            OR (COALESCE(l.reorder_point, m.reorder_point) IS NOT NULL AND l.quantity <= COALESCE(l.reorder_point, m.reorder_point))
         ORDER BY l.id`;
      let created = 0;
      let skipped = 0;
      let processed = 0;
      let alerts = 0;
      for (const { id } of ids) {
        const r = await this.notifier.evaluateLevel(id);
        if (r.action === 'NOTIFY') {
          processed += 1;
          alerts += 1;
          created += r.created;
        } else if (r.action === 'NONE') {
          processed += 1;
          skipped += 1;
        }
      }
      return { processed, created, skipped, details: { levelsChecked: ids.length, alertsRaised: alerts } };
    });
  }

  /** `stock-count-reminder` (5.4): on the first working day of the month, tell the store keepers to open a count per location. */
  runCountReminder(opts: JobOptions): Promise<JobRunResult> {
    return this.run('stock-count-reminder', opts, async (asOf) => {
      const at = new Date(`${asOf}T05:00:00Z`);
      if (!isFirstWorkingDay(at)) return { processed: 0, created: 0, skipped: 0, skip: 'not the first working day of the month' };
      const month = monthStart(at).slice(0, 7);
      const periodMonth = new Date(`${month}-01T00:00:00Z`);
      const locations = await this.db.stockLocation.findMany({ where: { archivedAt: null }, select: { id: true, name: true } });
      let created = 0;
      let skipped = 0;
      for (const loc of locations) {
        if (await this.db.stockCount.findFirst({ where: { stockLocationId: loc.id, periodMonth, status: { not: 'CANCELLED' } }, select: { id: true } })) {
          skipped += 1;
          continue;
        }
        const users = await this.notifier.recipients(loc.id);
        const res = users.length
          ? await this.db.notification.createMany({
              data: users.map((userId) => ({
                userId,
                type: 'STOCK_ADJUST_PENDING' as const,
                title: 'Stock count due',
                message: `Open the ${month} stock count for ${loc.name}.`,
                link: '/stock/counts',
                entityType: 'stock_location',
                entityId: loc.id,
                dedupeKey: `STOCK_COUNT_DUE:${loc.id}:${month}`,
              })),
              skipDuplicates: true,
            })
          : { count: 0 };
        created += res.count;
        if (res.count === 0) skipped += 1;
      }
      return { processed: locations.length, created, skipped, details: { month } };
    });
  }
}
