/**
 * Permission catalogue and default roles as code (SRS 5.5, 4.9.10). This file is the single source of truth:
 * the seed, the role editor, the route inventory test and T-43 all read it. Codes are fixed in code; which
 * roles hold them, and at which scope, is data (the seed writes the defaults below, SYSTEM_ADMIN edits them).
 */
export type PermScope = 'OWN' | 'TEAM' | 'ALL';

export type DefaultRoleCode = 'EMPLOYEE' | 'MANAGER' | 'HR' | 'IT_ASSET_MANAGER' | 'ADMIN_STORE' | 'FINANCE' | 'SYSTEM_ADMIN' | 'SUPER_ADMIN';

export interface PermissionDef {
  code: string;
  /** First part of the code (Permission.resource). */
  resource: string;
  /** Rest of the code (Permission.action). */
  action: string;
  /** Shown in the role editor, at most 200 characters. */
  description: string;
  /** Role editor group. */
  module: string;
  /** Scopes a role may give. `['ALL']` means "no scope applies" (SRS "Any" or ALL only). */
  scopesAllowed: readonly PermScope[];
  /** True where OWN or TEAM make sense (Permission.supportsScope). */
  supportsScope: boolean;
  /** BR-176: only SUPER_ADMIN may hold it. */
  protected: boolean;
}

export interface RolePermissionDef {
  code: string;
  scope: PermScope;
}

export interface DefaultRoleDef {
  code: DefaultRoleCode;
  name: string;
  description: string;
  permissions: readonly RolePermissionDef[];
}

/** BR-176 / FR-CFG-029 / NFR-SEC-31: held only by SUPER_ADMIN, in role data and everywhere else. */
export const PROTECTED_PERMISSIONS = ['approvals.decide.any', 'approvals.override', 'superadmin.manage'] as const;
export const PROTECTED_ROLE_CODE = 'SUPER_ADMIN';

/** SRS 5.5 rule 2: can never be removed from the last role that grants them to an active user (409 CONFLICT). */
export const LAST_HOLDER_PERMISSIONS = ['settings.manage', 'users.manage', 'roles.manage'] as const;

const MODULES: Record<string, string> = {
  assets: 'Assets',
  loans: 'Assets',
  licenses: 'Licenses',
  requests: 'Requests and approvals',
  delegations: 'Requests and approvals',
  approvals: 'Requests and approvals',
  stock: 'Stock',
  tickets: 'Maintenance',
  purchases: 'Purchasing',
  disposals: 'Disposal',
  employees: 'People',
  clearance: 'People',
  reports: 'Reports',
  users: 'Administration',
  roles: 'Administration',
  settings: 'Administration',
  jobs: 'Administration',
  superadmin: 'Administration',
  vendors: 'Master data',
  catalogue: 'Master data',
  attachments: 'Master data',
  audit: 'Audit',
};

type Holder = 'E' | 'M' | 'H' | 'IT' | 'AS' | 'F' | 'SA' | 'SU';
const HOLDER_ROLE: Record<Holder, DefaultRoleCode> = {
  E: 'EMPLOYEE',
  M: 'MANAGER',
  H: 'HR',
  IT: 'IT_ASSET_MANAGER',
  AS: 'ADMIN_STORE',
  F: 'FINANCE',
  SA: 'SYSTEM_ADMIN',
  SU: 'SUPER_ADMIN',
};

/** `'E:OWN M:TEAM H IT'`: a bare holder gets ALL. Mirrors the "Default roles holding it" column of 5.5. */
function parseHolders(spec: string): [DefaultRoleCode, PermScope][] {
  return spec
    .split(/\s+/)
    .filter(Boolean)
    .map((t) => {
      const [h, s] = t.split(':');
      return [HOLDER_ROLE[h as Holder], (s as PermScope | undefined) ?? 'ALL'];
    });
}

interface Row {
  code: string;
  description: string;
  scopes: readonly PermScope[];
  holders: string;
}

const ALL: readonly PermScope[] = ['ALL'];
const OTA: readonly PermScope[] = ['OWN', 'TEAM', 'ALL'];

