import { ExecutionContext, SetMetadata, applyDecorators } from '@nestjs/common';

export const PUBLIC_KEY = 'auth.public';
export const PERMISSIONS_KEY = 'auth.permissions';

/** Permission codes used by the foundation phase (the full catalogue is SRS 5.5). */
export const Perm = {
  AUDIT_READ: 'audit.read',
  AUDIT_READ_FINANCIAL: 'audit.read.financial',
  AUDIT_EXPORT: 'audit.export',
  JOBS_RUN: 'jobs.run',
  SETTINGS_READ: 'settings.read',
  SETTINGS_MANAGE: 'settings.manage',
  USERS_MANAGE: 'users.manage',
  EMPLOYEES_MANAGE: 'employees.manage',
  EMPLOYEES_READ: 'employees.read',
  SUPERADMIN_MANAGE: 'superadmin.manage',
  ROLES_MANAGE: 'roles.manage',
} as const;

export const AUTHENTICATED_KEY = 'auth.authenticated';
export const ALLOW_PASSWORD_CHANGE_PENDING_KEY = 'auth.allowPasswordChangePending';

/**
 * Route needs a signed-in user but no permission code ("Any" in the SRS endpoint tables: /auth/me, own
 * sessions, change-password). Routes with this marker must still scope their data to the caller.
 */
export const Authenticated = () => SetMetadata(AUTHENTICATED_KEY, true);

/** Route stays reachable while `mustChangePassword` is true (FR-AUTH-028): change-password, logout, me. */
export const AllowWhilePasswordChangePending = () => SetMetadata(ALLOW_PASSWORD_CHANGE_PENDING_KEY, true);

/** Record scope of a permission (FR-AUTH-013). */
export type Scope = 'OWN' | 'TEAM' | 'ALL';

/** Route needs no login: login, refresh, password reset and the two health paths only (NFR-SEC-10). */
export const Public = () => SetMetadata(PUBLIC_KEY, true);

/**
 * Route needs any ONE of the listed permission codes (NFR-SEC-10). A route with neither this nor
 * `@Public()` is refused by the global PermissionGuard, so a forgotten guard fails closed.
 */
export const RequirePermission = (...codes: string[]) => SetMetadata(PERMISSIONS_KEY, codes);

/** Authenticated caller as the auth phase resolves it from the verified access token. */
export interface Principal {
  userId: string;
  name: string;
  /** Refresh token family id (FR-AUD-019). */
  sessionId: string | null;
  permissions: ReadonlySet<string>;
  /** Widest scope per held permission code (union of roles, FR-AUTH-021). Absent on test principals. */
  scopes?: ReadonlyMap<string, Scope>;
  /** Role codes of the caller. */
  roleCodes?: readonly string[];
  onBehalfOfId?: string | null;
}

/**
 * Authentication and permission lookup, supplied by the auth phase (JWT cookie verification, permission
 * cache, mustChangePassword gate). The foundation binds a deny-all implementation, so no route is
 * reachable until auth replaces it:
 *
 *   { provide: PermissionChecker, useClass: JwtPermissionChecker }
 */
export abstract class PermissionChecker {
  /** Return the principal or throw ApiError UNAUTHENTICATED. Must not check route permissions. */
  abstract authenticate(request: unknown, context: ExecutionContext): Promise<Principal>;
}

export { applyDecorators };
