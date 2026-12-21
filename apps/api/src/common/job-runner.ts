import { Injectable, Logger } from '@nestjs/common';
import { JobTrigger } from '@prisma/client';
import { ClsService } from 'nestjs-cls';
import { AuditAction } from '../audit/audit-actions';
import { AuditService } from '../audit/audit.service';
import { ClockService } from '../common/clock.service';
import { RequestContext } from '../common/request-context.service';
import { PrismaService } from '../prisma/prisma.service';
import { dayKey } from '../stock/stock-math';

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
  /** The handler owns its per-record transactions; only final reporting joins the runner transaction. */
  independent?: boolean;
  trigger: JobTrigger;
  /** The user who started a manual run. */
  userId?: string | null;
  /** Business day the job runs for, `YYYY-MM-DD` in Asia/Karachi. Defaults to today of the clock. */
  asOf?: string;
}

@Injectable()
export class JobRunner {
  private readonly logger = new Logger(JobRunner.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly clock: ClockService,
    private readonly cls: ClsService,
    private readonly ctx: RequestContext,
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

  async run(
    name: string,
    opts: JobOptions,
    work: (asOf: string) => Promise<{ processed: number; created: number; skipped: number; details?: Record<string, unknown>; skip?: string; error?: string }>,
  ): Promise<JobRunResult> {
    return this.asActor(name, opts, async () => {
      const asOf = opts.asOf ?? dayKey(this.clock.now());
      const run = await this.db.jobRun.create({
        data: { jobName: name, triggeredBy: opts.trigger, triggeredById: opts.userId ?? null, asOf: new Date(`${asOf}T00:00:00Z`), startedAt: this.clock.now() },
        select: { id: true },
      });
      let completed: Awaited<ReturnType<typeof work>> | undefined;
      try {
        completed = opts.independent ? await work(asOf) : undefined;
        const r = await this.prisma.runInTx(async () => {
          const out = completed ?? (await work(asOf));
          const status = out.error ? ('FAILED' as const) : out.skip ? ('SKIPPED' as const) : ('SUCCESS' as const);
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
            error: r.out.error?.slice(0, 2000),
            finishedAt: this.clock.now(),
            itemsProcessed: r.out.processed,
            itemsCreated: r.out.created,
            itemsSkipped: r.out.skipped,
            details: (r.out.details ?? (r.out.skip ? { reason: r.out.skip } : undefined)) as never,
          },
        });
        return {
          jobRunId: run.id,
          jobName: name,
          status: r.status,
          itemsProcessed: r.out.processed,
          itemsCreated: r.out.created,
          itemsSkipped: r.out.skipped,
          asOf,
          error: r.out.error,
          details: r.out.details,
        };
      } catch (e) {
        const message = (completed?.error ?? (e instanceof Error ? e.message : String(e))).slice(0, 2000);
        this.logger.error(`${name} failed: ${message}`);
        // Keep the run visible even when the audit chain is itself the failing subsystem.
        const counts = { itemsProcessed: completed?.processed ?? 0, itemsCreated: completed?.created ?? 0, itemsSkipped: completed?.skipped ?? 0 };
        await this.db.jobRun.update({ where: { id: run.id }, data: { status: 'FAILED', finishedAt: this.clock.now(), error: message, ...counts, details: completed?.details as never } });
        try {
          await this.prisma.runInTx(() =>
            this.audit.record({ action: AuditAction.JOB_RUN, entityType: 'job_run', entityId: run.id, after: { job: name, status: 'FAILED', trigger: opts.trigger, asOf, ...counts } }),
          );
        } catch {
          this.logger.error(`Could not audit failed job ${run.id}`);
        }
        return { jobRunId: run.id, jobName: name, status: 'FAILED', ...counts, asOf, error: message };
      }
    });
  }
}
