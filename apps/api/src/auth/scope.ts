import { Prisma } from '@prisma/client';
import { ApiError } from '../common/api-error';
import type { Principal, Scope } from '../common/permissions';

export type { Scope };

const RANK: Record<Scope, number> = { OWN: 0, TEAM: 1, ALL: 2 };

/** Widest of several scopes (FR-AUTH-021: union of roles, widest scope per permission code). */
export function widestScope(scopes: Iterable<Scope>): Scope | null {
  let best: Scope | null = null;
  for (const s of scopes) if (best === null || RANK[s] > RANK[best]) best = s;
  return best;
}

type ScopeSource = Pick<Principal, 'permissions' | 'scopes'>;

/**
 * Scope of one permission for the caller (FR-AUTH-013): OWN, TEAM or ALL, or null when the caller does not
 * hold the code. A principal that carries no scope map (test principals) is treated as OWN, never ALL,
 * so a missing map fails closed.
 */
export function scopeFor(user: ScopeSource, permission: string): Scope | null {
  if (!user.permissions.has(permission)) return null;
  return user.scopes?.get(permission) ?? 'OWN';
}

/** Like scopeFor but throws 403 FORBIDDEN when the permission is not held. */
export function requireScope(user: ScopeSource, permission: string): Scope {
  const s = scopeFor(user, permission);
  if (s === null) throw ApiError.forbidden('Missing permission', { required: [permission] });
  return s;
}

export interface ScopeFields {
  /** Scalar column holding the owner's user id (for example `userId`, `holderId`). For the User table itself use `id`. */
  ownerIdField: string;
  /** Relation to the owner User (for example `user`), needed for TEAM. Omit for the User table (uses `id` and `managerId`). */
  ownerRelation?: string;
}

/**
 * Prisma `where` fragment for a scope (FR-AUTH-013, NFR-SEC-11). TEAM = the caller and the users whose
 * `managerId` is the caller. Combine with AND into the list query; an id lookup that finds nothing
 * inside the fragment is a 404, never a 403.
 *
 *   prisma.client.assignment.findMany({ where: { AND: [scopeWhere('TEAM', me, { ownerIdField: 'userId', ownerRelation: 'user' }), filters] } })
 *   prisma.client.user.findMany({ where: scopeWhere(scope, me, { ownerIdField: 'id' }) })
 */
export function scopeWhere(scope: Scope, callerId: string, f: ScopeFields): Record<string, unknown> {
  switch (scope) {
    case 'ALL':
      return {};
    case 'OWN':
      return { [f.ownerIdField]: callerId };
    case 'TEAM': {
      if (f.ownerIdField === 'id' && !f.ownerRelation) return { OR: [{ id: callerId }, { managerId: callerId }] };
      if (!f.ownerRelation) throw new Error('scopeWhere TEAM needs ownerRelation for a table other than users');
      return { OR: [{ [f.ownerIdField]: callerId }, { [f.ownerRelation]: { managerId: callerId } }] };
    }
  }
}

/** Raw SQL variant of scopeWhere for `$queryRaw` lists. `column` is a trusted identifier, for example `a.holder_id`. */
export function scopeSql(scope: Scope, callerId: string, column: Prisma.Sql): Prisma.Sql {
  switch (scope) {
    case 'ALL':
      return Prisma.sql`TRUE`;
    case 'OWN':
      return Prisma.sql`${column} = ${callerId}::uuid`;
    case 'TEAM':
      return Prisma.sql`(${column} = ${callerId}::uuid OR ${column} IN (SELECT id FROM users WHERE manager_id = ${callerId}::uuid))`;
  }
}
