import { Injectable, Logger } from '@nestjs/common';
import { ClsService } from 'nestjs-cls';
import { AssetLifecycle } from '../assets/asset-lifecycle.service';
import { AuditAction } from '../audit/audit-actions';
import { AuditService } from '../audit/audit.service';
import { ClockService } from '../common/clock.service';
import { RequestContext } from '../common/request-context.service';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import type { JobOptions, JobRunResult } from '../stock/stock-jobs.service';
import { MaintenanceNotifier } from './maintenance-notifier.service';
import { OPEN_TICKET_STATUSES } from './maintenance-permissions';
import { TicketsService } from './tickets.service';
import { addDays, dayOf, isScheduleDue, shouldAutoClose, ticketNumber, TicketStatusName } from './ticket-math';

type Work = { processed: number; created: number; skipped: number; details?: Record<string, unknown>; skip?: string };
const NOT_MAINTAINABLE = ['DISPOSED', 'RETIRED', 'LOST', 'ORDERED'];

/**
 * The two maintenance jobs of SRS 5.4. `maintenance-schedules` raises PREVENTIVE tickets for schedules whose due date
 * is within their lead days and moves the due date on; `ticket-auto-close` closes tickets RESOLVED for
 * `ticket.autoCloseDays`. Each run writes one JobRun row and one `job.run` audit row. Idempotent: a raised schedule is
 * no longer due, an open preventive ticket blocks a second one for the same asset, and a closed ticket is skipped.
 * Work runs item by item in short transactions; only the run record is written together.
 */
@Injectable()
export class MaintenanceJobsService {
  private readonly logger = new Logger(MaintenanceJobsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly clock: ClockService,
    private readonly cls: ClsService,
    private readonly ctx: RequestContext,
    private readonly life: AssetLifecycle,
    private readonly settings: SettingsService,
    private readonly notifier: MaintenanceNotifier,
    private readonly tickets: TicketsService,
  ) {}

  private get db() {
    return this.prisma.client;
  }

  private async asActor<T>(name: string, opts: JobOptions, body: () => Promise<T>): Promise<T> {
    if (opts.trigger === 'MANUAL' && this.ctx.actor) return body();
    return this.cls.run(async () => {
      this.ctx.setActor({ type: 'SYSTEM_JOB', id: null, name, jobName: name });
      return body();
    });
  }

  private async run(name: string, opts: JobOptions, work: (asOf: string) => Promise<Work>): Promise<JobRunResult> {
    return this.asActor(name, opts, async () => {
      const asOf = opts.asOf ?? dayOf(this.clock.now());
      const run = await this.db.jobRun.create({
        data: { jobName: name, triggeredBy: opts.trigger, triggeredById: opts.userId ?? null, asOf: new Date(`${asOf}T00:00:00Z`), startedAt: this.clock.now() },
        select: { id: true },
      });
      try {
        const out = await work(asOf);
        const status = out.skip ? ('SKIPPED' as const) : ('SUCCESS' as const);
        await this.prisma.runInTx(async () => {
          await this.audit.record({
            action: AuditAction.JOB_RUN,
            entityType: 'job_run',
            entityId: run.id,
            after: { job: name, status, asOf, trigger: opts.trigger, processed: out.processed, created: out.created, skipped: out.skipped, ...(out.skip && { skipReason: out.skip }) },
          });
          await this.db.jobRun.update({
            where: { id: run.id },
            data: {
              status,
              finishedAt: this.clock.now(),
              itemsProcessed: out.processed,
              itemsCreated: out.created,
              itemsSkipped: out.skipped,
              details: (out.details ?? (out.skip ? { reason: out.skip } : undefined)) as never,
            },
          });
        });
        return { jobRunId: run.id, jobName: name, status, itemsProcessed: out.processed, itemsCreated: out.created, itemsSkipped: out.skipped, asOf, details: out.details };
      } catch (e) {
        const message = (e as Error).message;
        this.logger.error(`${name} failed: ${message}`);
        await this.db.jobRun.update({ where: { id: run.id }, data: { status: 'FAILED', finishedAt: this.clock.now(), error: message.slice(0, 2000) } });
        return { jobRunId: run.id, jobName: name, status: 'FAILED', itemsProcessed: 0, itemsCreated: 0, itemsSkipped: 0, asOf, error: message };
      }
    });
  }

  // ---- maintenance-schedules --------------------------------------------------------------------------------------------

  runSchedules(opts: JobOptions): Promise<JobRunResult> {
    return this.run('maintenance-schedules', opts, async (asOf) => {
      const ids = await this.db.$queryRaw<{ id: string }[]>`
        SELECT id::text AS id FROM maintenance_schedules
         WHERE active AND next_due_date - lead_days <= ${asOf}::date
         ORDER BY next_due_date, id`;
      let created = 0;
      let skipped = 0;
      let raised = 0;
      for (const { id } of ids) {
        const r = await this.prisma.runInTx(() => this.raise(id, asOf));
        if (r.raised) raised += 1;
        created += r.created;
        skipped += r.skipped;
      }
      return { processed: ids.length, created, skipped, details: { schedulesRaised: raised, schedulesDue: ids.length } };
    });
  }

  /** Category and its sub-categories. */
  private async categoryTree(rootId: string): Promise<string[]> {
    const all = await this.db.category.findMany({ select: { id: true, parentId: true } });
    const out = new Set([rootId]);
    for (let grew = true; grew;) {
      grew = false;
      for (const c of all)
        if (c.parentId && out.has(c.parentId) && !out.has(c.id)) {
          out.add(c.id);
          grew = true;
        }
    }
    return [...out];
  }

