import { Injectable } from '@nestjs/common';
import type { NotificationType } from '@prisma/client';
import { ApiError } from '../common/api-error';
import { PrismaService } from '../prisma/prisma.service';
import { HoldingsPort } from './holdings.port';
import { RequestsAdapter } from './requests.adapter';

export interface LiveItems {
  reports: { id: string; name: string; status: string }[];
  departments: { id: string; name: string }[];
  tickets: { id: string; number: number; title: string; assetTag: string }[];
  licenses: { id: string; name: string }[];
  stockContacts: { id: string; name: string }[];
  approvals: { id: string; subjectType: string; subjectId: string; stepOrder: number }[];
  requests: { id: string; number: number; kind: string; status: string }[];
  reservations: { id: string; model: string; status: string }[];
  delegations: { id: string }[];
}

/** Queries shared by the event, departure and clearance services. */
@Injectable()
export class PeopleQueries {
  constructor(
    private readonly prisma: PrismaService,
    private readonly port: HoldingsPort,
    private readonly requests: RequestsAdapter,
  ) {}

  private get db() {
    return this.prisma.client;
  }

  /** The user must exist and be ACTIVE or NOTICE. */
  async requireActive(userId: string, field: string): Promise<{ id: string; name: string; status: string }> {
    const u = await this.db.user.findUnique({ where: { id: userId }, select: { id: true, name: true, status: true } });
    if (!u) throw ApiError.validation([{ field, message: 'user does not exist' }]);
    if (u.status === 'INACTIVE') throw ApiError.conflict('The chosen user is inactive', { field, userId });
    return u;
  }

  /** A manager assignment must not create a cycle (FR-AUTH-015). */
  async assertNoCycle(userId: string, managerId: string): Promise<void> {
    if (userId === managerId) throw ApiError.businessRule('MANAGER_CYCLE', 'A user cannot be their own manager', { field: 'managerId' });
    const cycle = await this.db.$queryRaw<{ n: number }[]>`
      WITH RECURSIVE chain AS (
        SELECT id, manager_id FROM users WHERE id = ${managerId}::uuid
        UNION
        SELECT u.id, u.manager_id FROM users u JOIN chain c ON u.id = c.manager_id
      ) SELECT 1 AS n FROM chain WHERE id = ${userId}::uuid LIMIT 1`;
    if (cycle.length) throw ApiError.businessRule('MANAGER_CYCLE', 'This manager assignment would create a cycle in the reporting line', { field: 'managerId' });
  }

  async holdsPermission(userId: string, code: string): Promise<boolean> {
    const n = await this.db.userRole.count({ where: { userId, role: { rolePermissionsByRole: { some: { permission: { code } } } } } });
    return n > 0;
  }

  async userIdsWithRoles(roleCodes: string[]): Promise<string[]> {
    const rows = await this.db.user.findMany({ where: { status: { not: 'INACTIVE' }, userRolesByUser: { some: { role: { code: { in: roleCodes } } } } }, select: { id: true } });
    return rows.map((r) => r.id);
  }

  async notify(userIds: string[], type: NotificationType, title: string, message: string, dedupe: string, link: string, entity: { type: string; id: string }): Promise<number> {
    const ids = [...new Set(userIds)];
    if (ids.length === 0) return 0;
    const { count } = await this.db.notification.createMany({
      data: ids.map((userId) => ({
        userId,
        type,
        title: title.slice(0, 150),
        message: message.slice(0, 500),
        dedupeKey: `${type}:${dedupe}`.slice(0, 160),
        link,
        entityType: entity.type,
        entityId: entity.id,
      })),
      skipDuplicates: true,
    });
    return count;
  }

  /** Everything still attached to a leaver that has to be handed over (FR-ASG-045, FR-ASG-046). */
  async liveItems(userId: string): Promise<LiveItems> {
    const now = new Date();
    const [reports, departments, tickets, licenses, stockContacts, approvals, requests, reservations, delegations] = await Promise.all([
      this.db.user.findMany({ where: { managerId: userId, status: { not: 'INACTIVE' } }, select: { id: true, name: true, status: true }, orderBy: { name: 'asc' } }),
      this.db.department.findMany({ where: { headId: userId, archivedAt: null }, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
      this.port.openTicketsAssignedTo(userId),
      this.port.licensesOwnedBy(userId),
      this.port.stockLocationsOf(userId),
      this.requests.pendingApprovalsOf(userId),
      this.requests.openRequestsOf(userId),
      this.port.activeReservationsOf(userId),
      this.db.delegation.findMany({ where: { revokedAt: null, endsAt: { gt: now }, OR: [{ delegatorId: userId }, { delegateId: userId }] }, select: { id: true } }),
    ]);
    return {
      reports,
      departments,
      tickets: tickets.map((t) => ({ id: t.id, number: t.number, title: t.title, assetTag: t.asset.tag })),
      licenses,
      stockContacts,
      approvals: approvals.map((a) => ({ id: a.id, subjectType: a.subjectType, subjectId: a.subjectId, stepOrder: a.stepOrder })),
      requests: requests.map((r) => ({ id: r.id, number: r.number, kind: r.kind, status: r.status })),
      reservations: reservations.map((r) => ({ id: r.id, model: r.itemModel.name, status: r.status })),
      delegations,
    };
  }
}

/** Items that block completion. Delegations do not: they are ended when the leaver's work is handed over. */
export const countBlocking = (l: LiveItems): number => Object.entries(l).reduce((n, [k, a]) => (k === 'delegations' ? n : n + a.length), 0);
