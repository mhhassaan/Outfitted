import { Injectable } from '@nestjs/common';
import { AuditAction } from '../audit/audit-actions';
import { AuditService } from '../audit/audit.service';
import { ApiError } from '../common/api-error';
import { ClockService } from '../common/clock.service';
import { Principal } from '../common/permissions';
import { PrismaService } from '../prisma/prisma.service';
import { DepartureReassignBody } from './employees.dto';
import { HoldingsPort } from './holdings.port';
import { LiveItems, PeopleQueries, countBlocking } from './people-queries';
import { PeoplePerm } from './people-permissions';
import { RequestsAdapter } from './requests.adapter';

type Kind = 'DIRECT_REPORT_MANAGER' | 'DEPARTMENT_HEAD' | 'TICKET_ASSIGNEE' | 'LICENSE_OWNER' | 'STOCK_CONTACT' | 'APPROVAL_STEP' | 'OPEN_REQUEST' | 'RESERVATION';

export interface DepartureChecklist {
  eventId: string;
  userId: string;
  open: number;
  reports: { userId: string; name: string; status: string; replacement: { userId: string; name: string } | null; suggested: { userId: string; name: string } | null }[];
  departmentsHeaded: { departmentId: string; name: string; replacement: { userId: string | null; name: string | null } | null }[];
  tickets: { ticketId: string; number: number; title: string; assetTag: string; replacement: { userId: string; name: string } | null }[];
  licenses: { licenseId: string; name: string; replacement: { userId: string; name: string } | null }[];
  stockContacts: { stockLocationId: string; name: string; replacement: { userId: string; name: string } | null }[];
  openRequests: { requestId: string; number: number; kind: string; status: string; action: string }[];
  reservations: { reservationId: string; model: string; status: string; action: string }[];
  pendingApprovals: { approvalId: string; subjectType: string; subjectId: string; stepOrder: number; replacement: { userId: string; name: string } | null }[];
  delegations: { delegationId: string }[];
  /** Items already handed over, per kind. */
  resolved: Record<string, number>;
}

/**
 * Departure checklist and reassignment of a leaver's responsibilities (FR-ASG-045 to 047). The checklist is computed
 * from what is still attached to the leaver, so it also holds when a manager or department head is deactivated outside
 * a leaver event.
 */
