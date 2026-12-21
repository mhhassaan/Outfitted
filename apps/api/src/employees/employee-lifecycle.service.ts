import { Injectable, Logger } from '@nestjs/common';
import { ClsService } from 'nestjs-cls';
import { AuditAction } from '../audit/audit-actions';
import { AuditService } from '../audit/audit.service';
import { PermissionCacheService } from '../auth/permission-cache.service';
import { TokenService } from '../auth/token.service';
import { ClockService } from '../common/clock.service';
import { RequestContext } from '../common/request-context.service';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { EmployeeEventsService } from './employee-events.service';
import { HoldingsPort } from './holdings.port';
import { PeopleQueries, countBlocking } from './people-queries';
import { OPEN_EVENT_STATUSES, ROLE_HR, addDays, dateOnly, toDate } from './people-permissions';

export interface DailyReport {
  today: string;
  moversApplied: number;
  joinersStarted: number;
  leaversInProgress: number;
  completed: number;
  deactivated: number;
  failures: { eventId?: string; userId?: string; message: string }[];
}

const JOB = 'employee-events';

/**
 * The work of the daily `employee-events` job (FR-ASG-032, FR-NTF-010, 4.5.10), as methods a job runner can call:
 * apply due movers, start due joiners, move open leavers to IN_PROGRESS, complete finished joiners and movers, and set
 * cleared leavers INACTIVE on the day after the last working day. The login-time refusal from 00:00 that day lives in
 * AuthService.login (leftAt < today in the company time zone), so a leaver cannot sign in before this job runs.
 */
@Injectable()
export class EmployeeLifecycleService {
  private readonly logger = new Logger(EmployeeLifecycleService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly clock: ClockService,
    private readonly cls: ClsService,
    private readonly ctx: RequestContext,
    private readonly events: EmployeeEventsService,
    private readonly people: PeopleQueries,
    private readonly tokens: TokenService,
    private readonly cache: PermissionCacheService,
    private readonly settings: SettingsService,
    private readonly holdings: HoldingsPort,
  ) {}

  private get db() {
    return this.prisma.client;
  }

  /** Runs `fn` as the system job (actor SYSTEM_JOB, a fresh correlation id), outside any HTTP request. */
  runAsJob<T>(fn: () => Promise<T>): Promise<T> {
    return this.cls.run(async () => {
      this.ctx.setActor({ type: 'SYSTEM_JOB', id: null, name: JOB, jobName: JOB });
      this.ctx.newCorrelation();
      return fn();
    });
  }

  /** The whole daily run. `asOf` is for tests and time travel. */
  async runDaily(asOf?: Date): Promise<DailyReport> {
    const at = asOf ?? this.clock.now();
    return this.clock.runAt(at, () => this.runAsJob(() => this.applyDueEvents()));
  }

  async applyDueEvents(): Promise<DailyReport> {
    const today = await this.events.today();
    const report: DailyReport = { today, moversApplied: 0, joinersStarted: 0, leaversInProgress: 0, completed: 0, deactivated: 0, failures: [] };
    const guard = async (ref: { eventId?: string; userId?: string }, fn: () => Promise<void>) => {
      try {
        await fn();
      } catch (e) {
        this.logger.warn(`${JOB}: ${(e as Error).message}`);
        report.failures.push({ ...ref, message: (e as Error).message });
      }
    };

    for (const e of await this.events.dueEvents(today)) {
      await guard({ eventId: e.id }, async () => {
        if (e.type === 'MOVER') {
          await this.events.applyMover(e.id, { actorId: null });
          report.moversApplied += 1;
        } else if (e.type === 'JOINER') {
          await this.startJoiner(e.id);
          report.joinersStarted += 1;
        } else {
          if (await this.startLeaver(e.id, e.userId)) report.leaversInProgress += 1;
        }
      });
    }
    const running = await this.db.employeeEvent.findMany({ where: { status: 'IN_PROGRESS', type: { in: ['JOINER', 'MOVER'] } }, select: { id: true } });
    for (const e of running) await guard({ eventId: e.id }, async () => void ((await this.events.refreshCompletion(e.id)) && (report.completed += 1)));

    const due = await this.db.user.findMany({
      where: { status: 'NOTICE', leftAt: { lt: toDate(today) as Date }, employeeEventsByUser: { some: { type: 'LEAVER', status: 'COMPLETED' } } },
      select: { id: true },
    });
    for (const u of due) await guard({ userId: u.id }, async () => void ((await this.setInactive(u.id)) && (report.deactivated += 1)));
    return report;
  }

