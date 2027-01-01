import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { AuditAction } from '../audit/audit-actions';
import { AuditService } from '../audit/audit.service';
import { PermissionCacheService } from '../auth/permission-cache.service';
import { ApiError } from '../common/api-error';
import { ClockService } from '../common/clock.service';
import { Page, parsePagination, toPage } from '../common/pagination';
import { PrismaService } from '../prisma/prisma.service';
import { LAST_HOLDER_PERMISSIONS, PERMISSION_CATALOGUE, PROTECTED_ROLE_CODE, SYSTEM_ROLE_CODES, findPermission, isProtectedPermission } from './permission-catalogue';
import type { CloneRoleBody, CreateRoleBody, ListRolesQuery, PermissionGrantDto, PermissionResponse, RoleResponse, UpdateRoleBody } from './rbac.dto';

const ROLE_INCLUDE = {
  rolePermissionsByRole: { include: { permission: { select: { code: true } } } },
  _count: { select: { userRolesByRole: true } },
} satisfies Prisma.RoleInclude;
type RoleRow = Prisma.RoleGetPayload<{ include: typeof ROLE_INCLUDE }>;

const SCOPE_RANK = { OWN: 0, TEAM: 1, ALL: 2 } as const;
const MAX_HOLDERS_LISTED = 20;

/** Advisory lock key serialising every change of role permissions and holders (last-holder guards). */
export const ROLE_GUARD_LOCK = 'role-permission-guard';

export function deriveRoleCode(name: string): string {
  let code = name
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40)
    .replace(/_+$/g, '');
  if (!/^[A-Z]/.test(code)) code = `R_${code}`.slice(0, 40);
  return code.length >= 2 ? code : `${code}_ROLE`.slice(0, 40);
}

/**
 * Role editor (SRS 3.3 FR-CFG-012, 029 to 031, 4.9.10, 5.2.2 "Roles, permissions and delegations").
 * Every write is one transaction with its `role.permission.change` audit row (before and after, reason
 * required) and invalidates the permission cache AFTER commit. Refused protected-permission attempts
 * (BR-176) and last-holder attempts leave a `role.permission.change.denied` row through ApiError.withDenied.
 */
