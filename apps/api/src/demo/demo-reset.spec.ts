import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { PrismaClient } from '@prisma/client';
import { ClsService } from 'nestjs-cls';
import { AsyncLocalStorage } from 'node:async_hooks';
import type { AuditService } from '../audit/audit.service';
import type { PermissionCacheService } from '../auth/permission-cache.service';
import { ClockService } from '../common/clock.service';
import { Perm, Principal } from '../common/permissions';
import { loadConfig } from '../config/env.schema';
import { TX_KEY } from '../prisma/prisma.service';
import { planUsers } from '../seed/seed-people';
import type { SeedRunner } from '../seed/seed.runner';
import { isDemoResetEnabled, sameResetDatabase } from './demo-reset.config';
import { DEMO_RESET_CONFIRMATION, DemoResetBody } from './demo-reset.controller';
import { DemoResetService } from './demo-reset.service';

jest.mock('@prisma/client', () => ({ ...jest.requireActual('@prisma/client'), PrismaClient: jest.fn() }));

const appUrl = 'postgresql://ims_app:pass@ep-test-pooler.us-east-1.aws.neon.tech/outfitted';
const ownerUrl = 'postgresql://ims_owner:owner@ep-test.us-east-1.aws.neon.tech:5432/outfitted?schema=public';
const baseEnv = {
  NODE_ENV: 'demo',
  DEMO_MODE: 'true',
  DATABASE_URL: appUrl,
  DATABASE_OWNER_URL: ownerUrl,
  AUDIT_HMAC_KEY: 'random-development-audit-hmac-key',
  JWT_SECRET: 'random-development-jwt-secret-for-reset-tests',
  CORS_ORIGIN: 'https://example.test',
};

const caller: Principal = {
  userId: 'c87b090d-0af8-4bb5-b1d0-f5cbac432ec7',
  name: 'System Admin',
  sessionId: 'session-before-reset',
  roleCodes: ['SYSTEM_ADMIN'],
  permissions: new Set([Perm.JOBS_RUN]),
};

function resetFixture(overrides: NodeJS.ProcessEnv = {}) {
  const config = loadConfig({ ...baseEnv, ...overrides });
  const clock = new ClockService();
  const now = new Date('2027-01-02T12:00:00Z');
  const previous = new Date('2026-12-17T12:00:00Z');
  clock.freeze(now);
  const cls = new ClsService(new AsyncLocalStorage());
  const tx = { $executeRaw: jest.fn(), $queryRaw: jest.fn(), $executeRawUnsafe: jest.fn() };
  tx.$queryRaw
    .mockResolvedValueOnce([{ acquired: true }])
    .mockResolvedValueOnce([{ name: caller.name }])
    .mockResolvedValueOnce([{ seeded_at: previous }]);
  const order: string[] = [];
  const $transaction = jest.fn(async (fn: (client: typeof tx) => Promise<unknown>) => {
    const result = await fn(tx);
    order.push('commit');
    return result;
  });
  const $disconnect = jest.fn();
  jest.mocked(PrismaClient).mockImplementation(() => ({ $transaction, $disconnect }) as unknown as PrismaClient);
  tx.$executeRawUnsafe.mockImplementation(async () => order.push('clear'));
  const audit = { record: jest.fn(async () => order.push('audit')) };
  const seed = {
    run: jest.fn(async () => {
      order.push('seed');
      expect(cls.get(TX_KEY)).toBe(tx);
      return { ok: true, runId: 'seed-run-id' };
    }),
  };
  const permissions = { invalidate: jest.fn(() => order.push('invalidate')) };
  const service = new DemoResetService(config, cls, clock, audit as unknown as AuditService, seed as unknown as SeedRunner, permissions as unknown as PermissionCacheService);
  return { service, seed, audit, clock, tx, now, previous, order, $disconnect };
}