/** Rows of SRS 5.5, in the order of the table. */
const ROWS: readonly Row[] = [
  { code: 'assets.read', description: 'View assets, history, depreciation', scopes: OTA, holders: 'E:OWN M:TEAM H IT AS F SA SU' },
  { code: 'assets.create', description: 'Register assets, generate tags (domain limit for IT and Admin)', scopes: ALL, holders: 'IT AS SA' },
  { code: 'assets.update', description: 'Edit asset data, change status, report lost (domain limit for IT and Admin)', scopes: ALL, holders: 'IT AS SA' },
  { code: 'assets.assign', description: 'Assign, transfer, void, move, return and check in assets (domain limit for IT and Admin)', scopes: ALL, holders: 'IT AS SA' },
  { code: 'assets.label', description: 'Print QR labels in bulk', scopes: ALL, holders: 'IT AS SA' },
  { code: 'assets.cost.read', description: 'See purchase cost, tax, salvage and book value, and open INVOICE attachments', scopes: ALL, holders: 'IT AS F SA SU' },
  { code: 'assets.audit', description: 'Run physical audit sessions (scan tags per floor)', scopes: ALL, holders: 'IT AS SA' },
  { code: 'assets.import', description: 'Import assets from CSV through the import wizard', scopes: ALL, holders: 'IT AS SA' },
  { code: 'loans.manage', description: 'Check out, extend, return, mark lost and resolve pool loans, fulfil reservations', scopes: ALL, holders: 'IT AS SA' },
  { code: 'licenses.read', description: 'View licenses and seats', scopes: OTA, holders: 'E:OWN M:TEAM H IT F SA SU' },
  { code: 'licenses.manage', description: 'Create and edit licenses', scopes: ALL, holders: 'IT SA' },
  { code: 'licenses.assign', description: 'Assign and revoke seats, record last used, reclaim unused seats', scopes: ALL, holders: 'IT SA' },
  { code: 'licenses.renew', description: 'Record a license renewal and approve a renewal over the Setting limit', scopes: ALL, holders: 'IT F SA' },
  { code: 'requests.create', description: 'Create and submit own requests, cancel own, reserve a pool laptop', scopes: ['OWN'], holders: 'E:OWN SA:OWN' },
  { code: 'requests.create.onbehalf', description: 'Log a walk-up request for another user', scopes: ALL, holders: 'IT AS H SA' },
  { code: 'requests.read', description: 'View requests', scopes: OTA, holders: 'E:OWN M:TEAM H IT AS F SA SU' },
  { code: 'requests.approve', description: 'Open the approvals inbox, decide assigned steps, delegate (authority comes from the chain)', scopes: ALL, holders: 'M F AS SA SU' },
  { code: 'requests.fulfil', description: 'Fulfil approved requests, issue loaners (domain limit for IT and Admin)', scopes: ALL, holders: 'IT AS SA' },
  { code: 'delegations.manage', description: 'Create or end a delegation for another approver', scopes: ALL, holders: 'SA' },
  { code: 'stock.read', description: 'View stock levels and movements', scopes: ALL, holders: 'IT AS F SA SU' },
  { code: 'stock.issue', description: 'Receive, issue, bulk issue and transfer stock', scopes: ALL, holders: 'AS SA' },
  { code: 'stock.adjust', description: 'Create stock adjustments and reverse a wrong receipt or issue', scopes: ALL, holders: 'AS SA' },
  { code: 'stock.approve', description: 'Approve stock adjustments over the limits', scopes: ALL, holders: 'AS F SA SU' },
  { code: 'stock.count', description: 'Create and submit stock counts', scopes: ALL, holders: 'AS SA' },
  { code: 'tickets.create', description: 'Report a fault on an asset', scopes: ['OWN', 'ALL'], holders: 'E:OWN IT AS SA' },
  { code: 'tickets.read', description: 'View maintenance tickets', scopes: OTA, holders: 'E:OWN M:TEAM IT AS F SA SU' },
  { code: 'tickets.manage', description: 'Triage, update and close tickets, manage schedules, issue loaners', scopes: ALL, holders: 'IT AS SA' },
  { code: 'purchases.read', description: 'View purchase requests, orders and receipts', scopes: ['OWN', 'ALL'], holders: 'M:OWN IT AS F SA SU' },
  { code: 'purchases.create', description: 'Create purchase requests and orders, attach quotes', scopes: ['OWN', 'ALL'], holders: 'M:OWN IT AS SA' },
  { code: 'purchases.approve', description: 'Needed with requests.approve to decide a PURCHASE step', scopes: ALL, holders: 'M F SU SA' },
  { code: 'purchases.receive', description: 'Record goods receipts, short-close a PO, reverse a receipt, manage vendor returns', scopes: ALL, holders: 'AS SA' },
  { code: 'disposals.read', description: 'View disposals', scopes: ALL, holders: 'IT AS F SA SU' },
  { code: 'disposals.propose', description: 'Propose, record wipe and complete disposals', scopes: ALL, holders: 'IT AS SA' },
  { code: 'disposals.approve', description: 'Approve disposals and write-offs', scopes: ALL, holders: 'F SU SA' },
  { code: 'employees.read', description: 'View people (the employee directory)', scopes: OTA, holders: 'E:OWN M:TEAM H IT AS F SA SU' },
  { code: 'employees.manage', description: 'Create and edit employees, joiner, leaver and mover events, reassign reports', scopes: ALL, holders: 'H SA SU' },
  { code: 'clearance.signoff', description: 'Sign off clearance as IT or Admin, clear a leaver', scopes: ALL, holders: 'IT AS SA' },
  { code: 'reports.view', description: 'Open reports (a domain permission is also needed)', scopes: ['TEAM', 'ALL'], holders: 'M:TEAM H IT AS F SA SU' },
  { code: 'reports.finance', description: 'Cost, depreciation, book value, purchase and disposal reports', scopes: ALL, holders: 'F SA SU' },
  { code: 'users.manage', description: 'Manage accounts, assign ordinary roles, unlock, reset passwords, end sessions, propose admin changes', scopes: ALL, holders: 'SA SU' },
  { code: 'roles.manage', description: 'Create and edit roles and their permissions', scopes: ALL, holders: 'SA' },
  { code: 'vendors.manage', description: 'Create, edit and archive vendors', scopes: ALL, holders: 'IT AS SA' },
  { code: 'catalogue.manage', description: 'Create, edit and archive item models', scopes: ALL, holders: 'IT AS SA' },
  { code: 'attachments.manage', description: 'Upload and remove attachments on any record the user can read', scopes: ALL, holders: 'IT AS F SA' },
  { code: 'settings.manage', description: 'Manage categories, fields, locations, rules, kits, request types, limits and approver positions', scopes: ALL, holders: 'SA' },
  { code: 'audit.read', description: 'Search the audit log and open the per-user, per-record, custody and verification views', scopes: ALL, holders: 'SA SU' },
  { code: 'audit.read.financial', description: 'Read audit rows of financial entities only (read only, no export)', scopes: ALL, holders: 'F SA SU' },
  { code: 'audit.export', description: 'Export the audit log to CSV (reason required, audited)', scopes: ALL, holders: 'SA SU' },
  { code: 'jobs.run', description: 'Trigger scheduled jobs on demand, read job runs, reset seed data outside production', scopes: ALL, holders: 'SA' },
  { code: 'approvals.decide.any', description: 'Decide the current step of any approval chain in place of the approver. Protected (BR-176)', scopes: ALL, holders: 'SU' },
  { code: 'approvals.override', description: 'Executive override: approve ahead and skip remaining steps with a reason. Protected (BR-176)', scopes: ALL, holders: 'SU' },
  { code: 'superadmin.manage', description: 'Propose a grant or removal of the SUPER_ADMIN role (two-person rule). Protected (BR-176)', scopes: ALL, holders: 'SU' },
  { code: 'settings.read', description: 'View settings, approval rules, limits, approver positions, roles and permissions without changing them', scopes: ALL, holders: 'SA SU' },
];

