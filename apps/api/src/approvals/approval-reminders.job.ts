import { Inject, Injectable, Logger } from '@nestjs/common';
import { ClsService } from 'nestjs-cls';
import { AuditAction } from '../audit/audit-actions';
import { AuditService } from '../audit/audit.service';
import { ApiError } from '../common/api-error';
import { ClockService } from '../common/clock.service';
import { RequestContext } from '../common/request-context.service';
import { APP_CONFIG, AppConfig } from '../config';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { ApprovalEngine } from './approval-engine.service';
import { ApprovalNotifier } from './approval-notifier';
import { ApprovalSubjectRegistry } from './approval-subject';
import { endOfLocalDay, localYmd, workingDaysBetween } from './working-days';

export const APPROVAL_REMINDERS_JOB = 'approval-reminders';

export interface ApprovalRemindersReport {
  jobRunId: string;
  asOf: string;
  examined: number;
  reminded: number;
  escalated: number;
  skipped: number;
  failures: { approvalId: string; message: string }[];
}

/**
 * The daily `approval-reminders` job (SRS 5.4, FR-REQ-019, FR-REQ-020, algorithm step 13). For every current step that
 * is still PENDING it sends one APPROVAL_REMINDER after `approval.reminderDays` working days and escalates the step after
 * `approval.escalationDays` working days. Running it twice on one day changes nothing: a reminder is recorded on the
 * step (`remindedAt`), an escalation on the step (`escalatedAt`), and every notification has a dedupe key.
 * Each run writes a JobRun row and a `job.run` audit row; each escalation is its own transaction with its own audit rows.
 */
