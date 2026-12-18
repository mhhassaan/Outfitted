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
  it('lists name, email and role plus the shared password when DEMO_MODE is on outside production', async () => {
    const { svc } = make({ demoMode: true, isProduction: false });
    const r = await svc.list();
    expect(r.password).toBe(DEMO_PASSWORD);
    expect(r.accounts).toEqual([
      { name: 'Hina', email: 'hr@outfitted.demo', role: 'HR' },
      { name: 'Zed', email: 'z@outfitted.demo', role: 'Finance, Manager' },
    ]);
  });

  it('answers 404 and reads nothing when DEMO_MODE is off', async () => {
    const { svc, findMany } = make({ demoMode: false, isProduction: false });
    await expect(svc.list()).rejects.toMatchObject({ status: 404 });
    await expect(svc.list()).rejects.toBeInstanceOf(ApiError);
    expect(findMany).not.toHaveBeenCalled();
  });

  it('answers 404 in production even with DEMO_MODE on', async () => {
    const { svc, findMany } = make({ demoMode: true, isProduction: true });
    await expect(svc.list()).rejects.toMatchObject({ status: 404 });
    expect(findMany).not.toHaveBeenCalled();
  });
});
