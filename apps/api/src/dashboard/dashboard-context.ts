import { localYmd } from '../approvals/working-days';
import { scopeFor, scopeWhere } from '../auth/scope';
import type { Principal } from '../common/permissions';

export const DAY = 86_400_000;
export const PREVIEW = 5;

const RANK = { OWN: 0, TEAM: 1, ALL: 2 } as const;

export function dashboardContext(principal: Principal, now: Date) {
  const day = new Date(`${localYmd(now)}T00:00:00Z`);
  const monthStart = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), 1));
  const reportScope = scopeFor(principal, 'reports.view');
  return {
    principal,
    now,
    day,
    monthStart,
    daysFromToday: (days: number) => new Date(day.getTime() + days * DAY),
    daysAgo: (days: number) => new Date(now.getTime() - days * DAY),
    has: (permission: string) => principal.permissions.has(permission),
    scope: (permission: string) => {
      const domain = scopeFor(principal, permission);
      return domain && reportScope && RANK[reportScope] < RANK[domain] ? reportScope : domain;
    },
  };
}

export type DashboardContext = ReturnType<typeof dashboardContext>;

export function ownerWhere(ctx: DashboardContext, permission: string, ownerIdField: string, ownerRelation?: string) {
  const scope = ctx.scope(permission);
  return scope ? scopeWhere(scope, ctx.principal.userId, { ownerIdField, ownerRelation }) : { id: { in: [] } };
}
