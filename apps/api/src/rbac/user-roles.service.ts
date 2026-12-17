import { Injectable } from '@nestjs/common';
import { AuditAction } from '../audit/audit-actions';
import { AuditService } from '../audit/audit.service';
import { ADMIN_ROLE_CODES } from '../auth/auth.constants';
import { PermissionCacheService } from '../auth/permission-cache.service';
import { ApiError } from '../common/api-error';
import { Perm, Principal } from '../common/permissions';
import { PrismaService } from '../prisma/prisma.service';
import { PendingAdminChangeService } from '../users/pending-admin-change.service';
import { UsersService } from '../users/users.service';
import { TwoPersonAdminChangeService } from './admin-change.service';
import type { AdminChangeResponse, SetUserRolesBody } from './rbac.dto';
import { ROLE_GUARD_LOCK } from './roles.service';

const isAdminRole = (code: string) => (ADMIN_ROLE_CODES as readonly string[]).includes(code);

export interface SetUserRolesResult {
  user: Awaited<ReturnType<UsersService['getForAdmin']>>;
  adminChanges: AdminChangeResponse[];
  /** True when at least one admin change is still waiting for a second person (HTTP 202). */
  pending: boolean;
}

/**
 * PUT /users/{id}/roles (FR-AUTH-018, 021, 023 to 026). The body is the complete role set. Ordinary roles are
 * applied at once; adding or removing SYSTEM_ADMIN or SUPER_ADMIN is proposed as a ROLE PendingAdminChange
 * through the same mechanism as POST /admin-changes (BR-186). Refusals write `user.role.change.denied`.
 */
@Injectable()
export class UserRolesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly cache: PermissionCacheService,
    private readonly users: UsersService,
    private readonly pending: PendingAdminChangeService,
    private readonly changes: TwoPersonAdminChangeService,
  ) {}

  async setRoles(userId: string, dto: SetUserRolesBody, principal: Principal): Promise<SetUserRolesResult> {
    const denied = (message: string, rule: string, extra: Record<string, unknown> = {}) =>
      ApiError.businessRule(rule, message, extra).withDenied({ action: AuditAction.USER_ROLE_CHANGE, entityType: 'user', entityId: userId, input: { roleIds: dto.roleIds, ...extra } });

    const created: string[] = [];
    await this.prisma.runInTx(async () => {
      const db = this.prisma.client;
      await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${ROLE_GUARD_LOCK}))`;
      const target = await db.user.findUnique({ where: { id: userId }, include: { userRolesByUser: { include: { role: true } } } });
      if (!target) throw ApiError.notFound('User');
      const wantedIds = [...new Set(dto.roleIds)];
      const rows = await db.role.findMany({ where: { id: { in: wantedIds } }, select: { id: true, code: true, archivedAt: true } });
      if (rows.length !== wantedIds.length) throw ApiError.validation([{ field: 'roleIds', message: 'unknown role id' }]);

      const held = new Map(target.userRolesByUser.map((ur) => [ur.roleId, ur.role]));
      const add = rows.filter((r) => !held.has(r.id));
      const remove = [...held.values()].filter((r) => !wantedIds.includes(r.id));
      const adminAdd = add.filter((r) => isAdminRole(r.code));
      const adminRemove = remove.filter((r) => isAdminRole(r.code));
      const ordinaryAdd = add.filter((r) => !isAdminRole(r.code));
      const ordinaryRemove = remove.filter((r) => !isAdminRole(r.code));

      const archived = ordinaryAdd.find((r) => r.archivedAt);
      if (archived) throw denied(`Role ${archived.code} is archived and cannot be granted`, 'BR-188', { role: archived.code });
      if (adminAdd.length > 0 && userId === principal.userId) {
        throw denied(`Nobody can grant ${adminAdd[0].code} to themselves`, 'BR-188', { role: adminAdd[0].code, attempt: 'self-grant' });
      }
      const touchesSuper = [...adminAdd, ...adminRemove].some((r) => r.code === 'SUPER_ADMIN');
      if (touchesSuper && !principal.permissions.has(Perm.SUPERADMIN_MANAGE)) {
        throw ApiError.forbidden('A change touching SUPER_ADMIN needs superadmin.manage', { required: [Perm.SUPERADMIN_MANAGE] }).withDenied({
          action: AuditAction.USER_ROLE_CHANGE,
          entityType: 'user',
          entityId: userId,
          input: { attempt: 'super-admin-without-permission' },
        });
      }

      // Ordinary roles apply now, in this transaction.
      if (ordinaryAdd.length || ordinaryRemove.length) {
        const before = target.userRolesByUser.map((ur) => ur.role.code).sort();
        if (ordinaryRemove.length) await db.userRole.deleteMany({ where: { userId, roleId: { in: ordinaryRemove.map((r) => r.id) } } });
        if (ordinaryAdd.length) await db.userRole.createMany({ data: ordinaryAdd.map((r) => ({ userId, roleId: r.id, assignedById: principal.userId })) });
        await db.user.update({ where: { id: userId }, data: { tokenVersion: { increment: 1 } } });
        const after = (await db.userRole.findMany({ where: { userId }, include: { role: { select: { code: true } } } })).map((ur) => ur.role.code).sort();
        await this.audit.record({
          action: AuditAction.USER_ROLE_CHANGE,
          entityType: 'user',
          entityId: userId,
          reason: dto.reason,
          before: { roles: before },
          after: { roles: after },
        });
      }
      for (const r of adminAdd) created.push((await this.propose(userId, r.code, 'GRANT', dto.reason, principal)).id);
      for (const r of adminRemove) created.push((await this.propose(userId, r.code, 'REVOKE', dto.reason, principal)).id);
    });
    // After commit: the target's cached roles and permissions (also covers an admin change applied at once).
    this.cache.invalidate(userId);

    const adminChanges = await Promise.all(created.map((id) => this.changes.get(id)));
    return { user: await this.users.getForAdmin(userId), adminChanges, pending: adminChanges.some((c) => c.status === 'PENDING') };
  }

  private propose(targetUserId: string, roleCode: string, change: 'GRANT' | 'REVOKE', reason: string, principal: Principal) {
    return this.pending.propose({ type: 'ROLE', targetUserId, roleCode, change, reason, requestedById: principal.userId });
  }
}