@Injectable()
export class ApprovalRemindersJob {
  private readonly logger = new Logger(ApprovalRemindersJob.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly clock: ClockService,
    private readonly cls: ClsService,
    private readonly ctx: RequestContext,
    private readonly settings: SettingsService,
    private readonly engine: ApprovalEngine,
    private readonly notifier: ApprovalNotifier,
    private readonly registry: ApprovalSubjectRegistry,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  private get db() {
    return this.prisma.client;
  }

  /** `asOf` is a calendar date; it is allowed in development, test and demo only (SRS 5.2.1 time travel). */
  resolveAsOf(asOf: string | undefined): Date | null {
    if (asOf === undefined) return null;
    if (this.config.nodeEnv === 'production' && !this.config.demoMode) {
      throw new ApiError('ENV_NOT_ALLOWED', 'asOf is not allowed in production');
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(asOf) || Number.isNaN(Date.parse(asOf))) throw ApiError.validation([{ field: 'asOf', message: 'asOf must be a date (YYYY-MM-DD)' }]);
    // 09:00 company time, the hour the schedule runs.
    return new Date(endOfLocalDay(asOf).getTime() - (15 * 3600 + 59 * 60 + 59) * 1000 - 999);
  }

  async run(o: { asOf?: Date | null; triggeredBy: 'SCHEDULE' | 'MANUAL'; triggeredById?: string | null }): Promise<ApprovalRemindersReport> {
    const at = o.asOf ?? this.clock.now();
    const run = await this.db.jobRun.create({
      data: {
        jobName: APPROVAL_REMINDERS_JOB,
        triggeredBy: o.triggeredBy,
        triggeredById: o.triggeredById ?? null,
        asOf: o.asOf ? new Date(`${localYmd(o.asOf)}T00:00:00Z`) : null,
        startedAt: this.clock.now(),
      },
      select: { id: true },
    });
    const report: ApprovalRemindersReport = { jobRunId: run.id, asOf: localYmd(at), examined: 0, reminded: 0, escalated: 0, skipped: 0, failures: [] };
    try {
      await this.cls.run(async () =>
        this.clock.runAt(at, async () => {
          this.ctx.setActor({ type: 'SYSTEM_JOB', id: null, name: APPROVAL_REMINDERS_JOB, jobName: APPROVAL_REMINDERS_JOB });
          this.ctx.newCorrelation();
          await this.sweep(at, report);
        }),
      );
      await this.finish(run.id, 'SUCCESS', report, null);
    } catch (e) {
      const message = (e as Error).message;
      this.logger.error(`${APPROVAL_REMINDERS_JOB} failed: ${message}`, (e as Error).stack);
      await this.finish(run.id, 'FAILED', report, message);
      await this.notifyFailure(report, message, at);
      throw e;
    }
    return report;
  }

  private async sweep(now: Date, report: ApprovalRemindersReport): Promise<void> {
    const [reminderDays, escalationDays, weekend, holidays] = await Promise.all([
      this.settings.get<number>('approval.reminderDays'),
      this.settings.get<number>('approval.escalationDays'),
      this.settings.get<string[]>('calendar.weekend'),
      this.settings.get<string[]>('calendar.holidays'),
    ]);
    const cal = { weekend, holidays };
    const rows = await this.db.$queryRaw<{ id: string }[]>`
      SELECT a.id::text AS id FROM approvals a
      WHERE a.status = 'PENDING' AND a.activated_at IS NOT NULL AND a.escalated_at IS NULL
        AND a.step_order = (SELECT MIN(x.step_order) FROM approvals x WHERE x.subject_type = a.subject_type AND x.subject_id = a.subject_id AND x.status IN ('PENDING', 'ESCALATED'))
      ORDER BY a.activated_at, a.id`;
    for (const { id } of rows) {
      report.examined += 1;
      try {
        const row = await this.db.approval.findUnique({ where: { id }, select: { id: true, activatedAt: true, remindedAt: true, approverId: true, subjectType: true, subjectId: true } });
        if (!row?.activatedAt) continue;
        const waited = workingDaysBetween(row.activatedAt, now, cal);
        if (waited >= escalationDays) {
          const r = await this.engine.escalate(id, now);
          if (r.escalated) report.escalated += 1;
          else report.skipped += 1;
        } else if (waited >= reminderDays && !row.remindedAt) {
          if (await this.remind(row, waited, now)) report.reminded += 1;
          else report.skipped += 1;
        } else report.skipped += 1;
      } catch (e) {
        report.failures.push({ approvalId: id, message: (e as Error).message });
        this.logger.warn(`approval ${id}: ${(e as Error).message}`);
      }
    }
  }

  private async remind(row: { id: string; approverId: string; subjectType: Parameters<ApprovalSubjectRegistry['get']>[0]; subjectId: string }, waited: number, now: Date): Promise<boolean> {
    return this.prisma.runInTx(async () => {
      const claimed = await this.db.approval.updateMany({ where: { id: row.id, status: 'PENDING', remindedAt: null }, data: { remindedAt: now } });
      if (claimed.count === 0) return false;
      const info = await this.registry.find(row.subjectType)?.load(row.subjectId);
      if (!info?.pending) return false;
      const date = localYmd(now);
      const recipients = [row.approverId, ...(await this.engine.activeDelegateIds(row.approverId, now))];
      await this.notifier.notify(
        recipients.map((userId) => ({
          userId,
          type: 'APPROVAL_REMINDER' as const,
          title: 'Approval reminder',
          message: `Reminder: ${info.number ?? info.id} has waited ${waited} working days for your decision`,
          key: `${row.id}:${date}`,
          link: `/approvals/${row.id}`,
          entityType: 'approval',
          entityId: row.id,
        })),
      );
      return true;
    });
  }

  private async finish(id: string, status: 'SUCCESS' | 'FAILED', r: ApprovalRemindersReport, error: string | null): Promise<void> {
    const done = this.clock.now();
    await this.prisma.runInTx(async () => {
      await this.db.jobRun.update({
        where: { id },
        data: {
          status,
          finishedAt: done,
          itemsProcessed: r.examined,
          itemsCreated: r.reminded + r.escalated,
          itemsSkipped: r.skipped,
          error,
          details: { reminded: r.reminded, escalated: r.escalated, failures: r.failures },
        },
      });
      await this.audit.record({
        action: AuditAction.JOB_RUN,
        entityType: 'job_run',
        entityId: id,
        after: { job: APPROVAL_REMINDERS_JOB, status, examined: r.examined, reminded: r.reminded, escalated: r.escalated, skipped: r.skipped, failures: r.failures.length, asOf: r.asOf },
      });
    });
  }

  /** A failed run raises JOB_FAILED for the System Admins (SRS 5.4). */
  private async notifyFailure(r: ApprovalRemindersReport, message: string, at: Date): Promise<void> {
    try {
      const admins = await this.notifier.holdersOf(['SYSTEM_ADMIN']);
      await this.prisma.runInTx(() =>
        this.notifier.notify(
          admins.map((userId) => ({
            userId,
            type: 'JOB_FAILED' as const,
            title: 'Job failed',
            message: `Job ${APPROVAL_REMINDERS_JOB} failed: ${message.slice(0, 200)}`,
            key: `${APPROVAL_REMINDERS_JOB}:${localYmd(at)}`,
            link: '/settings/jobs',
            entityType: 'job_run',
            entityId: r.jobRunId,
          })),
        ),
      );
    } catch (e) {
      this.logger.error(`could not raise JOB_FAILED: ${(e as Error).message}`);
    }
  }
}