describe('demo reset', () => {
  beforeEach(() => jest.clearAllMocks());

  it('requires the exact typed confirmation and an optional boolean re-date choice', async () => {
    const errors = async (body: Record<string, unknown>) => (await validate(plainToInstance(DemoResetBody, body))).map(({ property }) => property);
    expect(await errors({})).toEqual(['confirm']);
    expect(await errors({ confirm: 'RESET' })).toEqual(['confirm']);
    expect(await errors({ confirm: `${DEMO_RESET_CONFIRMATION} ` })).toEqual(['confirm']);
    expect(await errors({ confirm: DEMO_RESET_CONFIRMATION, redate: 'true' })).toEqual(['redate']);
    expect(await errors({ confirm: DEMO_RESET_CONFIRMATION, redate: null })).toEqual(['redate']);
    expect(await errors({ confirm: DEMO_RESET_CONFIRMATION, redate: true })).toEqual([]);
    expect(await errors({ confirm: DEMO_RESET_CONFIRMATION })).toEqual([]);
  });

  it('requires both connections to point at the same database and public schema', () => {
    expect(sameResetDatabase(appUrl, ownerUrl)).toBe(true);
    expect(sameResetDatabase(appUrl, ownerUrl.replace('/outfitted', '/other'))).toBe(false);
    expect(sameResetDatabase(appUrl, ownerUrl.replace('schema=public', 'schema=private'))).toBe(false);
    expect(sameResetDatabase(appUrl, ownerUrl.replace('ep-test.', 'other.'))).toBe(false);
    expect(isDemoResetEnabled(loadConfig(baseEnv))).toBe(true);
  });

  it.each([
    { NODE_ENV: 'production', DEMO_MODE: 'false', ENABLE_DB_RESET: 'true' },
    { NODE_ENV: 'development', ENABLE_DB_RESET: 'true' },
    { ENABLE_DB_RESET: 'false' },
    { DEMO_MODE: 'false' },
    { DATABASE_OWNER_URL: undefined },
    { DATABASE_OWNER_URL: 'postgresql://ims_owner:owner@localhost/other' },
  ])('refuses a disabled configuration before opening an owner connection (%o)', async (overrides) => {
    const { service } = resetFixture(overrides);
    await expect(service.resetDemo(caller, true)).rejects.toMatchObject({ code: 'ENV_NOT_ALLOWED' });
    expect(PrismaClient).not.toHaveBeenCalled();
  });

  it('requires the System Admin role and jobs.run before opening an owner connection', async () => {
    const { service } = resetFixture();
    await expect(service.resetDemo({ ...caller, roleCodes: ['SUPER_ADMIN'] }, true)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(service.resetDemo({ ...caller, permissions: new Set() }, true)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(PrismaClient).not.toHaveBeenCalled();
  });

  it.each([true, false])('clears, audits and seeds with the same transaction (re-date %s)', async (redate) => {
    const { service, tx, seed, audit, order, clock, now, previous } = resetFixture();
    const seededAt = redate ? now : previous;
    seed.run.mockImplementationOnce(async () => {
      expect(clock.now()).toEqual(seededAt);
      order.push('seed');
      return { ok: true, runId: 'seed-run-id' };
    });
    await expect(service.resetDemo(caller, redate)).resolves.toEqual({ resetId: 'seed-run-id', redated: redate, seededAt: seededAt.toISOString() });
    expect(order).toEqual(['clear', 'audit', 'seed', 'commit', 'invalidate']);
    expect(tx.$executeRawUnsafe).toHaveBeenCalledWith(expect.stringContaining('DELETE FROM public.audit_logs'));
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'demo.reset',
        actor: { type: 'USER', id: null, name: caller.name, sessionId: caller.sessionId },
        after: expect.objectContaining({ requestedById: caller.userId, seededAt: seededAt.toISOString(), redated: redate }),
      }),
    );
  });

  it('rejects a concurrent reset and a stale role before clearing any data', async () => {
    const { service, tx } = resetFixture();
    tx.$queryRaw.mockReset().mockResolvedValueOnce([{ acquired: false }]);
    await expect(service.resetDemo(caller, true)).rejects.toMatchObject({ code: 'CONFLICT' });
    tx.$queryRaw.mockResolvedValueOnce([{ acquired: true }]).mockResolvedValueOnce([]);
    await expect(service.resetDemo(caller, true)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(tx.$executeRawUnsafe).not.toHaveBeenCalled();
  });

  it('fails before committing if verification rejects the new chain', async () => {
    const { service, seed, order, $disconnect } = resetFixture();
    seed.run.mockResolvedValueOnce({ ok: false, runId: 'seed-run-id' });
    await expect(service.resetDemo(caller, true)).rejects.toMatchObject({ code: 'AUDIT_CHAIN_BROKEN' });
    expect(order).toEqual(['clear', 'audit']);
    expect($disconnect).toHaveBeenCalled();
  });

  it('moves every planned join date by the same number of days as the seed baseline', () => {
    const first = planUsers('full', new Date('2026-12-17T00:00:00Z'));
    const later = planUsers('full', new Date('2027-01-02T00:00:00Z'));
    expect(first.map(({ email }) => email)).toEqual(later.map(({ email }) => email));
    expect(later.every(({ joinedAt }, i) => Date.parse(joinedAt) - Date.parse(first[i].joinedAt) === 16 * 86_400_000)).toBe(true);
  });
});
