import { Injectable } from '@nestjs/common';
import type { ClearanceLine, Prisma, ReturnLineStatus } from '@prisma/client';
import { isWorkingDay, workingDaysBetween } from '../approvals/working-days';
import { AuditAction } from '../audit/audit-actions';
import { AuditService } from '../audit/audit.service';
import { requireScope, scopeWhere } from '../auth/scope';
import { ApiError } from '../common/api-error';
import { ClockService } from '../common/clock.service';
import { Page, parsePagination, toPage } from '../common/pagination';
import { Principal } from '../common/permissions';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { DepartureService } from './departure.service';
import { EmployeeEventsService, EventView, eventView } from './employee-events.service';
import { EmployeeLifecycleService } from './employee-lifecycle.service';
import { ListClearancesQuery, PatchClearanceLineBody, SignoffBody } from './employees.dto';
import { HoldingsPort } from './holdings.port';
import { OPEN_EVENT_STATUSES, PeoplePerm, ROLE_ADMIN, ROLE_HR, ROLE_IT, ROLE_SYSTEM_ADMIN, dateOnly, toDate } from './people-permissions';
import { PeopleQueries } from './people-queries';
import { RequestsAdapter } from './requests.adapter';

const NOTE_REQUIRED: ReturnLineStatus[] = ['MISSING', 'WAIVED', 'ESCALATED_HR', 'RETURNED_DAMAGED'];
/** From a closed or open line to a new status (4.5.x: a MISSING line can still be settled; everything else is final). */
const TRANSITIONS: Record<ReturnLineStatus, ReturnLineStatus[]> = {
  OPEN: ['RETURNED', 'RETURNED_DAMAGED', 'MISSING', 'WAIVED', 'ESCALATED_HR'],
  MISSING: ['RETURNED', 'RETURNED_DAMAGED', 'WAIVED', 'ESCALATED_HR'],
  RETURNED: [],
  RETURNED_DAMAGED: [],
  WAIVED: [],
  ESCALATED_HR: [],
};
/** Lines in these statuses still block clearance: a MISSING line needs the loss report and HR review first (BR-059). */
export const BLOCKING_LINE_STATUSES: ReturnLineStatus[] = ['OPEN', 'MISSING'];