@Injectable()
export class RolesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly cache: PermissionCacheService,
    private readonly clock: ClockService,
  ) {}

  // ---- read ------------------------------------------------------------------------------------------------------

  /** GET /permissions: the catalogue rows as stored (ids for the editor) with the code's module and protection flags. */
  async listPermissions(): Promise<PermissionResponse[]> {
    const rows = await this.prisma.client.permission.findMany({ orderBy: { code: 'asc' } });
    return rows.map((r) => {
      const def = findPermission(r.code);
      return {
        id: r.id,
        code: r.code,
        description: r.description,
        module: def?.module ?? 'Other',
        scopesAllowed: [...(def?.scopesAllowed ?? (r.supportsScope ? ['OWN', 'TEAM', 'ALL'] : ['ALL']))],
        supportsScope: r.supportsScope,
        protected: isProtectedPermission(r.code),
        lastHolderGuarded: (LAST_HOLDER_PERMISSIONS as readonly string[]).includes(r.code),
      };
    });
  }

  async list(q: ListRolesQuery): Promise<Page<RoleResponse>> {
    const paging = parsePagination(q);
    const where: Prisma.RoleWhereInput = {
      ...(q.includeArchived === 'true' ? {} : { archivedAt: null }),
      ...(q.q ? { OR: [{ code: { contains: q.q, mode: 'insensitive' } }, { name: { contains: q.q, mode: 'insensitive' } }] } : {}),
    };
    const db = this.prisma.client;
    const [total, rows] = await Promise.all([
      db.role.count({ where }),
      db.role.findMany({ where, include: ROLE_INCLUDE, orderBy: [{ isSystem: 'desc' }, { code: 'asc' }], skip: paging.skip, take: paging.take }),
    ]);
    return toPage(
      rows.map((r) => this.view(r)),
      total,
      paging,
    );
  }

  async get(id: string): Promise<RoleResponse> {
    const row = await this.prisma.client.role.findUnique({ where: { id }, include: ROLE_INCLUDE });
    if (!row) throw ApiError.notFound('Role');
    return this.view(row);
  }

  // ---- create, clone ---------------------------------------------------------------------------------------------

  async create(dto: CreateRoleBody): Promise<RoleResponse> {
    const code = dto.code ?? deriveRoleCode(dto.name);
    const grants = await this.checkGrants(code, null, dto.permissions);
    const row = await this.prisma.runInTx(async () => {
      const db = this.prisma.client;
      await this.assertCodeFree(code);
      const created = await db.role.create({ data: { code, name: dto.name.trim(), description: dto.description?.trim() || null, isSystem: false } });
      await this.writeGrants(created.id, grants);
      const full = await this.load(created.id);
      await this.audit.record({
        action: AuditAction.ROLE_PERMISSION_CHANGE,
        entityType: 'role',
        entityId: created.id,
        reason: dto.reason,
        before: null,
        after: { event: 'create', ...this.snapshot(full) },
      });
      return full;
    });
    this.cache.invalidate('all');
    return this.view(row);
  }

  async clone(sourceId: string, dto: CloneRoleBody): Promise<RoleResponse> {
    const source = await this.prisma.client.role.findUnique({ where: { id: sourceId }, include: ROLE_INCLUDE });
    if (!source) throw ApiError.notFound('Role');
    const code = dto.code ?? deriveRoleCode(dto.name);
    // BR-176: the protected codes belong to SUPER_ADMIN alone and are never copied.
    const copied: PermissionGrantDto[] = source.rolePermissionsByRole.filter((rp) => !isProtectedPermission(rp.permission.code)).map((rp) => ({ code: rp.permission.code, scope: rp.scope }));
    const dropped = source.rolePermissionsByRole.filter((rp) => isProtectedPermission(rp.permission.code)).map((rp) => rp.permission.code);
    const grants = await this.checkGrants(code, null, copied);
    const row = await this.prisma.runInTx(async () => {
      const db = this.prisma.client;
      await this.assertCodeFree(code);
      const created = await db.role.create({
        data: { code, name: dto.name.trim(), description: dto.description?.trim() ?? source.description, isSystem: false },
      });
      await this.writeGrants(created.id, grants);
      const full = await this.load(created.id);
      await this.audit.record({
        action: AuditAction.ROLE_PERMISSION_CHANGE,
        entityType: 'role',
        entityId: created.id,
        reason: dto.reason,
        before: null,
        after: { event: 'clone', clonedFromRoleId: source.id, clonedFromCode: source.code, droppedProtected: dropped, ...this.snapshot(full) },
      });
      return full;
    });
    this.cache.invalidate('all');
    return this.view(row);
  }

  // ---- edit ------------------------------------------------------------------------------------------------------

  async update(id: string, dto: UpdateRoleBody): Promise<RoleResponse> {
    const current0 = await this.prisma.client.role.findUnique({ where: { id }, select: { code: true } });
    if (!current0) throw ApiError.notFound('Role');
    const grants = await this.checkGrants(current0.code, id, dto.permissions);
    let changed = false;
    const row = await this.prisma.runInTx(async () => {
      const db = this.prisma.client;
      await this.lock();
      const current = await this.load(id);
      if (current.archivedAt) throw ApiError.conflict('The role is deactivated and cannot be edited');
      const name = dto.name?.trim();
      if (name !== undefined && name !== current.name && current.isSystem) {
        throw ApiError.businessRule('SYSTEM_ROLE_IMMUTABLE', `${current.code} is a system role: its name cannot change`).withDenied(this.deniedHint(id, { name }));
      }
      const before = this.snapshot(current);
      const have = new Map(current.rolePermissionsByRole.map((rp) => [rp.permission.code, rp.scope]));
      const next = new Map(grants.map((g) => [g.code, g.scope]));
      const removed = [...have.keys()].filter((c) => !next.has(c));
      // BR-176: SUPER_ADMIN keeps all three protected codes, whatever the caller sends.
      const lockedAway = removed.filter((c) => isProtectedPermission(c));
      if (lockedAway.length > 0) {
        throw ApiError.businessRule('BR-176', `${lockedAway.join(', ')} cannot be removed from ${current.code}`, { codes: lockedAway }).withDenied(
          this.deniedHint(id, { removeProtected: lockedAway }),
        );
      }
      // SYS-05: a system role keeps some permissions; emptying it would lock out everyone who holds it.
      if (current.isSystem && next.size === 0 && have.size > 0) {
        throw ApiError.businessRule('SYSTEM_ROLE_NOT_EMPTY', `${current.code} is a system role: its permissions cannot all be removed`).withDenied(this.deniedHint(id, { emptyPermissions: true }));
      }
      for (const code of removed) await this.assertNotLastHolder(id, code, 'edit');

      const sameMeta = (name === undefined || name === current.name) && (dto.description === undefined || (dto.description.trim() || null) === current.description);
      const sameGrants = removed.length === 0 && [...next].every(([c, s]) => have.get(c) === s);
      if (sameMeta && sameGrants) return current;
      changed = true;

      await this.writeGrants(id, grants, true);
      await db.role.update({
        where: { id },
        data: {
          ...(name !== undefined ? { name } : {}),
          ...(dto.description !== undefined ? { description: dto.description.trim() || null } : {}),
          updatedAt: this.clock.now(),
        },
      });
      const after = await this.load(id);
      await this.audit.record({
        action: AuditAction.ROLE_PERMISSION_CHANGE,
        entityType: 'role',
        entityId: id,
        reason: dto.reason,
        before: { event: 'edit', ...before },
        after: this.snapshot(after),
      });
      return after;
    });
    if (changed) this.cache.invalidate('all');
    return this.view(row);
  }

  // ---- deactivate, delete ----------------------------------------------------------------------------------------

  /** Archives a custom role: it stops granting permissions at once; holders and history stay. */
  async deactivate(id: string, reason: string): Promise<RoleResponse> {
    const row = await this.prisma.runInTx(async () => {
      const db = this.prisma.client;
      await this.lock();
      const current = await this.load(id);
      if (current.isSystem || SYSTEM_ROLE_CODES.includes(current.code)) {
        throw ApiError.businessRule('SYSTEM_ROLE_IMMUTABLE', `${current.code} is a system role and cannot be deactivated`).withDenied(this.deniedHint(id, { deactivate: true }));
      }
      if (current.archivedAt) throw ApiError.conflict('The role is already deactivated');
      // SYS-05: people who still hold the role would lose their access without notice.
      const holders = await db.user.findMany({
        where: { userRolesByUser: { some: { roleId: id } }, status: { not: 'INACTIVE' } },
        select: { name: true, employeeCode: true },
        orderBy: { employeeCode: 'asc' },
        take: MAX_HOLDERS_LISTED,
      });
      if (holders.length > 0) {
        const count = await db.user.count({ where: { userRolesByUser: { some: { roleId: id } }, status: { not: 'INACTIVE' } } });
        throw new ApiError('IN_USE', `${current.code} still has ${count} active ${count === 1 ? 'user' : 'users'}: move them to another role before deactivating it`, {
          activeUsers: count,
          users: holders.map((u) => ({ name: u.name, employeeCode: u.employeeCode })),
          truncated: count > holders.length,
        }).withDenied(this.deniedHint(id, { deactivate: true, activeUsers: count }));
      }
      for (const rp of current.rolePermissionsByRole) {
        if ((LAST_HOLDER_PERMISSIONS as readonly string[]).includes(rp.permission.code)) await this.assertNotLastHolder(id, rp.permission.code, 'deactivate');
      }
      await db.role.update({ where: { id }, data: { archivedAt: this.clock.now(), updatedAt: this.clock.now() } });
      const after = await this.load(id);
      await this.audit.record({
        action: AuditAction.ROLE_PERMISSION_CHANGE,
        entityType: 'role',
        entityId: id,
        reason,
        before: { event: 'deactivate', ...this.snapshot(current) },
        after: this.snapshot(after),
      });
      return after;
    });
    this.cache.invalidate('all');
    return this.view(row);
  }

  /** Hard delete of a custom role nobody holds and nothing refers to (409 IN_USE otherwise). */
  async remove(id: string, reason: string): Promise<void> {
    await this.prisma.runInTx(async () => {
      const db = this.prisma.client;
      await this.lock();
      const current = await this.load(id);
      if (current.isSystem || SYSTEM_ROLE_CODES.includes(current.code)) {
        throw ApiError.businessRule('SYSTEM_ROLE_IMMUTABLE', `${current.code} is a system role and cannot be deleted`).withDenied(this.deniedHint(id, { delete: true }));
      }
      const [holders, categories, kits, steps] = await Promise.all([
        db.userRole.count({ where: { roleId: id } }),
        db.category.count({ where: { managedByRoleId: id } }),
        db.kit.count({ where: { roleId: id } }),
        db.approvalRuleStep.count({ where: { roleId: id } }),
      ]);
      if (holders + categories + kits + steps > 0) {
        throw new ApiError('IN_USE', 'The role is in use and cannot be deleted; deactivate it instead', { holders, categories, kits, approvalRuleSteps: steps });
      }
      await db.rolePermission.deleteMany({ where: { roleId: id } });
      await db.role.delete({ where: { id } });
      await this.audit.record({
        action: AuditAction.ROLE_PERMISSION_CHANGE,
        entityType: 'role',
        entityId: id,
        reason,
        before: { event: 'delete', ...this.snapshot(current) },
        after: { deleted: true },
      });
    });
    this.cache.invalidate('all');
  }

  // ---- shared checks -----------------------------------------------------------------------------------------------

  /**
   * Validates a permission list for a role with `roleCode`: known codes, no duplicates, scope allowed for the
   * code, and BR-176 (protected codes only on SUPER_ADMIN, which must keep all of them).
   */
  async checkGrants(roleCode: string, roleId: string | null, grants: readonly PermissionGrantDto[]): Promise<PermissionGrantDto[]> {
    const seen = new Set<string>();
    const fields: { field: string; message: string }[] = [];
    grants.forEach((g, i) => {
      const def = findPermission(g.code);
      if (seen.has(g.code)) fields.push({ field: `permissions[${i}].code`, message: `duplicate permission ${g.code}` });
      seen.add(g.code);
      if (!def) fields.push({ field: `permissions[${i}].code`, message: `unknown permission ${g.code}` });
      else if (!def.scopesAllowed.includes(g.scope)) {
        fields.push({ field: `permissions[${i}].scope`, message: `${g.code} allows only ${def.scopesAllowed.join(', ')}` });
      }
    });
    if (fields.length) throw ApiError.validation(fields);

    const protectedAsked = grants.filter((g) => isProtectedPermission(g.code)).map((g) => g.code);
    if (roleCode !== PROTECTED_ROLE_CODE && protectedAsked.length > 0) {
      throw ApiError.businessRule('BR-176', `${protectedAsked.join(', ')} can be held only by ${PROTECTED_ROLE_CODE}`, { codes: protectedAsked }).withDenied(
        this.deniedHint(roleId, { grantProtected: protectedAsked }),
      );
    }
    if (roleCode === PROTECTED_ROLE_CODE && roleId !== null) {
      const missing = PERMISSION_CATALOGUE.filter((p) => p.protected && !seen.has(p.code)).map((p) => p.code);
      if (missing.length > 0) {
        throw ApiError.businessRule('BR-176', `${missing.join(', ')} cannot be removed from ${PROTECTED_ROLE_CODE}`, { codes: missing }).withDenied(
          this.deniedHint(roleId, { removeProtected: missing }),
        );
      }
    }
    return grants.map((g) => ({ code: g.code, scope: g.scope }));
  }

  /**
   * SRS 5.5 rule 2: refuses when `roleId` is the last non-archived role that grants `code` to an ACTIVE user.
   * Run inside the transaction after taking the role guard lock.
   */
  private async assertNotLastHolder(roleId: string, code: string, attempt: string): Promise<void> {
    const db = this.prisma.client;
    const mine = await db.$queryRaw<{ n: bigint }[]>`
      SELECT COUNT(*)::bigint AS n FROM user_roles ur JOIN users u ON u.id = ur.user_id AND u.status <> 'INACTIVE'::employee_status
      WHERE ur.role_id = ${roleId}::uuid`;
    if (Number(mine[0].n) === 0) return;
    const others = await db.$queryRaw<{ n: bigint }[]>`
      SELECT COUNT(DISTINCT ur.user_id)::bigint AS n
      FROM role_permissions rp
      JOIN permissions p ON p.id = rp.permission_id AND p.code = ${code}
      JOIN roles r ON r.id = rp.role_id AND r.archived_at IS NULL AND r.id <> ${roleId}::uuid
      JOIN user_roles ur ON ur.role_id = r.id
      JOIN users u ON u.id = ur.user_id AND u.status <> 'INACTIVE'::employee_status`;
    if (Number(others[0].n) === 0) {
      throw ApiError.conflict(`${code} cannot be removed: this is the last role that grants it to an active user`, { permission: code, rule: 'SRS-5.5-2' }).withDenied(
        this.deniedHint(roleId, { permission: code, attempt }),
      );
    }
  }

  private async assertCodeFree(code: string): Promise<void> {
    if (SYSTEM_ROLE_CODES.includes(code)) throw ApiError.conflict(`${code} is reserved for a system role`, { field: 'code' });
    const rows = await this.prisma.client.$queryRaw<{ n: number }[]>`SELECT 1 AS n FROM roles WHERE lower(code) = lower(${code}) AND archived_at IS NULL LIMIT 1`;
    if (rows.length) throw ApiError.conflict(`A role with code ${code} already exists`, { field: 'code' });
  }

  private async lock(): Promise<void> {
    await this.prisma.client.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${ROLE_GUARD_LOCK}))`;
  }

  private deniedHint(roleId: string | null, input: Record<string, unknown>) {
    return { action: AuditAction.ROLE_PERMISSION_CHANGE, entityType: 'role', entityId: roleId, input };
  }

  /** Replaces (replace=true) or inserts the grants of a role. Permission ids come from the permissions table. */
  private async writeGrants(roleId: string, grants: readonly PermissionGrantDto[], replace = false): Promise<void> {
    const db = this.prisma.client;
    const perms = await db.permission.findMany({ where: { code: { in: grants.map((g) => g.code) } }, select: { id: true, code: true } });
    const ids = new Map(perms.map((p) => [p.code, p.id]));
    const missing = grants.filter((g) => !ids.has(g.code));
    if (missing.length) throw ApiError.internal(`Permission rows are missing (run the seed): ${missing.map((m) => m.code).join(', ')}`);
    if (replace) await db.rolePermission.deleteMany({ where: { roleId, permissionId: { notIn: [...ids.values()] } } });
    for (const g of grants) {
      const permissionId = ids.get(g.code) as string;
      await db.rolePermission.upsert({
        where: { roleId_permissionId: { roleId, permissionId } },
        create: { roleId, permissionId, scope: g.scope },
        update: { scope: g.scope },
      });
    }
  }

  private async load(id: string): Promise<RoleRow> {
    const row = await this.prisma.client.role.findUnique({ where: { id }, include: ROLE_INCLUDE });
    if (!row) throw ApiError.notFound('Role');
    return row;
  }

  private permissionsOf(r: RoleRow): PermissionGrantDto[] {
    return r.rolePermissionsByRole.map((rp) => ({ code: rp.permission.code, scope: rp.scope })).sort((a, b) => a.code.localeCompare(b.code) || SCOPE_RANK[a.scope] - SCOPE_RANK[b.scope]);
  }

  private snapshot(r: RoleRow): Record<string, unknown> {
    return { code: r.code, name: r.name, description: r.description, isSystem: r.isSystem, archived: !!r.archivedAt, permissions: this.permissionsOf(r) };
  }

  private view(r: RoleRow): RoleResponse {
    return {
      id: r.id,
      code: r.code,
      name: r.name,
      description: r.description,
      isSystem: r.isSystem,
      archived: !!r.archivedAt,
      archivedAt: r.archivedAt?.toISOString() ?? null,
      userCount: r._count.userRolesByRole,
      permissions: this.permissionsOf(r),
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    };
  }
}
