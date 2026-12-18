import type { Prisma } from '@prisma/client';
import type { Principal, Scope } from '../common/permissions';
import { ApiError } from '../common/api-error';

/**
 * Row scope of assets.read (FR-AST-014): OWN is an asset the caller holds (current holder or open assignment),
 * TEAM adds the direct reports' items, ALL is everything. Used for list and detail; outside it the answer is 404.
 */
export function assetScopeWhere(scope: Scope, callerId: string): Prisma.AssetWhereInput {
  switch (scope) {
    case 'ALL':
      return {};
    case 'OWN':
      return { OR: [{ currentHolderId: callerId }, { assignmentsByAsset: { some: { returnedAt: null, userId: callerId } } }] };
    case 'TEAM':
      return {
        OR: [
          { currentHolderId: callerId },
          { currentHolder: { is: { managerId: callerId } } },
          { assignmentsByAsset: { some: { returnedAt: null, user: { is: { OR: [{ id: callerId }, { managerId: callerId }] } } } } },
        ],
      };
  }
}

const ADMIN_ROLES = ['SYSTEM_ADMIN', 'SUPER_ADMIN'];

/**
 * Category domain limit (FR-AST-004): the first `managedByRoleId` found on the category or its ancestors names the
 * role that may create and change its assets. System administrators may touch every category. A category with
 * no managing role anywhere up the chain is open to every holder of the permission.
 */
export function canManageCategory(principal: Pick<Principal, 'roleCodes'>, managingRoleCode: string | null): boolean {
  if (managingRoleCode === null) return true;
  const roles = principal.roleCodes ?? [];
  return roles.some((r) => ADMIN_ROLES.includes(r)) || roles.includes(managingRoleCode);
}

export function assertCanManageCategory(principal: Pick<Principal, 'roleCodes'>, managingRoleCode: string | null, categoryName: string): void {
  if (!canManageCategory(principal, managingRoleCode)) {
    throw ApiError.forbidden('Your role does not manage assets of this category', { category: categoryName, managedBy: managingRoleCode });
  }
}
