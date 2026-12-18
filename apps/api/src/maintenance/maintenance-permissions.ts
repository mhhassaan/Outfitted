/** Permission codes of maintenance and repairs (SRS 5.5). */
export const MaintPerm = {
  CREATE: 'tickets.create',
  READ: 'tickets.read',
  MANAGE: 'tickets.manage',
  COST_READ: 'assets.cost.read',
  REPORTS_FINANCE: 'reports.finance',
  JOBS_RUN: 'jobs.run',
} as const;

/** Cost fields are visible with assets.cost.read or reports.finance (FR-AST-011); a reporter without them sees none. */
export function canSeeTicketCost(permissions: ReadonlySet<string>): boolean {
  return permissions.has(MaintPerm.COST_READ) || permissions.has(MaintPerm.REPORTS_FINANCE);
}

export const OPEN_TICKET_STATUSES = ['OPEN', 'IN_PROGRESS', 'WAITING_VENDOR'] as const;
export const TICKET_STATUSES = ['OPEN', 'IN_PROGRESS', 'WAITING_VENDOR', 'RESOLVED', 'CLOSED', 'CANCELLED'] as const;
export const PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'] as const;
export const TICKET_TYPES = ['CORRECTIVE', 'PREVENTIVE'] as const;
