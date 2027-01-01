import { Injectable } from '@nestjs/common';
import type { EmployeeEvent, EmployeeEventType, Prisma } from '@prisma/client';
import { AuditAction } from '../audit/audit-actions';
import { AuditService } from '../audit/audit.service';
import { requireScope, scopeWhere } from '../auth/scope';
import { ApiError } from '../common/api-error';
import { ClockService } from '../common/clock.service';
import { Page, parsePagination, toPage } from '../common/pagination';
import { Principal } from '../common/permissions';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { CreateEventBody, ListEventsQuery, PreviewQuery, VacantDesksQuery } from './employees.dto';
import { HoldingsPort } from './holdings.port';
import { KitResolver, ResolvedKit } from './kit.resolver';
import { PeopleQueries } from './people-queries';
import { OPEN_EVENT_STATUSES, PeoplePerm, ROLE_ADMIN, ROLE_HR, ROLE_IT, dateOnly, localDate, toDate } from './people-permissions';
import { RequestsAdapter } from './requests.adapter';

const EVENT_INCLUDE = { user: { select: { id: true, name: true, employeeCode: true, status: true } } } satisfies Prisma.EmployeeEventInclude;
type EventRow = Prisma.EmployeeEventGetPayload<{ include: typeof EVENT_INCLUDE }>;

export interface EventView {
  id: string;
  type: EmployeeEventType;
  status: string;
  user: { id: string; name: string; employeeCode: string; status: string };
  effectiveDate: string;
  createdById: string | null;
  fromDepartmentId: string | null;
  toDepartmentId: string | null;
  fromManagerId: string | null;
  toManagerId: string | null;
  fromFloorLocationId: string | null;
  toFloorLocationId: string | null;
  toDeskLocationId: string | null;
  kitId: string | null;
  itSignedById: string | null;
  itSignedAt: string | null;
  adminSignedById: string | null;
  adminSignedAt: string | null;
  appliedAt: string | null;
  completedAt: string | null;
  note: string | null;
  createdAt: string;
}

export const eventView = (e: EventRow): EventView => ({
  id: e.id,
  type: e.type,
  status: e.status,
  user: e.user,
  effectiveDate: dateOnly(e.effectiveDate) as string,
  createdById: e.createdById,
  fromDepartmentId: e.fromDepartmentId,
  toDepartmentId: e.toDepartmentId,
  fromManagerId: e.fromManagerId,
  toManagerId: e.toManagerId,
  fromFloorLocationId: e.fromFloorLocationId,
  toFloorLocationId: e.toFloorLocationId,
  toDeskLocationId: e.toDeskLocationId,
  kitId: e.kitId,
  itSignedById: e.itSignedById,
  itSignedAt: e.itSignedAt?.toISOString() ?? null,
  adminSignedById: e.adminSignedById,
  adminSignedAt: e.adminSignedAt?.toISOString() ?? null,
  appliedAt: e.appliedAt?.toISOString() ?? null,
  completedAt: e.completedAt?.toISOString() ?? null,
  note: e.note,
  createdAt: e.createdAt.toISOString(),
});

const ALLOWED_FROM_OPEN = ['PLANNED', 'IN_PROGRESS'];

/**
 * Joiner, leaver and mover events (SRS 3.5, 4.5.10, 7.5, 7.6). Every write is one transaction with its audit row.
 * The holdings and request tables are reached through HoldingsPort and RequestsAdapter only.
 */