  /** JOINER PLANNED -> IN_PROGRESS on the start date, or COMPLETED when the kit has nothing to fulfil. */
  private async startJoiner(eventId: string): Promise<void> {
    await this.prisma.runInTx(async () => {
      const e = await this.db.employeeEvent.findUniqueOrThrow({ where: { id: eventId } });
      if (e.status !== 'PLANNED') return;
      await this.db.user.updateMany({ where: { id: e.userId, status: 'NOTICE' }, data: { status: 'ACTIVE' } });
      await this.db.employeeEvent.update({ where: { id: eventId }, data: { status: 'IN_PROGRESS', appliedAt: this.clock.now() } });
      await this.audit.record({
        action: AuditAction.EMPLOYEE_JOINER,
        entityType: 'employee_event',
        entityId: eventId,
        before: { status: 'PLANNED' },
        after: { status: 'IN_PROGRESS', startDate: dateOnly(e.effectiveDate) },
      });
    });
    await this.events.refreshCompletion(eventId);
  }

  /** LEAVER PLANNED -> IN_PROGRESS on the last working day, only while clearance is still open. */
  private async startLeaver(eventId: string, userId: string): Promise<boolean> {
    return this.prisma.runInTx(async () => {
      await this.db.$queryRaw`SELECT id FROM users WHERE id = ${userId}::uuid FOR UPDATE`;
      const e = await this.db.employeeEvent.findUniqueOrThrow({ where: { id: eventId } });
      if (e.status !== 'PLANNED') return false;
      await this.db.employeeEvent.update({ where: { id: eventId }, data: { status: 'IN_PROGRESS', appliedAt: this.clock.now() } });
      await this.audit.record({
        action: AuditAction.EMPLOYEE_LEAVER,
        entityType: 'employee_event',
        entityId: eventId,
        before: { status: 'PLANNED' },
        after: { status: 'IN_PROGRESS', reason: 'last working day reached with clearance open' },
      });
      return true;
    });
  }

  /**
   * The day after the last working day, once clearance is complete (FR-ASG-032, BR-060, BR-061): status INACTIVE,
   * token version raised, sessions revoked. Returns false when the user is not due (not NOTICE, no completed LEAVER event,
   * or the last working day has not passed).
   */
  async setInactive(userId: string): Promise<boolean> {
    const today = await this.events.today();
    const changed = await this.prisma.runInTx(async () => {
      await this.db.$queryRaw`SELECT id FROM users WHERE id = ${userId}::uuid FOR UPDATE`;
      const user = await this.db.user.findUnique({ where: { id: userId } });
      if (!user || user.status !== 'NOTICE' || !user.leftAt || dateOnly(user.leftAt)! >= today) return null;
      const cleared = await this.db.employeeEvent.findFirst({ where: { userId, type: 'LEAVER', status: 'COMPLETED' }, select: { id: true } });
      if (!cleared) return null;
      await this.db.user.update({ where: { id: userId }, data: { status: 'INACTIVE', tokenVersion: { increment: 1 } } });
      const sessions = await this.tokens.revokeUserSessionsInTx(userId, 'DEACTIVATED', { byUserId: null });
      await this.audit.record({
        action: AuditAction.USER_DEACTIVATE,
        entityType: 'user',
        entityId: userId,
        reason: 'Leaver: the day after the last working day, clearance complete (BR-060, BR-061)',
        before: { status: 'NOTICE' },
        after: { status: 'INACTIVE', revokedSessions: sessions.length, eventId: cleared.id },
      });
      return sessions;
    });
    if (!changed) return false;
    this.cache.invalidate(userId);
    for (const sid of changed) this.cache.markSessionRevoked(sid);
    return true;
  }