  private async raise(scheduleId: string, asOf: string): Promise<{ raised: boolean; created: number; skipped: number }> {
    const locked = await this.db.$queryRaw<{ id: string }[]>`SELECT id::text AS id FROM maintenance_schedules WHERE id = ${scheduleId}::uuid FOR UPDATE`;
    if (locked.length === 0) return { raised: false, created: 0, skipped: 0 };
    const s = await this.db.maintenanceSchedule.findUnique({ where: { id: scheduleId }, include: { asset: { select: { id: true } }, category: { select: { id: true } } } });
    if (!s || !s.active) return { raised: false, created: 0, skipped: 0 };
    const due = s.nextDueDate.toISOString().slice(0, 10);
    if (!isScheduleDue(due, s.leadDays, asOf)) return { raised: false, created: 0, skipped: 0 };
    const targets = s.assetId
      ? await this.db.asset.findMany({ where: { id: s.assetId }, select: { id: true } })
      : await this.db.asset.findMany({ where: { itemModel: { is: { categoryId: { in: await this.categoryTree(s.categoryId as string) } } } }, select: { id: true }, orderBy: { tag: 'asc' } });
    let created = 0;
    let skipped = 0;
    let categoryId = s.categoryId ?? '';
    for (const { id } of targets) {
      const asset = await this.life.lock(id);
      categoryId = asset.itemModel.categoryId;
      const open = await this.db.maintenanceTicket.findFirst({ where: { scheduleId: s.id, assetId: id, type: 'PREVENTIVE', status: { in: [...OPEN_TICKET_STATUSES] } }, select: { id: true } });
      if (open || NOT_MAINTAINABLE.includes(asset.status)) {
        skipped += 1;
        continue;
      }
      const reporter = s.assigneeId ?? (await this.notifier.itRecipients(asset.itemModel.categoryId)).sort()[0];
      if (!reporter) throw new Error(`No IT user to own the preventive ticket for ${asset.tag}`);
      const checklist = s.checklist ? `\n\nChecklist:\n${s.checklist}` : '';
      const t = await this.db.maintenanceTicket.create({
        data: {
          assetId: id,
          type: 'PREVENTIVE',
          status: 'OPEN',
          priority: s.priority,
          title: s.title.slice(0, 150),
          issue: `Scheduled maintenance due ${due}.${checklist}`,
          reportedById: reporter,
          assigneeId: s.assigneeId,
          vendorId: s.vendorId,
          assetStatusBefore: asset.status,
          currency: asset.currency,
          scheduleId: s.id,
          openedAt: this.clock.now(),
        },
        select: { id: true, number: true, priority: true, reportedById: true, assigneeId: true },
      });
      await this.audit.record({
        action: AuditAction.TICKET_CREATE,
        entityType: 'ticket',
        entityId: t.id,
        after: { number: t.number, assetId: id, tag: asset.tag, type: 'PREVENTIVE', scheduleId: s.id, dueDate: due, assetStatus: asset.status },
      });
      if (t.assigneeId)
        await this.notifier.assigned(
          { ...t, status: 'OPEN', asset: { tag: asset.tag, currentHolderId: asset.currentHolderId, itemModel: { categoryId: asset.itemModel.categoryId } } },
          t.assigneeId,
          null,
        );
      created += 1;
    }
    if (created === 0 && skipped > 0 && targets.length === skipped) {
      // Everything due already has its open ticket: leave the dates alone, the completion of that ticket moves them.
      return { raised: false, created, skipped };
    }
    // Move the due date past today (a schedule that fell far behind is not raised again and again).
    let next = addDays(due, s.intervalDays);
    while (isScheduleDue(next, s.leadDays, asOf)) next = addDays(next, s.intervalDays);
    await this.db.maintenanceSchedule.update({ where: { id: s.id }, data: { nextDueDate: new Date(`${next}T00:00:00Z`), lastRunDate: new Date(`${asOf}T00:00:00Z`) } });
    await this.audit.record({
      action: AuditAction.MASTER_UPDATE,
      entityType: 'maintenance_schedule',
      entityId: s.id,
      before: { nextDueDate: due, lastRunDate: s.lastRunDate?.toISOString().slice(0, 10) ?? null },
      after: { nextDueDate: next, lastRunDate: asOf, ticketsRaised: created, reason: `due ${due}` },
    });
    await this.notifier.maintenanceDue({ id: s.id, title: s.title, assigneeId: s.assigneeId }, due, categoryId);
    return { raised: true, created, skipped };
  }

  // ---- ticket-auto-close ------------------------------------------------------------------------------------------------

  runAutoClose(opts: JobOptions): Promise<JobRunResult> {
    return this.run('ticket-auto-close', opts, async (asOf) => {
      const autoCloseDays = await this.settings.get<number>('ticket.autoCloseDays');
      const rows = await this.db.maintenanceTicket.findMany({
        where: { status: 'RESOLVED' },
        select: { id: true, number: true, status: true, resolvedAt: true, recommendRetire: true },
        orderBy: { resolvedAt: 'asc' },
      });
      let created = 0;
      let skipped = 0;
      const closed: string[] = [];
      for (const t of rows) {
        if (!shouldAutoClose({ status: t.status as TicketStatusName, resolvedAt: t.resolvedAt, recommendRetire: t.recommendRetire, asOf, autoCloseDays })) {
          skipped += 1;
          continue;
        }
        if (await this.tickets.autoClose(t.id, asOf, autoCloseDays)) {
          created += 1;
          closed.push(ticketNumber(t.number));
        }
      }
      return { processed: rows.length, created, skipped, details: { closed, autoCloseDays } };
    });
  }
}
