import { ClockService } from '../common/clock.service';
import type { AppConfig } from '../config';
import type { PrismaService } from '../prisma/prisma.service';
import { PERMISSION_CACHE_TTL_MS, PermissionCacheService } from './permission-cache.service';

const UID = '11111111-1111-4111-8111-111111111111';

function setup() {
  const calls = { n: 0 };
  let status = 'ACTIVE';
  const prisma = {
    $queryRaw: jest.fn(async (strings: TemplateStringsArray) => {
      const sql = strings.join('?');
      if (sql.includes('FROM users WHERE')) {
        calls.n++;
        return [{ id: UID, name: 'U', email: 'u@x.test', status, token_version: 3, must_change_password: false }];
      }
      if (sql.includes('r.code') && !sql.includes('permissions')) return [{ id: 'r1', code: 'HR', name: 'HR' }];
      return [
        { code: 'employees.read', scope: 'OWN' },
        { code: 'employees.read', scope: 'ALL' },
        { code: 'assets.read', scope: 'TEAM' },
      ];
    }),
  } as unknown as PrismaService;
  const clock = new ClockService();
  clock.freeze(new Date('2026-03-01T10:00:00Z'));
  const cache = new PermissionCacheService(prisma, clock, { jwt: { accessTtlSeconds: 900 } } as AppConfig);
  return { cache, clock, calls, setStatus: (s: string) => (status = s) };
}

describe('PermissionCacheService (FR-AUTH-012, 021)', () => {
  it('unions roles taking the widest scope and holds status and tokenVersion', async () => {
    const { cache } = setup();
    const e = (await cache.get(UID))!;
    expect(e.permissions.get('employees.read')).toBe('ALL');
    expect(e.permissions.get('assets.read')).toBe('TEAM');
    expect(e).toMatchObject({ status: 'ACTIVE', tokenVersion: 3, mustChangePassword: false });
  });

  it('caches for 60 seconds, then reloads', async () => {
    const { cache, clock, calls, setStatus } = setup();
    await cache.get(UID);
    await cache.get(UID);
    expect(calls.n).toBe(1);
    setStatus('INACTIVE');
    clock.freeze(new Date(clock.now().getTime() + PERMISSION_CACHE_TTL_MS - 1));
    expect((await cache.get(UID))!.status).toBe('ACTIVE');
    clock.freeze(new Date(clock.now().getTime() + 2));
    expect((await cache.get(UID))!.status).toBe('INACTIVE');
    expect(calls.n).toBe(2);
  });

  it('invalidate(userId) and invalidate("all") force a reload', async () => {
    const { cache, calls } = setup();
    await cache.get(UID);
    cache.invalidate(UID);
    await cache.get(UID);
    cache.invalidate('all');
    await cache.get(UID);
    cache.invalidate([UID]);
    await cache.get(UID);
    expect(calls.n).toBe(4);
  });

  it('coalesces parallel loads', async () => {
    const { cache, calls } = setup();
    await Promise.all([cache.get(UID), cache.get(UID), cache.get(UID)]);
    expect(calls.n).toBe(1);
  });

  it('an invalidation during a load is not overwritten by the stale result', async () => {
    const { cache, calls } = setup();
    const p = cache.get(UID);
    cache.invalidate(UID);
    await p;
    await cache.get(UID);
    expect(calls.n).toBe(2);
  });

  it('returns null for an unknown or malformed id', async () => {
    const { cache } = setup();
    expect(await cache.get('not-a-uuid')).toBeNull();
  });

  it('keeps revoked sessions on a deny list for the access token lifetime', () => {
    const { cache, clock } = setup();
    expect(cache.isSessionRevoked('s1')).toBe(false);
    cache.markSessionRevoked('s1');
    expect(cache.isSessionRevoked('s1')).toBe(true);
    clock.freeze(new Date(clock.now().getTime() + 900_000 + 61_000));
    expect(cache.isSessionRevoked('s1')).toBe(false);
  });
});