@Injectable()
export class DepartureService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly clock: ClockService,
    private readonly people: PeopleQueries,
    private readonly holdings: HoldingsPort,
    private readonly requests: RequestsAdapter,
  ) {}

  private get db() {
    return this.prisma.client;
  }

  private async leaverEvent(eventId: string) {
    const e = await this.db.employeeEvent.findUnique({ where: { id: eventId }, include: { user: { select: { id: true, name: true, managerId: true, status: true } } } });
    if (!e || e.type !== 'LEAVER') throw ApiError.notFound('Leaver event');
    return e;
  }

  async checklist(eventId: string): Promise<DepartureChecklist> {
    const e = await this.leaverEvent(eventId);
    const live = await this.people.liveItems(e.userId);
    const rows = await this.db.leaverReassignment.findMany({ where: { employeeEventId: eventId } });
    const names = new Map(
      (await this.db.user.findMany({ where: { id: { in: rows.map((r) => r.toUserId).filter((x): x is string => !!x) } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]),
    );
    const rep = (kind: Kind, entityId: string) => {
      const r = rows.find((x) => x.kind === kind && x.entityId === entityId);
      return r?.toUserId ? { userId: r.toUserId, name: names.get(r.toUserId) ?? '' } : null;
    };
    const manager = e.user.managerId ? await this.db.user.findUnique({ where: { id: e.user.managerId }, select: { id: true, name: true, status: true } }) : null;
    const suggested = manager && manager.status !== 'INACTIVE' ? { userId: manager.id, name: manager.name } : null;
    const resolved: Record<string, number> = {};
    for (const r of rows) if (r.status !== 'OPEN') resolved[r.kind] = (resolved[r.kind] ?? 0) + 1;
    return {
      eventId,
      userId: e.userId,
      open: countBlocking(live),
      reports: live.reports.map((r) => ({ userId: r.id, name: r.name, status: r.status, replacement: rep('DIRECT_REPORT_MANAGER', r.id), suggested })),
      departmentsHeaded: live.departments.map((d) => ({ departmentId: d.id, name: d.name, replacement: null })),
      tickets: live.tickets.map((t) => ({ ticketId: t.id, number: t.number, title: t.title, assetTag: t.assetTag, replacement: rep('TICKET_ASSIGNEE', t.id) })),
      licenses: live.licenses.map((l) => ({ licenseId: l.id, name: l.name, replacement: rep('LICENSE_OWNER', l.id) })),
      stockContacts: live.stockContacts.map((s) => ({ stockLocationId: s.id, name: s.name, replacement: rep('STOCK_CONTACT', s.id) })),
      openRequests: live.requests.map((r) => ({ requestId: r.id, number: r.number, kind: r.kind, status: r.status, action: 'Cancelled with the reason "leaver" when the checklist is applied' })),
      reservations: live.reservations.map((r) => ({ reservationId: r.id, model: r.model, status: r.status, action: 'Cancelled and offered to the next in the queue' })),
      pendingApprovals: live.approvals.map((a) => ({ approvalId: a.id, subjectType: a.subjectType, subjectId: a.subjectId, stepOrder: a.stepOrder, replacement: rep('APPROVAL_STEP', a.id) })),
      delegations: live.delegations.map((d) => ({ delegationId: d.id })),
      resolved,
    };
  }

  /** 409 DEPARTURE_OPEN with the open items, for the clearance and for deactivation outside a leaver event (FR-ASG-047). */
  assertNothingOpen(userId: string, live: LiveItems): void {
    if (countBlocking(live) === 0) return;
    const { delegations: _d, ...open } = live;
    void _d;
    throw new ApiError('DEPARTURE_OPEN', 'The departure checklist is not finished', { userId, open: Object.fromEntries(Object.entries(open).filter(([, v]) => v.length)) }).withDenied({
      action: 'employee.departure',
      entityType: 'user',
      entityId: userId,
      input: { counts: Object.fromEntries(Object.entries(open).map(([k, v]) => [k, v.length])) },
    });
  }

  /** Used by user deactivation: the same checklist applies to a manager or department head leaving outside a leaver event. */
  async assertDeactivationAllowed(userId: string): Promise<void> {
    this.assertNothingOpen(userId, await this.people.liveItems(userId));
  }

  // ---- reassign ------------------------------------------------------------------------------------------------------------

  async reassign(eventId: string, body: DepartureReassignBody, principal: Principal): Promise<{ resolved: Record<string, number>; remaining: number; checklist: DepartureChecklist }> {
    await this.prisma.runInTx(async () => {
      const e = await this.leaverEvent(eventId);
      if (!['PLANNED', 'IN_PROGRESS'].includes(e.status)) throw new ApiError('INVALID_TRANSITION', `The event is ${e.status}`, { from: e.status, to: e.status, allowed: ['PLANNED', 'IN_PROGRESS'] });
      const leaverId = e.userId;
      const now = this.clock.now();
      const live = await this.people.liveItems(leaverId);
      const correlationId = e.id;
      const who = e.user.name;
      const notifyTo = new Set<string>();

      const newOwner = async (userId: string, field: string) => {
        if (userId === leaverId) throw ApiError.conflict('The new owner cannot be the leaver', { field });
        await this.people.requireActive(userId, field);
        return userId;
      };
      const markDone = async (kind: Kind, entityType: string, entityId: string, toUserId: string | null, note?: string) => {
        await this.db.leaverReassignment.upsert({
          where: { employeeEventId_kind_entityType_entityId: { employeeEventId: eventId, kind, entityType, entityId } },
          create: { employeeEventId: eventId, kind, entityType, entityId, fromUserId: leaverId, toUserId, status: 'DONE', doneById: principal.userId, doneAt: now, note: note?.slice(0, 500) },
          update: { toUserId, status: 'DONE', doneById: principal.userId, doneAt: now, note: note?.slice(0, 500) },
        });
      };
      const owns = (list: { id: string }[], id: string, field: string) => {
        if (!list.some((x) => x.id === id)) throw ApiError.businessRule('BR-045', 'The item is not assigned to the leaver', { field, id });
      };

      // 1. Direct reports (default: the leaver's own manager).
      const reports = [...(body.reports ?? [])];
      if (body.reportsToLeaversManager) {
        if (!e.user.managerId) throw ApiError.businessRule('BR-045', 'The leaver has no manager to take the reports', { field: 'reportsToLeaversManager' });
        for (const r of live.reports) if (!reports.some((x) => x.userId === r.id)) reports.push({ userId: r.id, newManagerId: e.user.managerId });
      }
      for (const r of reports) {
        owns(live.reports, r.userId, 'reports.userId');
        await newOwner(r.newManagerId, 'reports.newManagerId');
        await this.people.assertNoCycle(r.userId, r.newManagerId);
        await this.db.user.update({ where: { id: r.userId }, data: { managerId: r.newManagerId } });
        await markDone('DIRECT_REPORT_MANAGER', 'user', r.userId, r.newManagerId);
        await this.audit.record({
          action: AuditAction.EMPLOYEE_REASSIGN_REPORT,
          entityType: 'user',
          entityId: r.userId,
          correlationId,
          reason: `Leaver ${who}: report moves to a new manager`,
          before: { managerId: leaverId },
          after: { managerId: r.newManagerId, eventId },
        });
        notifyTo.add(r.newManagerId);
      }
      // 2. Departments headed.
      for (const d of body.departments ?? []) {
        owns(live.departments, d.departmentId, 'departments.departmentId');
        if (d.newHeadId) await newOwner(d.newHeadId, 'departments.newHeadId');
        else if (!d.reason) throw ApiError.validation([{ field: 'departments.reason', message: 'a reason (10 to 1,000 characters) is required when the department gets no head' }]);
        await this.db.department.update({ where: { id: d.departmentId }, data: { headId: d.newHeadId } });
        await markDone('DEPARTMENT_HEAD', 'department', d.departmentId, d.newHeadId, d.reason);
        await this.audit.record({
          action: AuditAction.EMPLOYEE_REASSIGN_HEAD,
          entityType: 'department',
          entityId: d.departmentId,
          correlationId,
          reason: d.reason ?? `Leaver ${who}: department head replaced`,
          before: { headId: leaverId },
          after: { headId: d.newHeadId, eventId },
        });
        if (d.newHeadId) notifyTo.add(d.newHeadId);
      }
      // 3. Tickets go to an IT user.
      for (const t of body.tickets ?? []) {
        owns(live.tickets, t.ticketId, 'tickets.ticketId');
        await newOwner(t.assigneeId, 'tickets.assigneeId');
        if (!(await this.people.holdsPermission(t.assigneeId, PeoplePerm.TICKETS_MANAGE)))
          throw ApiError.conflict('The new assignee must be an IT user (tickets.manage)', { field: 'tickets.assigneeId', userId: t.assigneeId });
        await this.holdings.reassignTicket(t.ticketId, t.assigneeId);
        await markDone('TICKET_ASSIGNEE', 'maintenance_ticket', t.ticketId, t.assigneeId);
        await this.audit.record({
          action: AuditAction.EMPLOYEE_REASSIGN_TICKET,
          entityType: 'maintenance_ticket',
          entityId: t.ticketId,
          correlationId,
          reason: `Leaver ${who}: ticket reassigned`,
          before: { assigneeId: leaverId },
          after: { assigneeId: t.assigneeId, eventId },
        });
        notifyTo.add(t.assigneeId);
      }
      // 4. License owners and stock contacts (not in the catalogue by name: recorded as updates of those records).
      for (const l of body.licenses ?? []) {
        owns(live.licenses, l.licenseId, 'licenses.licenseId');
        await newOwner(l.newOwnerId, 'licenses.newOwnerId');
        await this.holdings.setLicenseOwner(l.licenseId, l.newOwnerId);
        await markDone('LICENSE_OWNER', 'software_license', l.licenseId, l.newOwnerId);
        await this.audit.record({
          action: AuditAction.LICENSE_UPDATE,
          entityType: 'software_license',
          entityId: l.licenseId,
          correlationId,
          before: { ownerId: leaverId },
          after: { ownerId: l.newOwnerId, eventId, reason: 'leaver' },
        });
        notifyTo.add(l.newOwnerId);
      }
      for (const s of body.stockContacts ?? []) {
        owns(live.stockContacts, s.stockLocationId, 'stockContacts.stockLocationId');
        await newOwner(s.newContactId, 'stockContacts.newContactId');
        await this.holdings.setStockContact(s.stockLocationId, s.newContactId);
        await markDone('STOCK_CONTACT', 'stock_location', s.stockLocationId, s.newContactId);
        await this.audit.record({
          action: AuditAction.MASTER_UPDATE,
          entityType: 'stock_location',
          entityId: s.stockLocationId,
          correlationId,
          before: { responsiblePersonId: leaverId },
          after: { responsiblePersonId: s.newContactId, eventId, reason: 'leaver' },
        });
        notifyTo.add(s.newContactId);
      }
      // 5. Pending and escalated approval steps (BR-014).
      if (body.approvalsTo) {
        await newOwner(body.approvalsTo, 'approvalsTo');
        if (!(await this.people.holdsPermission(body.approvalsTo, PeoplePerm.REQUESTS_APPROVE)))
          throw ApiError.conflict('The new approver must be able to approve (requests.approve)', { field: 'approvalsTo', userId: body.approvalsTo });
        for (const a of live.approvals) {
          await this.requests.reassignApproval(a.id, body.approvalsTo);
          await markDone('APPROVAL_STEP', 'approval', a.id, body.approvalsTo);
          await this.audit.record({
            action: AuditAction.EMPLOYEE_REASSIGN_APPROVAL,
            entityType: 'approval',
            entityId: a.id,
            correlationId,
            reason: `Leaver ${who}: approval step moves to a new approver`,
            before: { approverId: leaverId },
            after: { approverId: body.approvalsTo, eventId },
          });
        }
        if (live.approvals.length) notifyTo.add(body.approvalsTo);
      }
      // 6. Automatic: open requests are cancelled ("leaver"), reservations cancelled, delegations ended (FR-ASG-046).
      for (const r of live.requests) {
        await this.requests.cancelRequest(r.id, 'leaver', principal.userId, now);
        await markDone('OPEN_REQUEST', 'request', r.id, null, 'leaver');
        await this.audit.record({
          action: AuditAction.EMPLOYEE_REASSIGN_REQUEST,
          entityType: 'request',
          entityId: r.id,
          correlationId,
          reason: `Leaver ${who}: request #${r.number} cancelled`,
          before: { status: r.status },
          after: { status: 'CANCELLED', cancelReason: 'leaver', eventId },
        });
      }
      for (const r of live.reservations) {
        await this.holdings.cancelReservation(r.id);
        await markDone('RESERVATION', 'loan_reservation', r.id, null, 'cancelled');
        await this.audit.record({
          action: AuditAction.EMPLOYEE_REASSIGN_RESERVATION,
          entityType: 'loan_reservation',
          entityId: r.id,
          correlationId,
          reason: `Leaver ${who}: reservation cancelled`,
          before: { status: r.status },
          after: { status: 'CANCELLED', eventId },
        });
      }
      const ended = await this.requests.endDelegationsOf(leaverId, now);
      for (const d of ended) {
        await this.audit.record({
          action: AuditAction.DELEGATION_END,
          entityType: 'delegation',
          entityId: d.id,
          correlationId,
          reason: `Leaver ${who}: delegation ended at departure`,
          before: { revokedAt: null },
          after: { revokedAt: now.toISOString(), eventId },
        });
      }
      await this.people.notify(
        [...notifyTo],
        'DEPARTURE_REASSIGNED',
        'Responsibilities handed over to you',
        `${who} is leaving: items were reassigned to you`,
        `${eventId}:${principal.userId}:${now.getTime()}`,
        `/employees/${leaverId}`,
        { type: 'employee_event', id: eventId },
      );
    });
    const checklist = await this.checklist(eventId);
    return { resolved: checklist.resolved, remaining: checklist.open, checklist };
  }
}
