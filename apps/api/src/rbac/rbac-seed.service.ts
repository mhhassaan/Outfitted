import { Injectable } from '@nestjs/common';
import { AuditAction } from '../audit/audit-actions';
import { AuditService } from '../audit/audit.service';
import { PermissionCacheService } from '../auth/permission-cache.service';
import { ApiError } from '../common/api-error';
import { RequestContext } from '../common/request-context.service';
import { PrismaService } from '../prisma/prisma.service';
import { DEFAULT_ROLES, PERMISSION_CATALOGUE, SYSTEM_ROLE_CODES } from './permission-catalogue';

export interface SeedReferenceResult {
  permissionsCreated: string[];
  permissionsUpdated: string[];
  rolesCreated: string[];
  rolesExisting: string[];
  /** Roles whose grants were written back to the defaults (only with `resetRolePermissions`). */
  rolesReset: string[];
  /** Role code to id, for the rest of the seed. */
  roleIds: Record<string, string>;
}

const SEED_ACTOR = { type: 'IMPORT', id: null, name: 'seed', jobName: 'seed' } as const;
const SEED_REASON = 'Seed: default roles and permission catalogue';

/**
 * Reference data of the RBAC module for the seed runner (FR-AUD-041, FR-CFG-012). Everything is written
 * through Prisma in one transaction per call with audit rows (actor IMPORT `seed` unless the context already
 * has an actor), and is idempotent: a second run changes nothing and writes no row.
 */
