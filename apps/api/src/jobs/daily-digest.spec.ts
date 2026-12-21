import { dailyDigest } from './daily-digest';

const day = '2026-12-21';
const now = new Date(`${day}T03:30:00Z`);

const user = (id: string, notificationPrefs: object = {}) => ({
  id,
  name: id,
  notificationPrefs,
  userRolesByUser: [{ role: { code: 'HR', rolePermissionsByRole: [{ permission: { code: 'employees.manage' } }] } }],
});

function scenario(holidays: string[] = []) {
  const findUsers = jest.fn(async () => [user('active'), user('empty'), user('already-sent'), user('opted-out', { DAILY_DIGEST: false }), user('failed')]);
  const createMany = jest.fn(async () => ({ count: 1 }));
  const prisma = {
    client: {
      user: { findMany: findUsers },
      notification: { findMany: async () => [{ userId: 'already-sent' }], createMany },
    },
    runInTx: async (fn: () => Promise<unknown>) => fn(),
  } as never;
  const values: Record<string, unknown> = { 'calendar.weekend': ['SAT', 'SUN'], 'calendar.holidays': holidays, 'approval.escalationDays': 4 };
  const settings = { get: async (key: string) => values[key] } as never;
  const forCaller = jest.fn(async (principal: { userId: string }) => {
    if (principal.userId === 'failed') throw new Error('User query failed');
    return { total: principal.userId === 'empty' ? 0 : 3, counts: { approvals: 2 } };
  });
  const onError = jest.fn();
  return { run: () => dailyDigest(prisma, settings, { forCaller } as never, day, now, onError), findUsers, createMany, forCaller, onError };
}

describe('daily digest', () => {
  it('skips holidays before reading candidates', async () => {
    const { run, findUsers } = scenario([day]);
    await expect(run()).resolves.toMatchObject({ skip: 'Outside the working calendar' });
    expect(findUsers).not.toHaveBeenCalled();
  });

  it('uses the live waiting counts, skips opt-outs and repeats, and continues after one profile fails', async () => {
    const { run, createMany, forCaller, onError } = scenario();
    await expect(run()).resolves.toMatchObject({
      processed: 5,
      created: 1,
      skipped: 3,
      error: 'Could not compute the daily digest for 1 users',
    });
    expect(forCaller.mock.calls.map(([principal]) => principal.userId)).toEqual(['active', 'empty', 'failed']);
    expect(forCaller).toHaveBeenCalledWith(expect.objectContaining({ userId: 'active', permissions: new Set(['employees.manage']), roleCodes: ['HR'] }), {
      now,
      calendar: { weekend: ['SAT', 'SUN'], holidays: [] },
      escalationDays: 4,
    });
    expect(onError).toHaveBeenCalledWith('failed', expect.any(Error));
    expect(createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({
          userId: 'active',
          dedupeKey: `DAILY_DIGEST:active:${day}`,
          message: 'You have 3 items waiting: 2 approvals, 1 others.',
        }),
      ],
      skipDuplicates: true,
    });
  });
});
