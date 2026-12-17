import { Injectable } from '@nestjs/common';
import { ApiError } from '../common/api-error';
import { ADMIN_ROLE_CODES } from '../auth/auth.constants';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Last-holder guard rails (FR-AUTH-018, FR-AUTH-024, BR-187): there must always be an ACTIVE holder of
 * SYSTEM_ADMIN and of SUPER_ADMIN. Any change that could remove one (deactivation, role removal, demotion)
 * calls `assertNotLastActiveHolder` inside its transaction. The rbac task reuses it for PUT /users/{id}/roles.
 */
@Injectable()
export class AdminGuardRails {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Throws 409 CONFLICT with a `user.role.change.denied` hint when `userId` is the only remaining ACTIVE
   * (or NOTICE) holder of SYSTEM_ADMIN or SUPER_ADMIN. `roleCodes` limits the check to roles being removed;
   * by default every admin role the user holds counts (deactivation). Serialised with an advisory lock so
   * two concurrent changes cannot both see "someone else is left".
   */
  async assertNotLastActiveHolder(userId: string, attempt: string, roleCodes: readonly string[] = ADMIN_ROLE_CODES): Promise<void> {
    const db = this.prisma.client;
    await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('admin-role-guard'))`;
    const codes = roleCodes.filter((c) => (ADMIN_ROLE_CODES as readonly string[]).includes(c));
    if (codes.length === 0) return;
    const held = await db.$queryRaw<{ code: string }[]>`
      SELECT r.code FROM user_roles ur JOIN roles r ON r.id = ur.role_id
      WHERE ur.user_id = ${userId}::uuid AND r.code = ANY(${codes}::text[]) AND r.archived_at IS NULL`;
    for (const { code } of held) {
      const others = await db.$queryRaw<{ n: bigint }[]>`
        SELECT COUNT(*)::bigint AS n FROM user_roles ur
        JOIN roles r ON r.id = ur.role_id AND r.code = ${code} AND r.archived_at IS NULL
        JOIN users u ON u.id = ur.user_id AND u.status <> 'INACTIVE'::employee_status
        WHERE ur.user_id <> ${userId}::uuid`;
      if (Number(others[0].n) === 0) {
        throw ApiError.conflict(`This is the last active ${code}; at least one must remain`, { role: code, rule: 'BR-187' }).withDenied({
          action: 'user.role.change',
          entityType: 'user',
          entityId: userId,
          input: { role: code, attempt },
        });
      }
    }
  }

  /** True when the user holds SYSTEM_ADMIN or SUPER_ADMIN. */
  async holdsAdminRole(userId: string): Promise<boolean> {
    const rows = await this.prisma.client.$queryRaw<{ n: number }[]>`
      SELECT 1 AS n FROM user_roles ur JOIN roles r ON r.id = ur.role_id
      WHERE ur.user_id = ${userId}::uuid AND r.archived_at IS NULL AND r.code = ANY(${[...ADMIN_ROLE_CODES]}::text[]) LIMIT 1`;
    return rows.length > 0;
  }
}
