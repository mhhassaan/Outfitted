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
}
