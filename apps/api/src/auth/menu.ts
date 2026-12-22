/**
 * Default navigation (SRS 5.1.3). An entry shows when the user holds ANY of `needs`, or always when `needs` is
 * null. Entries that depend on live data (Approvals for a pending step or an active delegation, UI-005) are
 * flagged `dynamic`: the web app adds them when the inbox says so.
 */
export interface MenuDefinition {
  key: string;
  label: string;
  path: string;
  needs: readonly string[] | null;
  dynamic?: boolean;
  /** Hidden for a user whose only grant of the permission is scope OWN: they reach their own records through My items (SRS 5.1.3). */
  hideForOwn?: boolean;
}

export const MENU: readonly MenuDefinition[] = [
  { key: 'dashboard', label: 'Dashboard', path: '/dashboard', needs: null },
  { key: 'waiting', label: 'Waiting for me', path: '/waiting', needs: null },
  { key: 'my-items', label: 'My items', path: '/my-items', needs: null },
  { key: 'my-requests', label: 'My requests', path: '/my-requests', needs: null },
  { key: 'scan', label: 'Scan', path: '/scan', needs: null },
  { key: 'approvals', label: 'Approvals', path: '/approvals', needs: ['requests.approve'], dynamic: true },
  { key: 'fulfilment', label: 'Request queue', path: '/fulfilment', needs: ['requests.fulfil'] },
  { key: 'assets', label: 'Assets', path: '/assets', needs: ['assets.read'], hideForOwn: true },
  { key: 'loans', label: 'Loans', path: '/loans', needs: ['loans.manage', 'approvals.decide.any'] },
  { key: 'employees', label: 'Employees', path: '/employees', needs: ['employees.read'] },
  { key: 'contracts', label: 'Contracts ending', path: '/employees/contracts', needs: ['employees.manage'] },
  { key: 'clearances', label: 'Clearances', path: '/clearances', needs: ['clearance.signoff', 'employees.manage'] },
  { key: 'licenses', label: 'Licenses', path: '/licenses', needs: ['licenses.read'], hideForOwn: true },
  { key: 'stock', label: 'Stock', path: '/stock', needs: ['stock.read'] },
  { key: 'tickets', label: 'Tickets', path: '/tickets', needs: ['tickets.read'] },
  { key: 'purchases', label: 'Purchases', path: '/purchases', needs: ['purchases.read'] },
  { key: 'disposals', label: 'Disposals', path: '/disposals', needs: ['disposals.read'] },
  { key: 'imports', label: 'Imports', path: '/imports', needs: ['employees.manage', 'users.manage', 'vendors.manage', 'settings.manage', 'licenses.manage', 'stock.issue', 'assets.import'] },
  { key: 'reports', label: 'Reports', path: '/reports', needs: ['reports.view'] },
  { key: 'notifications', label: 'Notifications', path: '/notifications', needs: null },
  { key: 'audit', label: 'Audit log', path: '/audit', needs: ['audit.read', 'audit.read.financial'] },
  { key: 'settings', label: 'Settings', path: '/settings', needs: ['settings.manage', 'settings.read', 'users.manage', 'roles.manage', 'catalogue.manage', 'vendors.manage'] },
  { key: 'system', label: 'System status', path: '/settings/status', needs: ['settings.read'] },
];

export function menuFor(permissions: ReadonlySet<string>, scopes?: ReadonlyMap<string, string>): { key: string; label: string; path: string; dynamic?: boolean }[] {
  const reaches = (m: MenuDefinition) => m.needs === null || m.needs.some((c) => permissions.has(c) && !(m.hideForOwn && (scopes?.get(c) ?? 'ALL') === 'OWN'));
  return MENU.filter(reaches).map(({ key, label, path, dynamic }) => ({
    key,
    label,
    path,
    ...(dynamic ? { dynamic } : {}),
  }));
}

/**
 * FR-REQ-047: the Approvals entry is also shown to people who hold an open approval step or an active delegation
 * without `requests.approve` (fallback approver, escalation target, delegate). It goes where the entry sits in MENU.
 */
export function withApprovalsEntry<T extends { key: string }>(menu: T[], hasInboxAccess: boolean): (T | { key: string; label: string; path: string; dynamic: true })[] {
  if (!hasInboxAccess || menu.some((m) => m.key === 'approvals')) return menu;
  const entry = MENU.find((m) => m.key === 'approvals');
  if (!entry) return menu;
  const order = MENU.map((m) => m.key);
  const at = menu.findIndex((m) => order.indexOf(m.key) > order.indexOf('approvals'));
  const added = { key: entry.key, label: entry.label, path: entry.path, dynamic: true as const };
  return at === -1 ? [...menu, added] : [...menu.slice(0, at), added, ...menu.slice(at)];
}
