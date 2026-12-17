import { ExecutionContext, INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { AppModule } from '../src/app.module';
import { ApiError } from '../src/common/api-error';
import { PermissionChecker, Principal } from '../src/common/permissions';
import { APP_CONFIG, AppConfig, buildConfig, envSchema } from '../src/config';
import { setupApp } from '../src/setup';

export const REPO_ROOT = join(__dirname, '../../..');
export const ORIGIN = 'http://localhost:3000';

/** Test authentication: the principal travels in the x-test-principal header as JSON. */
export class HeaderPermissionChecker extends PermissionChecker {
  async authenticate(request: unknown, _ctx: ExecutionContext): Promise<Principal> {
    const raw = (request as { headers: Record<string, string> }).headers['x-test-principal'];
    if (!raw) throw ApiError.unauthenticated();
    const p = JSON.parse(raw) as { userId: string; name: string; permissions: string[]; sessionId?: string };
    return { userId: p.userId, name: p.name, sessionId: p.sessionId ?? null, permissions: new Set(p.permissions) };
  }
}

export function principalHeader(p: { userId: string; name?: string; permissions: string[]; sessionId?: string }): string {
  return JSON.stringify({ name: 'Test User', ...p });
}

/** Owner connection (ims_owner): the only way to tamper with rows, as an attacker with database access would. */
export function ownerClient(): PrismaClient {
  const url = process.env.DATABASE_OWNER_URL;
  if (!url) throw new Error('DATABASE_OWNER_URL is required for integration tests');
  return new PrismaClient({ datasources: { db: { url } } });
}

/** Empties every table and resets the chain head through the owner script (SRS 4.6.15). */
export function resetDatabase(): void {
  execFileSync('bash', [join(REPO_ROOT, 'scripts/db/reset.sh')], {
    cwd: REPO_ROOT,
    env: { ...process.env, NODE_ENV: 'test', ENABLE_DB_RESET: 'true', RESET_SKIP_MIGRATE: '1' },
    stdio: 'pipe',
  });
}

export function testConfig(overrides: Record<string, string | undefined> = {}): AppConfig {
  const env = { ...process.env, ...overrides } as NodeJS.ProcessEnv;
  return buildConfig(envSchema.parse(env));
}

export async function createTestApp(configOverrides?: Record<string, string | undefined>): Promise<INestApplication> {
  const builder = Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(PermissionChecker)
    .useClass(HeaderPermissionChecker);
  if (configOverrides) builder.overrideProvider(APP_CONFIG).useValue(testConfig(configOverrides));
  const mod = await builder.compile();
  const app = mod.createNestApplication();
  setupApp(app);
  await app.init();
  return app;
}

/** Inserts a location and a user with the owner connection and returns the user id. */
export async function insertUser(owner: PrismaClient, n: number, status: 'ACTIVE' | 'INACTIVE' = 'ACTIVE'): Promise<string> {
  const loc = await owner.$queryRaw<{ id: string }[]>`
    INSERT INTO locations (type, name, path) VALUES ('FLOOR', ${'Floor ' + n + '-' + Math.random()}, ${'/f' + n + '-' + Math.random()})
    RETURNING id::text AS id`;
  const u = await owner.$queryRaw<{ id: string }[]>`
    INSERT INTO users (employee_code, name, email, status, floor_location_id, joined_at)
    VALUES (${'E' + n + String(Math.random()).slice(2, 7)}, ${'Test User ' + n}, ${`user${n}.${Math.random()}@example.test`}, ${status}::employee_status, ${loc[0].id}::uuid, now())
    RETURNING id::text AS id`;
  return u[0].id;
}
