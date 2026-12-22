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
