import { ApiError } from '../common/api-error';
import type { Principal, Scope } from '../common/permissions';
import { canSeeLicenseCost } from '../licenses/license-permissions';

export const REPORTS_VIEW = 'reports.view';
export const REPORTS_FINANCE = 'reports.finance';

const HR = 'HR';
const IT = 'IT_ASSET_MANAGER';
const ADMIN = 'ADMIN_STORE';
const FINANCE = 'FINANCE';
const SYSTEM = 'SYSTEM_ADMIN';
const SUPER = 'SUPER_ADMIN';
const MANAGER = 'MANAGER';

interface ReportAccess {
  roles: string[];
  domains: string[];
  all?: boolean;
  licenseCost?: boolean;
  also?: string;
}

const asset = (roles: string[], all = false): ReportAccess => ({ roles, domains: ['assets.read'], all });
const finance = (...roles: string[]): ReportAccess => ({ roles, domains: [REPORTS_FINANCE] });
const stock = (...roles: string[]): ReportAccess => ({ roles, domains: ['stock.read'], all: true });
const license = (roles: string[], licenseCost = false): ReportAccess => ({ roles, domains: ['licenses.read'], licenseCost, all: licenseCost });
const people = (...roles: string[]): ReportAccess => ({ roles, domains: ['employees.read'] });
const operations = (...roles: string[]): ReportAccess => ({ roles, domains: [] });

const ACCESS = new Map<string, ReportAccess>(
  Object.entries({
    'assets-by-status': asset([IT, ADMIN, FINANCE, SYSTEM, SUPER]),
    'assets-by-holder': asset([IT, ADMIN, HR, MANAGER, SUPER]),
    'assets-by-location': asset([IT, ADMIN, SYSTEM, SUPER]),
    'asset-register': asset([IT, ADMIN, FINANCE, SYSTEM, SUPER]),
    'warranty-expiring': asset([IT, ADMIN, FINANCE, SUPER]),
    'book-value': { ...finance(FINANCE, SYSTEM, SUPER), also: 'assets.read' },
    'depreciation-schedule': { ...finance(FINANCE, SYSTEM, SUPER), also: 'assets.read' },
    'end-of-life': asset([IT, FINANCE, SUPER]),
    'loans-overdue': { roles: [IT, ADMIN, MANAGER, SUPER], domains: ['loans.manage', 'assets.read'] },
    'joiners-leavers': people(HR, IT, ADMIN, SUPER),
    'clearance-status': people(HR, IT, ADMIN, SUPER),
    'stock-levels': stock(ADMIN, IT, FINANCE, SYSTEM, SUPER),
    'stock-movements': stock(ADMIN, FINANCE, SYSTEM, SUPER),
    shrinkage: stock(ADMIN, FINANCE, SYSTEM, SUPER),
    'stock-usage-by-floor': stock(ADMIN, FINANCE, SYSTEM, SUPER),
    'license-spend': license([FINANCE, IT, SYSTEM, SUPER], true),
    'license-unused-seats': license([IT, FINANCE, SYSTEM, SUPER], true),
    'license-renewals': license([IT, FINANCE, SYSTEM, SUPER], true),
    'seat-history': license([IT, FINANCE, SYSTEM, SUPER]),
    tickets: { roles: [IT, ADMIN, FINANCE, SUPER], domains: ['tickets.read'] },
    'repeat-faults': { roles: [IT, SUPER], domains: ['tickets.read'] },
    'approvals-turnaround': operations(FINANCE, SYSTEM, IT, SUPER),
    'urgent-requests': { roles: [FINANCE, SYSTEM, IT, SUPER], domains: ['requests.read'] },
    // R23, R24 and R36 follow the report table of the SRS (owner decision 2026-12-22): IT and Admin raise these purchases and disposals.
    'purchase-spend': operations(FINANCE, IT, ADMIN, SUPER),
    disposals: operations(FINANCE, IT, SUPER),
    'register-accuracy': { roles: [IT, ADMIN, FINANCE, SUPER], domains: ['assets.audit', 'assets.read'], all: true },
    'team-equipment': asset([MANAGER, SUPER]),
    'executive-overrides': operations(SUPER, SYSTEM, FINANCE),
    'asset-ageing': asset([IT, FINANCE, SUPER]),
    'idle-assets': asset([IT, ADMIN, SUPER], true),
    'warranty-expired-in-use': asset([IT, FINANCE, SUPER], true),
    'department-spend': finance(FINANCE, SUPER, SYSTEM),
    'holdings-sheet': { ...asset([HR, IT, ADMIN, SUPER]), also: 'employees.read' },
    'year-end-snapshot': { ...finance(FINANCE, SUPER, SYSTEM), all: true },
    'seat-reclaim-candidates': license([IT, FINANCE, SYSTEM, SUPER]),
    'contracts-ending': { roles: [HR, IT, SUPER], domains: ['employees.manage'] },
    'purchase-exceptions': operations(FINANCE, ADMIN, SUPER),
  }),
);

const SCOPES: Scope[] = ['OWN', 'TEAM', 'ALL'];

function permissionScope(principal: Principal, permission: string): Scope {
  return principal.scopes?.get(permission) ?? 'OWN';
}

/** The same access decision gates catalogue entries, previews and downloads. */
export function reportScope(id: string, principal: Principal): Scope | undefined {
  const access = ACCESS.get(id);
  if (!access || !principal.roleCodes?.some((role) => access.roles.includes(role)) || !principal.permissions.has(REPORTS_VIEW)) return;
  if (access.licenseCost && !canSeeLicenseCost(principal)) return;
  const report = SCOPES.indexOf(permissionScope(principal, REPORTS_VIEW));
  const domain = access.domains.length ? Math.max(-1, ...access.domains.filter((code) => principal.permissions.has(code)).map((code) => SCOPES.indexOf(permissionScope(principal, code)))) : report;
  if (domain < 0) return;
  let scope = Math.min(report, domain);
  if (access.also) {
    if (!principal.permissions.has(access.also)) return;
    scope = Math.min(scope, SCOPES.indexOf(permissionScope(principal, access.also)));
  }
  if (access.all && SCOPES[scope] !== 'ALL') return;
  return SCOPES[scope];
}

export function requireReportScope(id: string, principal: Principal, minimum: Scope = 'OWN'): Scope {
  const scope = reportScope(id, principal);
  if (!scope || SCOPES.indexOf(scope) < SCOPES.indexOf(minimum)) throw ApiError.forbidden('You do not have access to this report');
  return scope;
}

export function holderNamesOnly(id: string, principal: Principal): boolean {
  return id === 'assets-by-holder' && !!principal.roleCodes?.includes(HR) && !principal.roleCodes.some((role) => [IT, ADMIN, MANAGER, SUPER].includes(role));
}
