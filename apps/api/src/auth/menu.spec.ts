import { menuFor } from './menu';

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
