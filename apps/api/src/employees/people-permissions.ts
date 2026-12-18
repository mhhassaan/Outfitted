/** Permission codes used by the people slice (SRS 5.5). All of them exist in the permission catalogue. */
export const PeoplePerm = {
  EMPLOYEES_READ: 'employees.read',
  EMPLOYEES_MANAGE: 'employees.manage',
  CLEARANCE_SIGNOFF: 'clearance.signoff',
  ASSETS_ASSIGN: 'assets.assign',
  ASSETS_READ: 'assets.read',
  ASSETS_COST_READ: 'assets.cost.read',
  LICENSES_ASSIGN: 'licenses.assign',
  LOANS_MANAGE: 'loans.manage',
  TICKETS_MANAGE: 'tickets.manage',
  REQUESTS_APPROVE: 'requests.approve',
} as const;

export const ROLE_IT = 'IT_ASSET_MANAGER';
export const ROLE_ADMIN = 'ADMIN_STORE';
export const ROLE_HR = 'HR';
export const ROLE_SYSTEM_ADMIN = 'SYSTEM_ADMIN';

/** Statuses of an event that can still change. */
export const OPEN_EVENT_STATUSES = ['PLANNED', 'IN_PROGRESS'] as const;

export const dateOnly = (d: Date | null | undefined): string | null => (d ? d.toISOString().slice(0, 10) : null);
export const toDate = (s: string | null | undefined): Date | null => (s ? new Date(`${s}T00:00:00.000Z`) : null);
export const addDays = (d: Date, n: number): Date => new Date(d.getTime() + n * 86_400_000);

/** Calendar date (YYYY-MM-DD) of an instant in an IANA time zone. */
export function localDate(at: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
}