export const PERMISSION_CATALOGUE: readonly PermissionDef[] = ROWS.map((r) => {
  const dot = r.code.indexOf('.');
  const resource = r.code.slice(0, dot);
  return {
    code: r.code,
    resource,
    action: r.code.slice(dot + 1),
    description: r.description,
    module: MODULES[resource] ?? 'Other',
    scopesAllowed: r.scopes,
    supportsScope: r.scopes.some((s) => s !== 'ALL'),
    protected: (PROTECTED_PERMISSIONS as readonly string[]).includes(r.code),
  };
});

const BY_CODE = new Map(PERMISSION_CATALOGUE.map((p) => [p.code, p]));

export function findPermission(code: string): PermissionDef | undefined {
  return BY_CODE.get(code);
}

export function isProtectedPermission(code: string): boolean {
  return (PROTECTED_PERMISSIONS as readonly string[]).includes(code);
}

const ROLE_META: Record<DefaultRoleCode, { name: string; description: string }> = {
  EMPLOYEE: { name: 'Employee', description: 'Every user: own assets, licenses, requests and tickets.' },
  MANAGER: { name: 'Manager', description: 'Team view, approvals inbox, purchase requests for the team.' },
  HR: { name: 'HR', description: 'People: joiners, leavers, movers and the directory.' },
  IT_ASSET_MANAGER: { name: 'IT Asset Manager', description: 'IT assets, licenses, loans, tickets and disposals (IT categories).' },
  ADMIN_STORE: { name: 'Admin and Store', description: 'Non-IT assets, stock, purchasing receipts and disposals.' },
  FINANCE: { name: 'Finance', description: 'Costs, depreciation, financial approvals and financial audit rows.' },
  SYSTEM_ADMIN: { name: 'System Admin', description: 'Technical configuration, users and roles. Every code except the three protected ones.' },
  SUPER_ADMIN: { name: 'Super Admin (Executive)', description: 'The CEO: sees everything, approves anything, manages people. Holds the protected codes.' },
};

export const DEFAULT_ROLE_CODES = Object.keys(ROLE_META) as DefaultRoleCode[];

/** The eight default roles with the permissions and scopes of SRS 5.5 (their own column only, EMPLOYEE codes are not repeated). */
export const DEFAULT_ROLES: readonly DefaultRoleDef[] = DEFAULT_ROLE_CODES.map((code) => ({
  code,
  ...ROLE_META[code],
  permissions: ROWS.flatMap((r) =>
    parseHolders(r.holders)
      .filter(([role]) => role === code)
      .map(([, scope]) => ({ code: r.code, scope })),
  ),
}));

export function defaultRole(code: DefaultRoleCode): DefaultRoleDef {
  return DEFAULT_ROLES.find((r) => r.code === code) as DefaultRoleDef;
}

/** Roles whose identity (code, name, isSystem) never changes and that cannot be archived or deleted. */
export const SYSTEM_ROLE_CODES: readonly string[] = DEFAULT_ROLE_CODES;
