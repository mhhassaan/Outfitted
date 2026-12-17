import { Perm } from '../common/permissions';
import { DEFAULT_ROLES, LAST_HOLDER_PERMISSIONS, PERMISSION_CATALOGUE, PROTECTED_PERMISSIONS, defaultRole, findPermission, isProtectedPermission } from './permission-catalogue';
import { deriveRoleCode } from './roles.service';

const codesOf = (role: Parameters<typeof defaultRole>[0]) => defaultRole(role).permissions.map((p) => p.code);

describe('permission catalogue (SRS 5.5)', () => {
  it('has 53 unique codes, 3 protected, and valid shapes', () => {
    expect(PERMISSION_CATALOGUE).toHaveLength(53);
    expect(new Set(PERMISSION_CATALOGUE.map((p) => p.code)).size).toBe(53);
    expect(
      PERMISSION_CATALOGUE.filter((p) => p.protected)
        .map((p) => p.code)
        .sort(),
    ).toEqual([...PROTECTED_PERMISSIONS].sort());
    for (const p of PERMISSION_CATALOGUE) {
      expect(p.code).toMatch(/^[a-z]+(\.[a-z]+)+$/);
      expect(p.code.length).toBeLessThanOrEqual(60);
      expect(p.description.length).toBeGreaterThan(5);
      expect(p.description.length).toBeLessThanOrEqual(200);
      expect(p.module).not.toBe('Other');
      expect(p.code.startsWith(`${p.resource}.`)).toBe(true);
      expect(p.supportsScope).toBe(p.scopesAllowed.some((s) => s !== 'ALL'));
    }
  });

  it('knows every code the foundation and auth phases use', () => {
    for (const code of Object.values(Perm)) expect(findPermission(code)).toBeDefined();
    for (const code of LAST_HOLDER_PERMISSIONS) expect(findPermission(code)).toBeDefined();
  });

  it('has the eight default roles with the counts of SRS 5.5', () => {
    expect(DEFAULT_ROLES.map((r) => r.code)).toEqual(['EMPLOYEE', 'MANAGER', 'HR', 'IT_ASSET_MANAGER', 'ADMIN_STORE', 'FINANCE', 'SYSTEM_ADMIN', 'SUPER_ADMIN']);
    const count = Object.fromEntries(DEFAULT_ROLES.map((r) => [r.code, r.permissions.length]));
    expect(count).toEqual({ EMPLOYEE: 7, MANAGER: 10, HR: 7, IT_ASSET_MANAGER: 30, ADMIN_STORE: 32, FINANCE: 18, SYSTEM_ADMIN: 50, SUPER_ADMIN: 24 });
  });

  it('gives every default scope that the code allows', () => {
    for (const r of DEFAULT_ROLES) {
      for (const g of r.permissions) expect(findPermission(g.code)?.scopesAllowed).toContain(g.scope);
    }
  });

  it('EMPLOYEE holds the seven own-scope codes', () => {
    expect(defaultRole('EMPLOYEE').permissions).toEqual(
      expect.arrayContaining([
        { code: 'assets.read', scope: 'OWN' },
        { code: 'licenses.read', scope: 'OWN' },
        { code: 'requests.create', scope: 'OWN' },
        { code: 'requests.read', scope: 'OWN' },
        { code: 'tickets.create', scope: 'OWN' },
        { code: 'tickets.read', scope: 'OWN' },
        { code: 'employees.read', scope: 'OWN' },
      ]),
    );
  });

  it('SYSTEM_ADMIN holds every code except the three protected ones', () => {
    const sa = new Set(codesOf('SYSTEM_ADMIN'));
    const expected = PERMISSION_CATALOGUE.filter((p) => !p.protected).map((p) => p.code);
    expect([...sa].sort()).toEqual(expected.sort());
    expect(sa.has('settings.manage')).toBe(true);
  });

  it('SUPER_ADMIN holds exactly the 24 codes of rule 11 and no technical configuration', () => {
    const su = codesOf('SUPER_ADMIN').sort();
    expect(su).toEqual(
      [
        'assets.read',
        'assets.cost.read',
        'licenses.read',
        'requests.read',
        'requests.approve',
        'stock.read',
        'stock.approve',
        'tickets.read',
        'purchases.read',
        'purchases.approve',
        'disposals.read',
        'disposals.approve',
        'employees.read',
        'employees.manage',
        'reports.view',
        'reports.finance',
        'users.manage',
        'settings.read',
        'audit.read',
        'audit.read.financial',
        'audit.export',
        'approvals.decide.any',
        'approvals.override',
        'superadmin.manage',
      ].sort(),
    );
    for (const c of ['settings.manage', 'roles.manage', 'jobs.run']) expect(su).not.toContain(c);
  });

  it('only SUPER_ADMIN holds a protected code (BR-176)', () => {
    for (const r of DEFAULT_ROLES) {
      const prot = r.permissions.filter((p) => isProtectedPermission(p.code)).map((p) => p.code);
      expect(prot.length).toBe(r.code === 'SUPER_ADMIN' ? 3 : 0);
    }
  });

  it('role specific samples', () => {
    expect(defaultRole('MANAGER').permissions).toEqual(
      expect.arrayContaining([
        { code: 'assets.read', scope: 'TEAM' },
        { code: 'purchases.read', scope: 'OWN' },
        { code: 'requests.approve', scope: 'ALL' },
      ]),
    );
    expect(codesOf('HR')).toEqual(expect.arrayContaining(['employees.manage', 'requests.create.onbehalf']));
    expect(codesOf('IT_ASSET_MANAGER')).toEqual(
      expect.arrayContaining(['assets.read', 'assets.create', 'assets.update', 'assets.assign', 'loans.manage', 'tickets.manage', 'licenses.manage', 'licenses.assign', 'requests.fulfil']),
    );
    expect(codesOf('FINANCE')).toEqual(expect.arrayContaining(['reports.finance', 'audit.read.financial', 'disposals.approve']));
    expect(codesOf('ADMIN_STORE')).toEqual(expect.arrayContaining(['stock.issue', 'stock.adjust', 'stock.count', 'purchases.receive']));
    expect(codesOf('FINANCE')).not.toContain('audit.read');
  });
});

describe('deriveRoleCode', () => {
  it('builds an upper snake case code that fits the column', () => {
    expect(deriveRoleCode('Stock Auditor')).toBe('STOCK_AUDITOR');
    expect(deriveRoleCode('  IT & Facilities (night) ')).toBe('IT_FACILITIES_NIGHT');
    expect(deriveRoleCode('9 to 5')).toMatch(/^R_9_TO_5$/);
    expect(deriveRoleCode('x'.repeat(100)).length).toBeLessThanOrEqual(40);
  });
});
