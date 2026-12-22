import { menuFor, withApprovalsEntry } from './menu';

describe('menuFor (FR-AUTH-022, SRS 5.1.3)', () => {
  const keys = (codes: string[]) => menuFor(new Set(codes)).map((m) => m.key);
  it('shows only the always-on entries to a user with no permissions', () => {
    expect(keys([])).toEqual(['dashboard', 'waiting', 'my-items', 'my-requests', 'scan', 'notifications']);
  });
  it('adds entries by permission', () => {
    expect(keys(['assets.read', 'employees.read'])).toEqual(expect.arrayContaining(['assets', 'employees']));
    expect(keys(['users.manage'])).toEqual(expect.arrayContaining(['settings', 'imports']));
    expect(keys(['audit.read.financial'])).toContain('audit');
    expect(keys(['employees.read'])).not.toContain('settings');
  });
  it('flags the approvals entry as dynamic', () => {
    expect(menuFor(new Set(['requests.approve'])).find((m) => m.key === 'approvals')).toMatchObject({ dynamic: true });
  });
});

describe('withApprovalsEntry (FR-REQ-047)', () => {
  const base = menuFor(new Set<string>());
  it('adds the Approvals entry in its place when the user has open approval work', () => {
    const menu = withApprovalsEntry(base, true);
    const keys = menu.map((m) => m.key);
    expect(keys).toContain('approvals');
    expect(keys.indexOf('approvals')).toBe(base.findIndex((m) => m.key === 'scan') + 1);
    expect(menu.find((m) => m.key === 'approvals')).toMatchObject({ path: '/approvals', dynamic: true });
  });
  it('leaves the menu alone without open work, or when the entry is already there', () => {
    expect(withApprovalsEntry(base, false)).toBe(base);
    const approver = menuFor(new Set(['requests.approve']));
    expect(withApprovalsEntry(approver, true)).toBe(approver);
  });
});

describe('menuFor with scopes', () => {
  const keys = (scopes: Record<string, string>) => menuFor(new Set(Object.keys(scopes)), new Map(Object.entries(scopes))).map((m) => m.key);
  it('hides Assets and Licenses from a user who only holds the OWN scope', () => {
    expect(keys({ 'assets.read': 'OWN', 'licenses.read': 'OWN' })).not.toEqual(expect.arrayContaining(['assets']));
    expect(keys({ 'assets.read': 'OWN', 'licenses.read': 'OWN' })).not.toContain('licenses');
  });
  it('keeps them for TEAM and ALL', () => {
    expect(keys({ 'assets.read': 'TEAM', 'licenses.read': 'ALL' })).toEqual(expect.arrayContaining(['assets', 'licenses']));
  });
});

describe('menuFor loans (SRS 5.1.3)', () => {
  const keys = (codes: string[]) => menuFor(new Set(codes)).map((m) => m.key);
  it('shows Loans to the Super Admin as a view-only entry', () => {
    expect(keys(['approvals.decide.any', 'assets.read'])).toContain('loans');
  });
  it('does not show Loans to a user without loans.manage', () => {
    expect(keys(['assets.read'])).not.toContain('loans');
  });
});