@Injectable()
export class RbacSeedService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly ctx: RequestContext,
    private readonly cache: PermissionCacheService,
  ) {}

  /**
   * Creates or updates the 53 Permission rows and the eight system roles with their default grants.
   * An existing role keeps its current grants (SYSTEM_ADMIN may have edited them, SCR-64) unless
   * `resetRolePermissions` is true. Never removes a permission row.
   */
  async seedReferenceData(opts: { resetRolePermissions?: boolean } = {}): Promise<SeedReferenceResult> {
    const result = await this.prisma.runInTx(async () => {
      if (!this.ctx.actor) this.ctx.setActor({ ...SEED_ACTOR });
      const db = this.prisma.client;
      const out: SeedReferenceResult = { permissionsCreated: [], permissionsUpdated: [], rolesCreated: [], rolesExisting: [], rolesReset: [], roleIds: {} };

      // 1. Permission rows.
      const existing = new Map((await db.permission.findMany()).map((p) => [p.code, p]));
      const ids = new Map<string, string>();
      for (const def of PERMISSION_CATALOGUE) {
        const cur = existing.get(def.code);
        if (!cur) {
          const row = await db.permission.create({ data: { code: def.code, resource: def.resource, action: def.action, description: def.description, supportsScope: def.supportsScope } });
          ids.set(def.code, row.id);
          out.permissionsCreated.push(def.code);
        } else {
          ids.set(def.code, cur.id);
          if (cur.description !== def.description || cur.supportsScope !== def.supportsScope || cur.resource !== def.resource || cur.action !== def.action) {
            await db.permission.update({ where: { id: cur.id }, data: { description: def.description, supportsScope: def.supportsScope, resource: def.resource, action: def.action } });
            out.permissionsUpdated.push(def.code);
          }
        }
      }
      if (out.permissionsCreated.length) {
        await this.audit.record({ action: AuditAction.MASTER_CREATE, entityType: 'permission', after: { count: out.permissionsCreated.length, codes: out.permissionsCreated } });
      }
      if (out.permissionsUpdated.length) {
        await this.audit.record({ action: AuditAction.MASTER_UPDATE, entityType: 'permission', after: { count: out.permissionsUpdated.length, codes: out.permissionsUpdated } });
      }

      // 2. System roles.
      for (const def of DEFAULT_ROLES) {
        const cur = await db.role.findFirst({ where: { code: def.code, archivedAt: null }, include: { rolePermissionsByRole: { include: { permission: { select: { code: true } } } } } });
        const grants = def.permissions.map((p) => ({ code: p.code, scope: p.scope }));
        if (!cur) {
          const role = await db.role.create({ data: { code: def.code, name: def.name, description: def.description, isSystem: true } });
          await db.rolePermission.createMany({ data: grants.map((g) => ({ roleId: role.id, permissionId: ids.get(g.code) as string, scope: g.scope })) });
          out.roleIds[def.code] = role.id;
          out.rolesCreated.push(def.code);
          await this.audit.record({
            action: AuditAction.ROLE_PERMISSION_CHANGE,
            entityType: 'role',
            entityId: role.id,
            reason: SEED_REASON,
            before: null,
            after: { event: 'seed', code: def.code, name: def.name, isSystem: true, permissions: [...grants].sort((a, b) => a.code.localeCompare(b.code)) },
          });
          continue;
        }
        out.roleIds[def.code] = cur.id;
        out.rolesExisting.push(def.code);
        if (!cur.isSystem) await db.role.update({ where: { id: cur.id }, data: { isSystem: true } });
        if (opts.resetRolePermissions) {
          const before = cur.rolePermissionsByRole.map((rp) => ({ code: rp.permission.code, scope: rp.scope })).sort((a, b) => a.code.localeCompare(b.code));
          const want = [...grants].sort((a, b) => a.code.localeCompare(b.code));
          if (JSON.stringify(before) !== JSON.stringify(want)) {
            await db.rolePermission.deleteMany({ where: { roleId: cur.id } });
            await db.rolePermission.createMany({ data: grants.map((g) => ({ roleId: cur.id, permissionId: ids.get(g.code) as string, scope: g.scope })) });
            out.rolesReset.push(def.code);
            await this.audit.record({
              action: AuditAction.ROLE_PERMISSION_CHANGE,
              entityType: 'role',
              entityId: cur.id,
              reason: SEED_REASON,
              before: { event: 'seed-reset', permissions: before },
              after: { permissions: want },
            });
          }
        }
      }
      return out;
    });
    this.cache.invalidate('all');
    return result;
  }

  /**
   * Gives a seeded user roles at seed time, including SYSTEM_ADMIN and SUPER_ADMIN, which no API call can
   * grant without a second person. Bootstrap only: it writes `user.role.change` (and `superadmin.role.grant`)
   * rows with the seed actor and refuses a call outside a seed or import actor.
   */
  async assignRolesForSeed(userId: string, roleCodes: readonly string[]): Promise<void> {
    await this.prisma.runInTx(async () => {
      if (!this.ctx.actor) this.ctx.setActor({ ...SEED_ACTOR });
      if (this.ctx.actor?.type === 'USER') throw ApiError.internal('assignRolesForSeed is for the seed runner only');
      const db = this.prisma.client;
      const user = await db.user.findUnique({ where: { id: userId }, select: { id: true } });
      if (!user) throw ApiError.notFound('User');
      const roles = await db.role.findMany({ where: { code: { in: [...roleCodes] }, archivedAt: null }, select: { id: true, code: true } });
      const missing = roleCodes.filter((c) => !roles.some((r) => r.code === c));
      if (missing.length) throw ApiError.internal(`Roles are not seeded: ${missing.join(', ')}`);
      const held = new Set((await db.userRole.findMany({ where: { userId } })).map((ur) => ur.roleId));
      const add = roles.filter((r) => !held.has(r.id));
      if (add.length === 0) return;
      const before = (await db.userRole.findMany({ where: { userId }, include: { role: { select: { code: true } } } })).map((ur) => ur.role.code).sort();
      await db.userRole.createMany({ data: add.map((r) => ({ userId, roleId: r.id })) });
      await this.audit.record({
        action: AuditAction.USER_ROLE_CHANGE,
        entityType: 'user',
        entityId: userId,
        reason: 'Seed: initial role assignment',
        before: { roles: before },
        after: { roles: [...before, ...add.map((r) => r.code)].sort() },
      });
      for (const r of add.filter((a) => a.code === 'SUPER_ADMIN')) {
        await this.audit.record({
          action: AuditAction.SUPERADMIN_ROLE_GRANT,
          entityType: 'user',
          entityId: userId,
          reason: 'Seed: initial Super Admin (bootstrap, no second person yet)',
          after: { roleCode: r.code, bootstrap: true },
        });
      }
    });
    this.cache.invalidate(userId);
  }

  /** Codes of the eight system roles, for callers that only need the list. */
  get systemRoleCodes(): readonly string[] {
    return SYSTEM_ROLE_CODES;
  }
}