/** Offboarding clearance: lines, IT and Admin sign-offs, the clear action (SRS FR-ASG-033 to 035, 7.5). */
@Injectable()
export class ClearanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly clock: ClockService,
    private readonly settings: SettingsService,
    private readonly holdings: HoldingsPort,
    private readonly requests: RequestsAdapter,
    private readonly events: EmployeeEventsService,
    private readonly departure: DepartureService,
    private readonly lifecycle: EmployeeLifecycleService,
    private readonly people: PeopleQueries,
  ) {}

  private get db() {
    return this.prisma.client;
  }

  /** BR-063: notify on the configured lead day and the last two working days. */
  async sendReminders(asOf: string) {
    const [weekend, holidays, leadDays] = await Promise.all([
      this.settings.get<string[]>('calendar.weekend'),
      this.settings.get<string[]>('calendar.holidays'),
      this.settings.get<number>('clearance.reminderDaysBefore'),
    ]);
    const calendar = { weekend, holidays };
    if (!isWorkingDay(asOf, calendar)) return { processed: 0, created: 0, skipped: 0, skip: 'not a working day' };
    const today = toDate(asOf) as Date;
    const rows = await this.db.employeeEvent.findMany({
      where: {
        type: 'LEAVER',
        status: { in: [...OPEN_EVENT_STATUSES] },
        effectiveDate: { gte: today },
        clearanceLinesByEmployeeEvent: { some: { status: { in: BLOCKING_LINE_STATUSES } } },
      },
      select: {
        id: true,
        effectiveDate: true,
        user: { select: { name: true } },
        _count: { select: { clearanceLinesByEmployeeEvent: { where: { status: { in: BLOCKING_LINE_STATUSES } } } } },
      },
    });
    const recipients = await this.people.userIdsWithRoles([ROLE_IT, ROLE_ADMIN, ROLE_HR]);
    let created = 0;
    let skipped = 0;
    for (const row of rows) {
      const remaining = workingDaysBetween(today, row.effectiveDate, calendar);
      if (remaining > 1 && remaining !== leadDays) {
        skipped += 1;
        continue;
      }
      const stage = remaining <= 1 ? `final-${remaining}` : 'advance';
      const count = await this.people.notify(
        recipients,
        'CLEARANCE_PENDING',
        'Clearance reminder',
        `${row.user.name} leaves on ${dateOnly(row.effectiveDate)}. ${row._count.clearanceLinesByEmployeeEvent} line(s) still open.`,
        `${row.id}:${stage}`,
        `/clearances/${row.id}`,
        { type: 'employee_event', id: row.id },
      );
      created += count;
      if (!count) skipped += 1;
    }
    return { processed: rows.length, created, skipped };
  }

  // ---- read -------------------------------------------------------------------------------------------------------------

  /** SCR-31: leaver events with lines open, sign-offs and due date. */
  async list(q: ListClearancesQuery, principal: Principal) {
    const paging = parsePagination(q);
    const state = q.state ?? 'open';
    const signer = principal.permissions.has(PeoplePerm.CLEARANCE_SIGNOFF);
    const and: Prisma.EmployeeEventWhereInput[] = [{ type: 'LEAVER' }];
    if (!signer || principal.permissions.has(PeoplePerm.EMPLOYEES_READ)) {
      if (!signer) and.push(scopeWhere(requireScope(principal, PeoplePerm.EMPLOYEES_READ), principal.userId, { ownerIdField: 'userId', ownerRelation: 'user' }) as Prisma.EmployeeEventWhereInput);
    }
    if (state === 'open') and.push({ status: { in: [...OPEN_EVENT_STATUSES] } });
    if (state === 'cleared') and.push({ status: 'COMPLETED' });
    const where = { AND: and };
    const [total, rows] = await Promise.all([
      this.db.employeeEvent.count({ where }),
      this.db.employeeEvent.findMany({
        where,
        include: { user: { select: { id: true, name: true, employeeCode: true, status: true } } },
        orderBy: [{ effectiveDate: 'asc' }, { createdAt: 'asc' }],
        skip: paging.skip,
        take: paging.take,
      }),
    ]);
    const today = await this.events.today();
    const items = await Promise.all(
      rows.map(async (e) => {
        const [open, all] = await Promise.all([
          this.db.clearanceLine.count({ where: { employeeEventId: e.id, status: { in: BLOCKING_LINE_STATUSES } } }),
          this.db.clearanceLine.count({ where: { employeeEventId: e.id } }),
        ]);
        const last = dateOnly(e.effectiveDate) as string;
        return {
          eventId: e.id,
          status: e.status,
          user: e.user,
          lastWorkingDay: last,
          daysLeft: Math.round((Date.parse(last) - Date.parse(today)) / 86_400_000),
          overdue: last < today && e.status !== 'COMPLETED' && e.status !== 'CANCELLED',
          linesTotal: all,
          linesOpen: open,
          itSigned: !!e.itSignedAt,
          adminSigned: !!e.adminSignedAt,
        };
      }),
    );
    return toPage(items, total, paging) as Page<(typeof items)[number]>;
  }

  /** SCR-30: lines with what they refer to, sign-offs, departure state, and whether Clear would succeed. */
  async detail(eventId: string, principal: Principal) {
    const e = await this.events.load(eventId, principal);
    if (e.type !== 'LEAVER') throw ApiError.notFound('Leaver event');
    const lines = await this.db.clearanceLine.findMany({
      where: { employeeEventId: eventId },
      include: {
        asset: { select: { tag: true, status: true, itemModel: { select: { name: true } } } },
        licenseSeat: { select: { revokedAt: true, accessRemovedAt: true, license: { select: { name: true } } } },
        loan: { select: { status: true, asset: { select: { tag: true } } } },
      },
      orderBy: { createdAt: 'asc' },
    });
    const [it, admin] = await Promise.all([
      e.itSignedById ? this.db.user.findUnique({ where: { id: e.itSignedById }, select: { id: true, name: true } }) : null,
      e.adminSignedById ? this.db.user.findUnique({ where: { id: e.adminSignedById }, select: { id: true, name: true } }) : null,
    ]);
    const blockers = await this.blockers(e.id, e.userId);
    const departureOpen = (await this.departure.checklist(eventId)).open;
    return {
      event: eventView(e),
      lines: lines.map((l) => ({
        id: l.id,
        kind: l.kind,
        status: l.status,
        note: l.note,
        closedAt: l.closedAt?.toISOString() ?? null,
        label: l.asset ? `${l.asset.tag} ${l.asset.itemModel.name}` : l.licenseSeat ? l.licenseSeat.license.name : (l.loan?.asset.tag ?? ''),
        inRepair: l.asset?.status === 'IN_REPAIR',
        seatRevoked: l.licenseSeat ? !!l.licenseSeat.revokedAt : undefined,
        seatAccessRemoved: l.licenseSeat ? !!l.licenseSeat.accessRemovedAt : undefined,
      })),
      signoffs: { it: it ? { userId: it.id, name: it.name, at: e.itSignedAt?.toISOString() } : null, admin: admin ? { userId: admin.id, name: admin.name, at: e.adminSignedAt?.toISOString() } : null },
      departureOpen,
      canClear:
        blockers.openLines.length === 0 && blockers.unrevokedSeats.length === 0 && departureOpen === 0 && !!e.itSignedAt && !!e.adminSignedAt && OPEN_EVENT_STATUSES.includes(e.status as 'PLANNED'),
    };
  }

  // ---- line changes -----------------------------------------------------------------------------------------------------------

  async patchLine(lineId: string, body: PatchClearanceLineBody, principal: Principal): Promise<ClearanceLine> {
    return this.prisma.runInTx(async () => {
      const line = await this.db.clearanceLine.findUnique({
        where: { id: lineId },
        include: { employeeEvent: { include: { user: { select: { id: true, name: true } } } }, licenseSeat: true, loan: true },
      });
      if (!line) throw ApiError.notFound('Clearance line');
      const ev = line.employeeEvent;
      const needed = line.kind === 'LICENSE_SEAT' ? PeoplePerm.LICENSES_ASSIGN : PeoplePerm.ASSETS_ASSIGN;
      const alt = line.kind === 'LOAN' ? PeoplePerm.LOANS_MANAGE : null;
      if (!principal.permissions.has(needed) && !(alt && principal.permissions.has(alt))) throw ApiError.forbidden('Missing permission', { required: [needed] });
      if (!OPEN_EVENT_STATUSES.includes(ev.status as 'PLANNED'))
        throw new ApiError('INVALID_TRANSITION', `The event is ${ev.status}`, { from: ev.status, to: ev.status, allowed: [...OPEN_EVENT_STATUSES] });
      const to = body.status;
      if (!TRANSITIONS[line.status].includes(to))
        throw new ApiError('INVALID_TRANSITION', `A line in status ${line.status} cannot become ${to}`, { from: line.status, to, allowed: TRANSITIONS[line.status] });
      const note = body.note?.trim() ?? '';
      if (NOTE_REQUIRED.includes(to) && (note.length < 10 || note.length > 1000)) throw ApiError.validation([{ field: 'note', message: `a note (10 to 1,000 characters) is required for ${to}` }]);
      if (line.kind === 'LICENSE_SEAT' && to !== 'RETURNED') throw ApiError.businessRule('BR-056', 'A software seat line closes when the seat is revoked (status RETURNED)', { field: 'status' });
      const now = this.clock.now();
      const userId = ev.userId;
      const reason = note.length >= 10 ? note : `Leaver clearance for ${ev.user.name}: line closed as ${to}`;
      const closes = to !== 'MISSING';

      if (line.kind === 'ASSET' && line.assetId) {
        const open = await this.db.assignment.findFirst({ where: { assetId: line.assetId, userId, returnedAt: null }, select: { id: true } });
        if (to === 'RETURNED' || to === 'RETURNED_DAMAGED') {
          if (open) {
            await this.holdings.returnAssetViaAssignments(
              line.assetId,
              { damaged: to === 'RETURNED_DAMAGED', note, dataWipeMethod: body.dataWipeMethod, wipedById: body.wipedById, wipedAt: body.wipedAt },
              principal,
            );
            await this.audit.record({
              action: AuditAction.ASSIGNMENT_RETURN,
              entityType: 'asset',
              entityId: line.assetId,
              before: { holderId: userId },
              after: { holderId: null, condition: to === 'RETURNED_DAMAGED' ? 'DAMAGED' : undefined, source: 'clearance', eventId: ev.id },
            });
          }
        } else if (to === 'MISSING') {
          await this.holdings.flagLossReview(line.assetId);
          await this.holdings.openLossForMissingLine(line.assetId, note, principal);
          await this.audit.record({
            action: AuditAction.ASSET_UPDATE,
            entityType: 'asset',
            entityId: line.assetId,
            before: { lossReviewPending: false },
            after: { lossReviewPending: true, source: 'clearance', eventId: ev.id, note },
          });
        } else {
          if (open) {
            await this.holdings.markAssignmentLost(open.id, { byUserId: principal.userId, now, reason });
            await this.audit.record({
              action: AuditAction.ASSET_STATUS_CHANGE,
              entityType: 'asset',
              entityId: line.assetId,
              reason,
              before: { status: 'ASSIGNED', holderId: userId },
              after: { status: 'LOST', holderId: null, lossReviewPending: true, source: 'clearance', eventId: ev.id },
            });
          }
        }
      } else if (line.kind === 'LOAN' && line.loanId) {
        if (to === 'RETURNED' || to === 'RETURNED_DAMAGED') {
          await this.holdings.returnLoan(line.loanId, { damaged: to === 'RETURNED_DAMAGED', byUserId: principal.userId, now, reason });
          await this.audit.record({
            action: AuditAction.LOAN_RETURN,
            entityType: 'loan',
            entityId: line.loanId,
            before: { status: line.loan?.status },
            after: { status: 'RETURNED', source: 'clearance', eventId: ev.id },
          });
        } else if (to === 'MISSING' && line.assetId) {
          await this.holdings.flagLossReview(line.assetId);
          await this.audit.record({
            action: AuditAction.ASSET_UPDATE,
            entityType: 'asset',
            entityId: line.assetId,
            before: { lossReviewPending: false },
            after: { lossReviewPending: true, source: 'clearance', eventId: ev.id, note },
          });
        } else if (to !== 'MISSING') {
          await this.holdings.markLoanLost(line.loanId, { now });
          await this.audit.record({
            action: AuditAction.LOAN_MARK_LOST,
            entityType: 'loan',
            entityId: line.loanId,
            reason,
            before: { status: line.loan?.status },
            after: { status: 'LOST', lossReviewPending: true, source: 'clearance', eventId: ev.id },
          });
        }
      } else if (line.kind === 'LICENSE_SEAT' && line.licenseSeatId) {
        const r = await this.holdings.revokeSeat(line.licenseSeatId, { byUserId: principal.userId, now });
        await this.audit.record({
          action: AuditAction.LICENSE_SEAT_REVOKE,
          entityType: 'license_seat',
          entityId: line.licenseSeatId,
          reason,
          before: { revoked: !r.changed },
          after: { revoked: true, accessRemoved: true, licenseId: r.licenseId, source: 'clearance', eventId: ev.id },
        });
      }

      const row = await this.db.clearanceLine.update({
        where: { id: lineId },
        data: { status: to, note: note || line.note, closedById: closes ? principal.userId : null, closedAt: closes ? now : null },
      });
      const ref = line.kind === 'LICENSE_SEAT' ? (line.licenseSeat ? { softwareLicenseId: line.licenseSeat.licenseId } : null) : line.assetId ? { assetId: line.assetId } : null;
      if (ref) await this.requests.setReturnLineStatus(ev.id, ref, to, note || undefined);
      if (ev.type !== 'LEAVER') await this.events.refreshCompletion(ev.id);
      return row;
    });
  }

  // ---- sign-off and clear -------------------------------------------------------------------------------------------------------------

  async signoff(eventId: string, body: SignoffBody, principal: Principal): Promise<EventView> {
    return this.prisma.runInTx(async () => {
      const e = await this.db.employeeEvent.findUnique({ where: { id: eventId }, include: { user: { select: { id: true, name: true, employeeCode: true, status: true } } } });
      if (!e || e.type !== 'LEAVER') throw ApiError.notFound('Leaver event');
      if (!OPEN_EVENT_STATUSES.includes(e.status as 'PLANNED'))
        throw new ApiError('INVALID_TRANSITION', `The event is ${e.status}`, { from: e.status, to: e.status, allowed: [...OPEN_EVENT_STATUSES] });
      const roles = await this.settings.get<string[]>('clearance.signoffRoles');
      const required = body.side === 'IT' ? (roles[0] ?? ROLE_IT) : (roles[1] ?? ROLE_ADMIN);
      const held = principal.roleCodes ?? [];
      if (!held.includes(required) && !held.includes(ROLE_SYSTEM_ADMIN)) {
        throw ApiError.forbidden(`The ${body.side} sign-off needs the ${required} role`, { required: [required] }).withDenied({
          action: 'clearance.signoff',
          entityType: 'employee_event',
          entityId: eventId,
          input: { side: body.side },
        });
      }
      const otherSide = body.side === 'IT' ? e.adminSignedById : e.itSignedById;
      if (otherSide === principal.userId) throw ApiError.forbidden('IT and Admin sign-offs must come from two different people', { side: body.side });
      const already = body.side === 'IT' ? e.itSignedById : e.adminSignedById;
      if (already) return eventView(e); // safe to repeat
      const now = this.clock.now();
      const data = body.side === 'IT' ? { itSignedById: principal.userId, itSignedAt: now } : { adminSignedById: principal.userId, adminSignedAt: now };
      const row = await this.db.employeeEvent.update({ where: { id: eventId }, data, include: { user: { select: { id: true, name: true, employeeCode: true, status: true } } } });
      await this.audit.record({
        action: AuditAction.CLEARANCE_SIGNOFF,
        entityType: 'employee_event',
        entityId: eventId,
        after: { side: body.side, signedById: principal.userId, signedAt: now.toISOString(), note: body.note ?? null },
      });
      return eventView(row);
    });
  }

  /** What stops clearance: lines that are OPEN or MISSING, seats not revoked, items held that no line covers. */
  async blockers(eventId: string, userId: string) {
    const lines = await this.db.clearanceLine.findMany({
      where: { employeeEventId: eventId, status: { in: BLOCKING_LINE_STATUSES } },
      select: { id: true, kind: true, status: true, assetId: true, licenseSeatId: true, loanId: true },
    });
    const h = await this.holdings.openHoldings(userId);
    const allLines = await this.db.clearanceLine.findMany({ where: { employeeEventId: eventId }, select: { assetId: true, licenseSeatId: true, loanId: true } });
    const known = new Set(allLines.flatMap((l) => [l.assetId, l.licenseSeatId, l.loanId]).filter(Boolean));
    const extra = [
      ...h.assets.filter((a) => !known.has(a.assetId)).map((a) => ({ id: null, kind: 'ASSET', status: 'NOT_LISTED', assetId: a.assetId, tag: a.tag })),
      ...h.loans.filter((l) => !known.has(l.loanId)).map((l) => ({ id: null, kind: 'LOAN', status: 'NOT_LISTED', loanId: l.loanId, tag: l.tag })),
    ];
    const unrevokedSeats = h.seats.map((s) => ({ seatId: s.seatId, product: s.product, accessRemoved: !!s.accessRemovedAt }));
    return { openLines: [...lines, ...extra], unrevokedSeats };
  }

  async clear(eventId: string, principal: Principal): Promise<EventView> {
    const done = await this.prisma.runInTx(async () => {
      const e = await this.db.employeeEvent.findUnique({ where: { id: eventId }, include: { user: { select: { id: true, name: true, employeeCode: true, status: true } } } });
      if (!e || e.type !== 'LEAVER') throw ApiError.notFound('Leaver event');
      if (!OPEN_EVENT_STATUSES.includes(e.status as 'PLANNED'))
        throw new ApiError('INVALID_TRANSITION', `The event is ${e.status}`, { from: e.status, to: 'COMPLETED', allowed: [...OPEN_EVENT_STATUSES] });
      const b = await this.blockers(eventId, e.userId);
      const blocked = (extra: Record<string, unknown> = {}) =>
        new ApiError('CLEARANCE_BLOCKED', 'Clearance is blocked', { openLines: b.openLines, unrevokedSeats: b.unrevokedSeats, ...extra }).withDenied({
          action: 'clearance.signoff',
          entityType: 'employee_event',
          entityId: eventId,
          input: { openLines: b.openLines.length, unrevokedSeats: b.unrevokedSeats.length, ...extra },
        });
      if (b.openLines.length || b.unrevokedSeats.length) throw blocked();
      this.departure.assertNothingOpen(e.userId, await this.people.liveItems(e.userId));
      const missing = [...(e.itSignedAt ? [] : ['IT']), ...(e.adminSignedAt ? [] : ['ADMIN'])];
      if (missing.length) throw blocked({ missingSignoffs: missing });
      // US-HR-02: HR may try to clear and see what blocks; only a signer completes the clearance.
      if (!principal.permissions.has(PeoplePerm.CLEARANCE_SIGNOFF)) {
        this.departure.assertNothingOpen(e.userId, await this.people.liveItems(e.userId));
        throw ApiError.forbidden('Nothing blocks the clearance; IT or the administrator completes it', { required: [PeoplePerm.CLEARANCE_SIGNOFF] });
      }

      const now = this.clock.now();
      await this.requests.endDelegationsOf(e.userId, now);
      await this.requests.completeReturnRequests(eventId, now);
      const row = await this.db.employeeEvent.update({
        where: { id: eventId },
        data: { status: 'COMPLETED', completedAt: now },
        include: { user: { select: { id: true, name: true, employeeCode: true, status: true } } },
      });
      await this.audit.record({
        action: AuditAction.EMPLOYEE_LEAVER,
        entityType: 'employee_event',
        entityId: eventId,
        before: { status: e.status },
        after: { status: 'COMPLETED', lastWorkingDay: dateOnly(e.effectiveDate), clearedById: principal.userId, itSignedById: e.itSignedById, adminSignedById: e.adminSignedById },
      });
      const hr = await this.people.userIdsWithRoles([ROLE_HR]);
      await this.people.notify(
        hr,
        'CLEARANCE_COMPLETE',
        'Clearance complete',
        `${e.user.name} is cleared; the account closes the day after ${dateOnly(e.effectiveDate)}`,
        `done:${eventId}`,
        `/clearances/${eventId}`,
        { type: 'employee_event', id: eventId },
      );
      return row;
    });
    // If the last working day is already behind us, close the account now rather than waiting for the job.
    await this.lifecycle.setInactive(done.userId);
    return eventView(done);
  }
}