@Injectable()
export class EmployeeEventsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly clock: ClockService,
    private readonly settings: SettingsService,
    private readonly holdings: HoldingsPort,
    private readonly requests: RequestsAdapter,
    private readonly kits: KitResolver,
    private readonly people: PeopleQueries,
  ) {}

  private get db() {
    return this.prisma.client;
  }

  async today(): Promise<string> {
    return localDate(this.clock.now(), await this.settings.get<string>('company.timeZone'));
  }

  // ---- read -----------------------------------------------------------------------------------------------------

  async list(q: ListEventsQuery, principal: Principal): Promise<Page<EventView>> {
    const scope = requireScope(principal, PeoplePerm.EMPLOYEES_READ);
    const paging = parsePagination(q);
    const and: Prisma.EmployeeEventWhereInput[] = [scopeWhere(scope, principal.userId, { ownerIdField: 'userId', ownerRelation: 'user' }) as Prisma.EmployeeEventWhereInput];
    if (q.type) and.push({ type: q.type });
    if (q.status) and.push({ status: q.status });
    if (q.userId) and.push({ userId: q.userId });
    if (q.effectiveFrom) and.push({ effectiveDate: { gte: toDate(q.effectiveFrom) as Date } });
    if (q.effectiveTo) and.push({ effectiveDate: { lte: toDate(q.effectiveTo) as Date } });
    const where = { AND: and };
    const [total, rows] = await Promise.all([
      this.db.employeeEvent.count({ where }),
      this.db.employeeEvent.findMany({ where, include: EVENT_INCLUDE, orderBy: [{ effectiveDate: 'desc' }, { createdAt: 'desc' }], skip: paging.skip, take: paging.take }),
    ]);
    return toPage(rows.map(eventView), total, paging);
  }

  /** One event inside the caller's scope (404 outside it). `clearance.signoff` holders may read leaver events (SCR-30). */
  async load(id: string, principal: Principal): Promise<EventRow> {
    const canSign = principal.permissions.has(PeoplePerm.CLEARANCE_SIGNOFF);
    const scopeWhereClause =
      canSign && !principal.permissions.has(PeoplePerm.EMPLOYEES_READ)
        ? {}
        : (scopeWhere(requireScope(principal, PeoplePerm.EMPLOYEES_READ), principal.userId, { ownerIdField: 'userId', ownerRelation: 'user' }) as Prisma.EmployeeEventWhereInput);
    const row = await this.db.employeeEvent.findFirst({ where: { AND: [{ id }, scopeWhereClause] }, include: EVENT_INCLUDE });
    if (!row) throw ApiError.notFound('Employee event');
    return row;
  }

  async get(id: string, principal: Principal) {
    const row = await this.load(id, principal);
    const [lines, spawned, reassignments] = await Promise.all([
      this.db.clearanceLine.findMany({ where: { employeeEventId: id }, orderBy: { createdAt: 'asc' } }),
      this.requests.spawnedRequests(id),
      this.db.leaverReassignment.groupBy({ by: ['kind', 'status'], where: { employeeEventId: id }, _count: { _all: true } }),
    ]);
    return {
      ...eventView(row),
      clearanceLines: lines.map((l) => ({
        id: l.id,
        kind: l.kind,
        assetId: l.assetId,
        licenseSeatId: l.licenseSeatId,
        loanId: l.loanId,
        status: l.status,
        note: l.note,
        closedAt: l.closedAt?.toISOString() ?? null,
      })),
      requests: spawned.map((r) => ({
        ...r,
        estimatedValue: r.estimatedValue.toFixed(2),
        requestLinesByRequest: undefined,
        lines: r.requestLinesByRequest.map((x) => ({ ...x, quantity: Number(x.quantity) })),
      })),
      reassignments: reassignments.map((r) => ({ kind: r.kind, status: r.status, count: r._count._all })),
    };
  }

  // ---- previews -------------------------------------------------------------------------------------------------

  /** Vacant desks for the joiner form (FR-ASG-029): DESK locations that no active person uses. */
  async vacantDesks(q: VacantDesksQuery) {
    const rows = await this.db.$queryRaw<{ id: string; name: string; code: string | null; path: string; floor: string | null }[]>`
      WITH RECURSIVE sub AS (
        SELECT id FROM locations WHERE ${q.floorLocationId ?? null}::uuid IS NOT NULL AND id = ${q.floorLocationId ?? null}::uuid
        UNION ALL SELECT l.id FROM locations l JOIN sub ON l.parent_id = sub.id
      )
      SELECT d.id::text AS id, d.name, d.code, d.path, (SELECT p.name FROM locations p WHERE p.id = d.parent_id) AS floor
      FROM locations d
      WHERE d.type = 'DESK' AND d.archived_at IS NULL
        AND (${q.floorLocationId ?? null}::uuid IS NULL OR d.id IN (SELECT id FROM sub))
        AND (${q.q ?? null}::text IS NULL OR d.name ILIKE '%' || ${q.q ?? null}::text || '%' OR d.code ILIKE '%' || ${q.q ?? null}::text || '%')
        AND NOT EXISTS (SELECT 1 FROM users u WHERE u.desk_location_id = d.id AND u.status <> 'INACTIVE')
      ORDER BY d.path, d.name LIMIT 200`;
    return rows;
  }

  async joinerPreview(q: PreviewQuery) {
    const user = await this.userOrNotFound(q.userId);
    const kit = await this.kits.resolve({ kitId: q.kitId, departmentId: user.departmentId, userId: user.id, employmentType: user.employmentType });
    return { userId: user.id, employmentType: user.employmentType, kit, requestWillBePreApproved: kit.lines.length > 0 };
  }

  /** Mover review (BR-066, BR-067): which items stay with the desk, which stay with the person, kit differences, seats to revoke. */
  async moverPreview(q: PreviewQuery) {
    const user = await this.userOrNotFound(q.userId);
    const h = await this.holdings.openHoldings(user.id);
    const deskChanges = !!q.toDeskLocationId && q.toDeskLocationId !== user.deskLocationId && !!user.deskLocationId;
    const deskBound = h.assets.filter((a) => a.deskBound);
    const staying = h.assets.filter((a) => !a.deskBound);
    const toDept = q.toDepartmentId && q.toDepartmentId !== user.departmentId ? q.toDepartmentId : null;
    let kitDiff: { add: ResolvedKit['lines']; remove: ResolvedKit['lines'] } = { add: [], remove: [] };
    let newKit: ResolvedKit | null = null;
    if (toDept) {
      const oldKit = await this.kits.resolve({ departmentId: user.departmentId, userId: user.id, employmentType: user.employmentType });
      newKit = await this.kits.resolve({ departmentId: toDept, userId: user.id, employmentType: user.employmentType });
      kitDiff = this.kits.diff(oldKit, newKit);
    }
    const removeLicenses = new Set(kitDiff.remove.map((l) => l.softwareLicenseId).filter(Boolean));
    return {
      userId: user.id,
      deskBound: { staysWithDesk: deskChanges, items: deskBound },
      staysWithEmployee: staying,
      kitDiff,
      newKitId: newKit?.kitId ?? null,
      seatsToRevoke: h.seats.filter((s) => removeLicenses.has(s.licenseId)),
    };
  }

  // ---- create ---------------------------------------------------------------------------------------------------

  async create(body: CreateEventBody, principal: Principal): Promise<EventView> {
    const result = await this.prisma.runInTx(async () => {
      await this.db.$queryRaw`SELECT id FROM users WHERE id = ${body.userId}::uuid FOR UPDATE`;
      const user = await this.userOrNotFound(body.userId);
      if (user.status === 'INACTIVE') throw ApiError.businessRule('BR-055', 'The person is inactive', { field: 'userId' });
      const open = await this.db.employeeEvent.findFirst({ where: { userId: user.id, type: body.type, status: { in: [...OPEN_EVENT_STATUSES] } }, select: { id: true } });
      if (open) throw ApiError.conflict(`An open ${body.type} event already exists for this person`, { eventId: open.id });
      if (body.type === 'LEAVER' && user.id === principal.userId)
        throw ApiError.businessRule('BR-055', 'You cannot start a leaver event for your own account; ask another HR colleague', { field: 'userId' });
      if (body.type === 'JOINER') return this.createJoiner(body, user, principal);
      if (body.type === 'LEAVER') return this.createLeaver(body, user, principal);
      return this.createMover(body, user, principal);
    });
    return result;
  }

  private async userOrNotFound(id: string) {
    const u = await this.db.user.findUnique({ where: { id } });
    if (!u) throw ApiError.notFound('User');
    return u;
  }

  private async assertLocation(id: string, type: 'FLOOR' | 'DESK', field: string): Promise<void> {
    const l = await this.db.location.findUnique({ where: { id }, select: { type: true, archivedAt: true } });
    if (!l) throw ApiError.validation([{ field, message: 'location does not exist' }]);
    if (l.type !== type) throw ApiError.validation([{ field, message: `location must be of type ${type}` }]);
    if (l.archivedAt) throw ApiError.validation([{ field, message: 'location is archived' }]);
  }

  private async assertDeskVacant(deskId: string, userId: string): Promise<void> {
    const taken = await this.db.user.findFirst({ where: { deskLocationId: deskId, status: { not: 'INACTIVE' }, id: { not: userId } }, select: { id: true } });
    if (taken) throw ApiError.conflict('The desk is already used by someone else', { field: 'toDeskLocationId' });
  }

  private async createJoiner(body: CreateEventBody, user: Awaited<ReturnType<EmployeeEventsService['userOrNotFound']>>, principal: Principal): Promise<EventView> {
    if (!body.toFloorLocationId) throw ApiError.validation([{ field: 'toFloorLocationId', message: 'floor is required for a joiner' }]);
    await this.assertLocation(body.toFloorLocationId, 'FLOOR', 'toFloorLocationId');
    if (body.toDeskLocationId) {
      await this.assertLocation(body.toDeskLocationId, 'DESK', 'toDeskLocationId');
      await this.assertDeskVacant(body.toDeskLocationId, user.id);
    }
    const now = this.clock.now();
    const kit = await this.kits.resolve({ kitId: body.kitId, departmentId: user.departmentId, userId: user.id, employmentType: user.employmentType });
    const event = await this.db.employeeEvent.create({
      data: {
        type: 'JOINER',
        userId: user.id,
        effectiveDate: toDate(body.effectiveDate) as Date,
        createdById: principal.userId,
        toDepartmentId: user.departmentId,
        toFloorLocationId: body.toFloorLocationId,
        toDeskLocationId: body.toDeskLocationId ?? null,
        fromFloorLocationId: user.floorLocationId,
        kitId: kit.kitId,
        note: body.note ?? null,
      },
      include: EVENT_INCLUDE,
    });
    // HR-07: a person who already started keeps the original start date; only a not-yet-started person gets the new one.
    const effective = toDate(body.effectiveDate) as Date;
    const alreadyStarted = user.joinedAt.getTime() < new Date(now.toISOString().slice(0, 10)).getTime();
    await this.db.user.update({
      where: { id: user.id },
      data: { ...(alreadyStarted ? {} : { joinedAt: effective }), floorLocationId: body.toFloorLocationId, deskLocationId: body.toDeskLocationId ?? null },
    });
    let request: { id: string; number: number } | null = null;
    if (kit.lines.length > 0) {
      request = await this.requests.createPreApprovedKitRequest({
        eventId: event.id,
        userId: user.id,
        createdById: principal.userId,
        reason: `Joiner kit for ${user.name}: ${kit.kitName ?? 'kit'}`,
        lines: this.kits.toRequestLines(kit.lines),
        now,
      });
    }
    await this.audit.record({
      action: AuditAction.EMPLOYEE_JOINER,
      entityType: 'employee_event',
      entityId: event.id,
      before: { userId: user.id, floorLocationId: user.floorLocationId, deskLocationId: user.deskLocationId, joinedAt: dateOnly(user.joinedAt) },
      after: {
        type: 'JOINER',
        status: 'PLANNED',
        userId: user.id,
        effectiveDate: body.effectiveDate,
        kitId: kit.kitId,
        floorLocationId: body.toFloorLocationId,
        deskLocationId: body.toDeskLocationId ?? null,
        requestId: request?.id ?? null,
        requestNumber: request?.number ?? null,
        kitLines: kit.lines.length,
      },
    });
    await this.people.notify([principal.userId], 'JOINER_UPCOMING', 'Joiner planned', `${user.name} starts on ${body.effectiveDate}`, `${event.id}`, `/employees/${user.id}`, {
      type: 'employee_event',
      id: event.id,
    });
    return eventView(event);
  }

  private async createLeaver(body: CreateEventBody, user: Awaited<ReturnType<EmployeeEventsService['userOrNotFound']>>, principal: Principal): Promise<EventView> {
    if (body.effectiveDate < (dateOnly(user.joinedAt) as string)) throw ApiError.validation([{ field: 'effectiveDate', message: 'last working day cannot be before the joined date' }]);
    return this.openLeaver(user.id, body.effectiveDate, { createdById: principal.userId, note: body.note ?? null });
  }

  /**
   * Opens a LEAVER event: NOTICE status, return request, clearance lines for everything held, a LeaverReassignment per
   * responsibility, and the notices (BR-055, 4.5.10). Also called by the contract-expiry job with `createdById` null.
   */
  async openLeaver(userId: string, lastWorkingDay: string, o: { createdById: string | null; note?: string | null; jobCreated?: boolean }): Promise<EventView> {
    const user = await this.userOrNotFound(userId);
    const now = this.clock.now();
    const actorId = o.createdById ?? user.id;
    const h = await this.holdings.openHoldings(userId);
    const event = await this.db.employeeEvent.create({
      data: {
        type: 'LEAVER',
        userId,
        effectiveDate: toDate(lastWorkingDay) as Date,
        createdById: o.createdById,
        fromDepartmentId: user.departmentId,
        fromManagerId: user.managerId,
        note: o.note ?? null,
      },
      include: EVENT_INCLUDE,
    });
    await this.db.user.update({ where: { id: userId }, data: { status: 'NOTICE', leftAt: toDate(lastWorkingDay) } });

    // Return request and clearance lines: one per asset, loan and seat (FR-ASG-031, AC-06).
    const reqLines = [...h.assets.map((a) => ({ assetId: a.assetId })), ...h.loans.map((l) => ({ assetId: l.assetId })), ...h.seats.map((s) => ({ softwareLicenseId: s.licenseId }))];
    const request = reqLines.length
      ? await this.requests.createReturnRequest({
          eventId: event.id,
          userId,
          createdById: actorId,
          reason: `Return of everything held by ${user.name} (leaver, last working day ${lastWorkingDay})`,
          lines: reqLines,
          now,
        })
      : null;
    let repairClosed = 0;
    for (const a of h.assets) {
      const inRepair = a.status === 'IN_REPAIR';
      await this.db.clearanceLine.create({
        data: {
          employeeEventId: event.id,
          kind: 'ASSET',
          assetId: a.assetId,
          status: inRepair ? 'RETURNED' : 'OPEN',
          closedAt: inRepair ? now : null,
          closedById: inRepair ? actorId : null,
          note: inRepair ? 'Asset is in open repair and held by the company: counts as closed (BR-057)' : null,
        },
      });
      if (inRepair) {
        await this.holdings.returnAssignment(a.assignmentId, { damaged: false, byUserId: actorId, now, reason: 'Leaver clearance: asset in open repair counts as returned (BR-057)' });
        await this.requests.setReturnLineStatus(event.id, { assetId: a.assetId }, 'RETURNED', 'Open repair counts as closed (BR-057)');
        await this.audit.record({
          action: AuditAction.ASSIGNMENT_RETURN,
          entityType: 'asset',
          entityId: a.assetId,
          before: { holderId: userId },
          after: { holderId: null, source: 'clearance', eventId: event.id, note: 'in repair, BR-057' },
        });
        repairClosed += 1;
      }
    }
    for (const s of h.seats) await this.db.clearanceLine.create({ data: { employeeEventId: event.id, kind: 'LICENSE_SEAT', licenseSeatId: s.seatId } });
    for (const l of h.loans) await this.db.clearanceLine.create({ data: { employeeEventId: event.id, kind: 'LOAN', loanId: l.loanId, assetId: l.assetId } });

    // Departure items (FR-ASG-045, FR-ASG-046).
    const live = await this.people.liveItems(userId);
    const rows: Prisma.LeaverReassignmentCreateManyInput[] = [
      ...live.reports.map((r) => ({ kind: 'DIRECT_REPORT_MANAGER' as const, entityType: 'user', entityId: r.id })),
      ...live.departments.map((d) => ({ kind: 'DEPARTMENT_HEAD' as const, entityType: 'department', entityId: d.id })),
      ...live.tickets.map((t) => ({ kind: 'TICKET_ASSIGNEE' as const, entityType: 'maintenance_ticket', entityId: t.id })),
      ...live.licenses.map((l) => ({ kind: 'LICENSE_OWNER' as const, entityType: 'software_license', entityId: l.id })),
      ...live.stockContacts.map((s) => ({ kind: 'STOCK_CONTACT' as const, entityType: 'stock_location', entityId: s.id })),
      ...live.approvals.map((a) => ({ kind: 'APPROVAL_STEP' as const, entityType: 'approval', entityId: a.id })),
      ...live.requests.map((r) => ({ kind: 'OPEN_REQUEST' as const, entityType: 'request', entityId: r.id })),
      ...live.reservations.map((r) => ({ kind: 'RESERVATION' as const, entityType: 'loan_reservation', entityId: r.id })),
    ].map((r) => ({ ...r, employeeEventId: event.id, fromUserId: userId }));
    if (rows.length) await this.db.leaverReassignment.createMany({ data: rows, skipDuplicates: true });

    await this.audit.record({
      action: AuditAction.EMPLOYEE_LEAVER,
      entityType: 'employee_event',
      entityId: event.id,
      before: { status: user.status, leftAt: dateOnly(user.leftAt) },
      after: {
        type: 'LEAVER',
        status: 'PLANNED',
        userId,
        userStatus: 'NOTICE',
        lastWorkingDay,
        returnRequestId: request?.id ?? null,
        returnRequestNumber: request?.number ?? null,
        clearanceLines: reqLines.length,
        closedForOpenRepair: repairClosed,
        reassignments: rows.length,
        createdByJob: o.jobCreated ?? false,
      },
    });
    const [itAdmin, hr] = await Promise.all([this.people.userIdsWithRoles([ROLE_IT, ROLE_ADMIN]), this.people.userIdsWithRoles([ROLE_HR])]);
    await this.people.notify(
      [...itAdmin, ...hr],
      'CLEARANCE_PENDING',
      'Clearance needed',
      `${user.name} leaves on ${lastWorkingDay}: ${reqLines.length} item(s) to clear`,
      `${event.id}`,
      `/clearances/${event.id}`,
      { type: 'employee_event', id: event.id },
    );
    await this.people.notify(
      hr,
      'REASSIGNMENT_NEEDED',
      "Hand over the leaver's responsibilities",
      `${user.name}: ${rows.length} item(s) to reassign`,
      `${event.id}`,
      `/employees/${userId}/leaver/reassign`,
      { type: 'employee_event', id: event.id },
    );
    return eventView({ ...event, status: 'PLANNED' });
  }

  private async createMover(body: CreateEventBody, user: Awaited<ReturnType<EmployeeEventsService['userOrNotFound']>>, principal: Principal): Promise<EventView> {
    const toDept = body.toDepartmentId && body.toDepartmentId !== user.departmentId ? body.toDepartmentId : null;
    const toManager = body.toManagerId && body.toManagerId !== user.managerId ? body.toManagerId : null;
    const toFloor = body.toFloorLocationId && body.toFloorLocationId !== user.floorLocationId ? body.toFloorLocationId : null;
    const toDesk = body.toDeskLocationId && body.toDeskLocationId !== user.deskLocationId ? body.toDeskLocationId : null;
    if (!toDept && !toManager && !toFloor && !toDesk) throw ApiError.businessRule('BR-065', 'A mover event must change the department, manager, floor or desk');
    if (toDept) {
      const d = await this.db.department.findUnique({ where: { id: toDept }, select: { archivedAt: true } });
      if (!d || d.archivedAt) throw ApiError.validation([{ field: 'toDepartmentId', message: 'department does not exist or is archived' }]);
    }
    if (toManager) {
      await this.people.requireActive(toManager, 'toManagerId');
      await this.people.assertNoCycle(user.id, toManager);
    }
    if (toFloor) await this.assertLocation(toFloor, 'FLOOR', 'toFloorLocationId');
    if (toDesk) {
      await this.assertLocation(toDesk, 'DESK', 'toDeskLocationId');
      await this.assertDeskVacant(toDesk, user.id);
    }
    const event = await this.db.employeeEvent.create({
      data: {
        type: 'MOVER',
        userId: user.id,
        effectiveDate: toDate(body.effectiveDate) as Date,
        createdById: principal.userId,
        fromDepartmentId: user.departmentId,
        toDepartmentId: toDept,
        fromManagerId: user.managerId,
        toManagerId: toManager,
        fromFloorLocationId: user.floorLocationId,
        toFloorLocationId: toFloor,
        toDeskLocationId: toDesk,
        note: body.note ?? null,
      },
      include: EVENT_INCLUDE,
    });
    await this.audit.record({
      action: AuditAction.EMPLOYEE_MOVER,
      entityType: 'employee_event',
      entityId: event.id,
      after: {
        type: 'MOVER',
        status: 'PLANNED',
        userId: user.id,
        effectiveDate: body.effectiveDate,
        toDepartmentId: toDept,
        toManagerId: toManager,
        toFloorLocationId: toFloor,
        toDeskLocationId: toDesk,
      },
    });
    if (body.effectiveDate <= (await this.today())) {
      await this.applyMover(event.id, { actorId: principal.userId });
      return eventView(await this.db.employeeEvent.findUniqueOrThrow({ where: { id: event.id }, include: EVENT_INCLUDE }));
    }
    return eventView(event);
  }

  // ---- mover application (on the effective date) ---------------------------------------------------------------------------

  /**
   * Applies a MOVER event (FR-ASG-037 to 041, BR-067 to BR-073): switches manager, department, floor and desk, keeps
   * desk-bound items with the old desk, raises the kit difference requests, lists the seats to revoke, and moves the
   * license seat cost to the new department. Pending Approval rows are not touched (FR-ASG-041).
   */
  async applyMover(eventId: string, o: { actorId: string | null }): Promise<void> {
    await this.prisma.runInTx(async () => {
      const e = await this.db.employeeEvent.findUniqueOrThrow({ where: { id: eventId } });
      if (e.type !== 'MOVER' || e.status !== 'PLANNED') return;
      const user = await this.userOrNotFound(e.userId);
      const now = this.clock.now();
      const actorId = o.actorId ?? e.createdById ?? user.id;
      const warnings: string[] = [];
      const data: Prisma.UserUncheckedUpdateInput = {};
      let moved: { assetId: string; tag: string }[] = [];

      if (e.toManagerId) {
        const m = await this.db.user.findUnique({ where: { id: e.toManagerId }, select: { status: true } });
        if (!m || m.status === 'INACTIVE') warnings.push('The new manager is not active on the effective date: the old manager stays until HR fixes it (BR-073)');
        else {
          try {
            await this.people.assertNoCycle(user.id, e.toManagerId);
            data.managerId = e.toManagerId;
          } catch {
            warnings.push('The new manager would create a reporting cycle: the old manager stays (BR-073)');
          }
        }
      }
      if (e.toFloorLocationId) data.floorLocationId = e.toFloorLocationId;
      if (e.toDeskLocationId) {
        const taken = await this.db.user.findFirst({ where: { deskLocationId: e.toDeskLocationId, status: { not: 'INACTIVE' }, id: { not: user.id } }, select: { id: true } });
        if (taken) warnings.push('The new desk is used by someone else: the desk was not changed');
        else {
          if (user.deskLocationId)
            moved = await this.holdings.moveDeskBoundToDesk(user.id, user.deskLocationId, { byUserId: actorId, now, reason: `Mover: desk-bound items stay with the old desk (BR-067), event ${e.id}` });
          data.deskLocationId = e.toDeskLocationId;
        }
      }
      let kitId: string | null = null;
      let addRequest: { id: string; number: number } | null = null;
      let seatLines = 0;
      if (e.toDepartmentId) {
        data.departmentId = e.toDepartmentId;
        const oldKit = await this.kits.resolve({ departmentId: e.fromDepartmentId, userId: user.id, employmentType: user.employmentType });
        const newKit = await this.kits.resolve({ departmentId: e.toDepartmentId, userId: user.id, employmentType: user.employmentType });
        kitId = newKit.kitId;
        const diff = this.kits.diff(oldKit, newKit);
        if (diff.add.length) {
          addRequest = await this.requests.createPreApprovedKitRequest({
            eventId: e.id,
            userId: user.id,
            createdById: actorId,
            reason: `Mover kit difference for ${user.name}: ${newKit.kitName ?? 'new kit'}`,
            lines: this.kits.toRequestLines(diff.add),
            now,
          });
        }
        const drop = new Set(diff.remove.map((l) => l.softwareLicenseId).filter((x): x is string => !!x));
        if (drop.size) {
          const h = await this.holdings.openHoldings(user.id);
          for (const s of h.seats.filter((x) => drop.has(x.licenseId))) {
            await this.db.clearanceLine.create({ data: { employeeEventId: e.id, kind: 'LICENSE_SEAT', licenseSeatId: s.seatId, note: 'Seat of the old kit: revoke (BR-069)' } });
            seatLines += 1;
          }
        }
        // BR-071: a person's seats cost the department the person belongs to, so switching the user's department above moves the
        // cost from the effective date and never backdates it (reports use the department valid on the report date).
      }
      if (Object.keys(data).length) await this.db.user.update({ where: { id: user.id }, data });
      for (const m of moved) {
        await this.audit.record({
          action: AuditAction.ASSIGNMENT_TRANSFER,
          entityType: 'asset',
          entityId: m.assetId,
          reason: `Mover: ${m.tag} is desk-bound and stays with the old desk (BR-067)`,
          before: { holderId: user.id },
          after: { holderId: null, locationId: user.deskLocationId, eventId: e.id },
        });
      }
      const openLines = await this.db.clearanceLine.count({ where: { employeeEventId: e.id, status: 'OPEN' } });
      const spawnedDone = await this.requests.spawnedAllClosed(e.id);
      const done = openLines === 0 && spawnedDone;
      await this.db.employeeEvent.update({ where: { id: e.id }, data: { status: done ? 'COMPLETED' : 'IN_PROGRESS', appliedAt: now, completedAt: done ? now : null, kitId } });
      await this.audit.record({
        action: AuditAction.EMPLOYEE_MOVER,
        entityType: 'employee_event',
        entityId: e.id,
        before: { status: 'PLANNED', departmentId: user.departmentId, managerId: user.managerId, floorLocationId: user.floorLocationId, deskLocationId: user.deskLocationId },
        after: {
          status: done ? 'COMPLETED' : 'IN_PROGRESS',
          applied: true,
          departmentId: data.departmentId ?? user.departmentId,
          managerId: data.managerId ?? user.managerId,
          floorLocationId: data.floorLocationId ?? user.floorLocationId,
          deskLocationId: data.deskLocationId ?? user.deskLocationId,
          deskBoundMoved: moved.map((m) => m.tag),
          kitRequestId: addRequest?.id ?? null,
          seatLines,
          warnings,
        },
      });
      await this.people.notify([user.id], 'MOVER_APPLIED', 'Your move is applied', `Your department, manager or desk changed on ${dateOnly(e.effectiveDate)}`, `${e.id}`, `/employees/${user.id}`, {
        type: 'employee_event',
        id: e.id,
      });
    });
  }

  // ---- progress of joiner and mover events -----------------------------------------------------------------------------------

  /** Moves an IN_PROGRESS joiner or mover to COMPLETED when its spawned requests and seat lines are closed (4.5.10). */
  async refreshCompletion(eventId: string): Promise<boolean> {
    return this.prisma.runInTx(async () => {
      const e = await this.db.employeeEvent.findUnique({ where: { id: eventId } });
      if (!e || e.status !== 'IN_PROGRESS' || e.type === 'LEAVER') return false;
      const open = await this.db.clearanceLine.count({ where: { employeeEventId: e.id, status: 'OPEN' } });
      if (open > 0 || !(await this.requests.spawnedAllClosed(e.id))) return false;
      const now = this.clock.now();
      await this.db.employeeEvent.update({ where: { id: e.id }, data: { status: 'COMPLETED', completedAt: now } });
      await this.audit.record({
        action: e.type === 'JOINER' ? AuditAction.EMPLOYEE_JOINER : AuditAction.EMPLOYEE_MOVER,
        entityType: 'employee_event',
        entityId: e.id,
        before: { status: 'IN_PROGRESS' },
        after: { status: 'COMPLETED' },
      });
      return true;
    });
  }

  // ---- cancel -----------------------------------------------------------------------------------------------------------------

  async cancel(id: string, reason: string, principal: Principal): Promise<EventView> {
    return this.prisma.runInTx(async () => {
      const e = await this.db.employeeEvent.findUnique({ where: { id }, include: EVENT_INCLUDE });
      if (!e) throw ApiError.notFound('Employee event');
      const stuck = !ALLOWED_FROM_OPEN.includes(e.status) || (e.type === 'MOVER' && !!e.appliedAt);
      if (stuck)
        throw new ApiError('INVALID_TRANSITION', `An event in status ${e.status} cannot be cancelled`, {
          from: e.status,
          to: 'CANCELLED',
          allowed: e.type === 'MOVER' && e.appliedAt ? [] : ALLOWED_FROM_OPEN,
        });
      const now = this.clock.now();
      const cancelled = await this.requests.cancelSpawnedRequests(id, `Event cancelled: ${reason}`, principal.userId, now);
      let restored = false;
      if (e.type === 'LEAVER') {
        await this.db.leaverReassignment.updateMany({ where: { employeeEventId: id, status: 'OPEN' }, data: { status: 'NOT_NEEDED', note: 'Event cancelled' } });
        const user = await this.db.user.findUniqueOrThrow({ where: { id: e.userId } });
        if (user.status === 'NOTICE') {
          await this.db.user.update({ where: { id: user.id }, data: { status: 'ACTIVE', leftAt: null } });
          restored = true;
        }
      }
      if (e.type === 'JOINER') {
        // HR-07: undo the floor and desk written when the joiner event was created.
        const user = await this.db.user.findUniqueOrThrow({ where: { id: e.userId } });
        await this.db.user.update({
          where: { id: user.id },
          data: { floorLocationId: e.fromFloorLocationId ?? user.floorLocationId, deskLocationId: user.deskLocationId === e.toDeskLocationId ? null : user.deskLocationId },
        });
      }
      await this.db.employeeEvent.update({ where: { id }, data: { status: 'CANCELLED' } });
      await this.audit.record({
        action: e.type === 'JOINER' ? AuditAction.EMPLOYEE_JOINER : e.type === 'LEAVER' ? AuditAction.EMPLOYEE_LEAVER : AuditAction.EMPLOYEE_MOVER,
        entityType: 'employee_event',
        entityId: id,
        reason,
        before: { status: e.status },
        after: { status: 'CANCELLED', cancelledRequests: cancelled.map((r) => r.number), userStatusRestored: restored },
      });
      return eventView({ ...e, status: 'CANCELLED' });
    });
  }

  /** Events that are due on `today` (YYYY-MM-DD). Used by the daily job. */
  dueEvents(today: string): Promise<EmployeeEvent[]> {
    return this.db.employeeEvent.findMany({ where: { status: 'PLANNED', effectiveDate: { lte: toDate(today) as Date } }, orderBy: { effectiveDate: 'asc' } });
  }
}
