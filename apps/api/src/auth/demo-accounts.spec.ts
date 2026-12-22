import { ApiError } from '../common/api-error';
import type { AppConfig } from '../config';
import { DEMO_PASSWORD } from '../seed/seed.data';
import { DemoAccountsService } from './demo-accounts.service';

const user = (name: string, email: string, roles: string[]) => ({ name, email, userRolesByUser: roles.map((r) => ({ role: { name: r, archivedAt: null } })) });

function make(config: Partial<AppConfig>, rows = [user('Hina', 'hr@outfitted.demo', ['HR']), user('Zed', 'z@outfitted.demo', ['Manager', 'Finance'])]) {
  const findMany = jest.fn().mockResolvedValue(rows);
  const prisma = { client: { user: { findMany } } };
  return { svc: new DemoAccountsService(prisma as never, config as AppConfig), findMany };
}

describe('DemoAccountsService (UI-023, R-31)', () => {
  it('lists name, email and role plus the shared password outside production, with no DEMO_MODE needed', async () => {
    const { svc } = make({ demoMode: false, isProduction: false });
    const r = await svc.list();
    expect(r.password).toBe(DEMO_PASSWORD);
    expect(r.accounts).toEqual([
      { name: 'Hina', email: 'hr@outfitted.demo', role: 'HR' },
      { name: 'Zed', email: 'z@outfitted.demo', role: 'Finance, Manager' },
    ]);
  });

  it('answers 404 in production, whatever DEMO_MODE says', async () => {
    const { svc, findMany } = make({ demoMode: true, isProduction: true });
    await expect(svc.list()).rejects.toMatchObject({ status: 404 });
    expect(findMany).not.toHaveBeenCalled();
  });
});
