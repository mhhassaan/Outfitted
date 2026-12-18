import { Injectable } from '@nestjs/common';
import type { ApprovalSubject } from '@prisma/client';
import { PermissionCacheService } from '../auth/permission-cache.service';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { ChainPort, ChainUser, PositionKey } from './approval-chain';
import { ApprovalSubjectRegistry } from './approval-subject';

const POSITION_SETTING: Record<PositionKey, string> = { FINANCE_HEAD: 'approver.financeHead', CTO: 'approver.cto', CEO: 'approver.ceo' };

/** Permission needed besides `requests.approve` for a fallback approver to decide a subject (FR-REQ-021). */
export const BASE_APPROVE_CODE = 'requests.approve';

/** ChainPort over the database and the settings, for one subject (the fallback check depends on the subject). */
@Injectable()
export class ChainPortFactory {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly cache: PermissionCacheService,
    private readonly registry: ApprovalSubjectRegistry,
  ) {}

  forSubject(subject: ApprovalSubject): ChainPort {
    const db = () => this.prisma.client;
    return {
      user: async (id): Promise<ChainUser | null> => {
        const u = await db().user.findUnique({
          where: { id },
          select: { id: true, status: true, managerId: true, departmentId: true, userRolesByUser: { select: { role: { select: { code: true, archivedAt: true } } } } },
        });
        if (!u) return null;
        return {
          id: u.id,
          active: u.status !== 'INACTIVE',
          managerId: u.managerId,
          departmentId: u.departmentId,
          isSuperAdmin: u.userRolesByUser.some((r) => r.role.code === 'SUPER_ADMIN' && !r.role.archivedAt),
        };
      },
      departmentHead: async (departmentId) => (await db().department.findUnique({ where: { id: departmentId }, select: { headId: true } }))?.headId ?? null,
      departmentParent: async (departmentId) => (await db().department.findUnique({ where: { id: departmentId }, select: { parentId: true } }))?.parentId ?? null,
      roleHolders: async (roleId) => {
        const rows = await db().$queryRaw<{ id: string }[]>`
          SELECT u.id::text AS id FROM users u JOIN user_roles ur ON ur.user_id = u.id JOIN roles r ON r.id = ur.role_id
          WHERE ur.role_id = ${roleId}::uuid AND r.archived_at IS NULL AND u.status <> 'INACTIVE'
          ORDER BY u.name, u.id`;
        return rows.map((r) => r.id);
      },
      position: async (key) => (await this.settings.get<string | null>(POSITION_SETTING[key])) ?? null,
      fallback: async () => {
        const id = await this.settings.get<string | null>('approver.fallback');
        if (!id) return null;
        return (await this.canDecide(id, subject)) ? id : null;
      },
    };
  }

  /** True when the user is active and holds the permissions to decide the subject (FR-REQ-021, FR-MDS-013). */
  async canDecide(userId: string, subject: ApprovalSubject): Promise<boolean> {
    const entry = await this.cache.get(userId);
    if (!entry || entry.status === 'INACTIVE') return false;
    const needed = [BASE_APPROVE_CODE, ...(this.registry.find(subject)?.approveCode ? [this.registry.find(subject)!.approveCode!] : [])];
    return needed.every((c) => entry.permissions.has(c));
  }
}
