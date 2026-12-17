export const ACCESS_COOKIE = 'access_token';
export const REFRESH_COOKIE = 'refresh_token';
/** Refresh cookie path: logout, change-password and the session routes receive it too (FR-AUTH-001, NFR-SEC-04). */
export const REFRESH_COOKIE_PATH = '/api/v1/auth';
export const ACCESS_COOKIE_PATH = '/';
export const JWT_ISSUER = 'outfitted-ims';

/** Roles that never hard lock (FR-AUTH-004) and whose password reset goes through the two-person flow (FR-AUTH-029). */
export const ADMIN_ROLE_CODES = ['SYSTEM_ADMIN', 'SUPER_ADMIN'] as const;
export const EMPLOYEE_ROLE_CODE = 'EMPLOYEE';