  /** FR-AUTH-034: notify within the configured threshold and open due contract leavers. */
  async checkContracts(asOf: string) {
    const today = toDate(asOf) as Date;
    const [alertDays, hr] = await Promise.all([this.settings.get<number>('contract.alertDays'), this.people.userIdsWithRoles([ROLE_HR])]);
    const threshold = addDays(today, alertDays);
    const users = await this.db.user.findMany({
      where: {
        employmentType: { not: 'EMPLOYEE' },
        OR: [
          { status: 'ACTIVE', contractEndsAt: { lte: today }, employeeEventsByUser: { none: { type: 'LEAVER', status: { in: [...OPEN_EVENT_STATUSES] } } } },
          { status: { not: 'INACTIVE' }, contractEndsAt: { gt: today, lte: threshold }, contractAlertSentAt: null },
        ],
      },
      select: { id: true },
    });
    const report = { processed: users.length, alerts: 0, leavers: 0, skipped: 0, failures: [] as NonNullable<DailyReport['failures']> };
    for (const { id } of users) {
      try {
        const result = await this.prisma.runInTx(async () => {
          await this.db.$queryRaw`SELECT id FROM users WHERE id = ${id}::uuid FOR UPDATE`;
          const user = await this.db.user.findUnique({ where: { id }, include: { manager: { select: { id: true, status: true } } } });
          if (!user?.contractEndsAt || user.status === 'INACTIVE' || user.employmentType === 'EMPLOYEE') return null;
          const end = dateOnly(user.contractEndsAt) as string;
          if (user.contractEndsAt <= today) {
            if (user.status !== 'ACTIVE') return null;
            const open = await this.db.employeeEvent.count({ where: { userId: id, type: 'LEAVER', status: { in: [...OPEN_EVENT_STATUSES] } } });
            if (open) return null;
            const event = await this.events.openLeaver(id, end, { createdById: null, note: 'Contract end reached', jobCreated: true });
            await this.audit.record({ action: AuditAction.EMPLOYEE_CONTRACT_EXPIRE, entityType: 'user', entityId: id, after: { eventId: event.id, contractEndsAt: end } });
            return { alerts: 0, leavers: 1 };
          }
          if (user.contractEndsAt > threshold || user.contractAlertSentAt) return null;
          const recipients = [...hr];
          if (user.manager && user.manager.status !== 'INACTIVE') recipients.push(user.manager.id);
          if (!recipients.length) return null;
          const count = await this.holdings.countOpenHoldings(id);
          const alerts = await this.people.notify(
            recipients,
            'CONTRACT_ENDING',
            'Contract ending',
            `${user.name} (${user.employmentType}) contract ends on ${end}. ${count} item(s) held.`,
            `${id}:${end}`,
            `/employees/${id}`,
            { type: 'user', id },
          );
          await this.db.user.update({ where: { id }, data: { contractAlertSentAt: this.clock.now() } });
          return { alerts, leavers: 0 };
        });
        if (result) {
          report.alerts += result.alerts;
          report.leavers += result.leavers;
        } else {
          report.skipped += 1;
        }
      } catch (e) {
        report.failures.push({ userId: id, message: (e as Error).message });
      }
    }
    return report;
  }

  /** True while a user still has open departure items: used by tests and by the clearance. */
  async openDepartureCount(userId: string): Promise<number> {
    return countBlocking(await this.people.liveItems(userId));
  }
}
