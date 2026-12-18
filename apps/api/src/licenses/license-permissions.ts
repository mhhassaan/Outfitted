/** Permission codes of software licenses (SRS 5.5). */
export const LicPerm = {
  READ: 'licenses.read',
  MANAGE: 'licenses.manage',
  ASSIGN: 'licenses.assign',
  RENEW: 'licenses.renew',
  REPORTS_VIEW: 'reports.view',
  REPORTS_FINANCE: 'reports.finance',
  COST_READ: 'assets.cost.read',
  SETTINGS_MANAGE: 'settings.manage',
  JOBS_RUN: 'jobs.run',
} as const;

export const LICENSE_TYPES = ['PER_SEAT', 'PER_ACCOUNT', 'USAGE_BASED', 'SERVER'] as const;
export const BILLING_CYCLES = ['MONTHLY', 'YEARLY', 'ONE_TIME'] as const;
export const LICENSE_STATUSES = ['ACTIVE', 'EXPIRED'] as const;
export const RENEWAL_STATUSES = ['PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'CANCELLED', 'APPLIED'] as const;

/** Types that allow several open seats of one license for the same holder (BR-097). */
export const MULTI_SEAT_TYPES: readonly string[] = ['SERVER', 'PER_ACCOUNT'];

/** Cost figures are shown to these holders only (UI-021); IT who edits a license needs to see what they edit. */
export function canSeeLicenseCost(p: { permissions: ReadonlySet<string> }): boolean {
  return [LicPerm.COST_READ, LicPerm.REPORTS_FINANCE, LicPerm.MANAGE, LicPerm.RENEW].some((c) => p.permissions.has(c));
}
