/** Permission codes of pool loans and reservations (SRS 5.5). */
export const LoanPerm = {
  MANAGE: 'loans.manage',
  READ: 'assets.read',
  REQUEST: 'requests.create',
  JOBS_RUN: 'jobs.run',
} as const;

export const DATA_WIPE_METHODS = ['CLEAR', 'PURGE', 'DESTROY', 'NOT_APPLICABLE'] as const;
export const CONDITIONS = ['NEW', 'GOOD', 'FAIR', 'DAMAGED', 'MISSING_PARTS'] as const;
export const LOAN_STATUSES = ['RESERVED', 'ACTIVE', 'EXTENDED', 'RETURNED', 'OVERDUE', 'LOST', 'CANCELLED'] as const;
export const RESERVATION_STATUSES = ['WAITING', 'OFFERED', 'FULFILLED', 'CANCELLED', 'EXPIRED'] as const;
export const DAMAGED_CONDITIONS = ['DAMAGED', 'MISSING_PARTS'] as const;
