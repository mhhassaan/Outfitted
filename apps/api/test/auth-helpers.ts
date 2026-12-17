import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import * as argon2 from 'argon2';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { APP_CONFIG } from '../src/config';
import { setupApp } from '../src/setup';
import { ORIGIN, testConfig } from './helpers';

export const PASSWORD = 'correct horse battery';
export const ADMIN_PASSWORD = 'admin horse battery staple';

type Db = PrismaClient;

/** The real PermissionChecker (JWT cookies) with TRUST_PROXY on so tests can pick the client IP by X-Forwarded-For. */
export async function createAuthApp(overrides: Record<string, string | undefined> = {}): Promise<INestApplication> {
  const mod = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(APP_CONFIG)
    .useValue(testConfig({ TRUST_PROXY: 'true', ...overrides }))
    .compile();
  const app = mod.createNestApplication();
  setupApp(app);
  await app.init();
  return app;
}

const PERMISSIONS: [code: string, supportsScope: boolean][] = [
  ['users.manage', false],
  ['employees.manage', false],
  ['employees.read', true],
  ['superadmin.manage', false],
  ['audit.read', false],
  ['settings.read', false],
  ['settings.manage', false],
  ['assets.read', true],
  ['requests.approve', false],
];

/** code -> [permission code, scope][] : the minimal role set the auth tests need (the real seed comes later). */
export const ROLE_GRANTS: Record<string, [string, 'OWN' | 'TEAM' | 'ALL'][]> = {
  EMPLOYEE: [
    ['employees.read', 'OWN'],
    ['assets.read', 'OWN'],
  ],
  MANAGER: [
    ['employees.read', 'TEAM'],
    ['assets.read', 'TEAM'],
    ['requests.approve', 'ALL'],
  ],
  HR: [
    ['employees.read', 'ALL'],
    ['employees.manage', 'ALL'],
  ],
  SYSTEM_ADMIN: [
    ['users.manage', 'ALL'],
    ['employees.manage', 'ALL'],
    ['employees.read', 'ALL'],
    ['audit.read', 'ALL'],
    ['settings.read', 'ALL'],
    ['settings.manage', 'ALL'],
  ],
  SUPER_ADMIN: [
    ['employees.read', 'ALL'],
    ['audit.read', 'ALL'],
    ['superadmin.manage', 'ALL'],
  ],
};

export async function seedRbac(owner: Db): Promise<Record<string, string>> {
  const ids: Record<string, string> = {};
  const perm: Record<string, string> = {};
  for (const [code, scoped] of PERMISSIONS) {
    const [resource, action] = code.split('.');
    const r = await owner.$queryRaw<{ id: string }[]>`
      INSERT INTO permissions (code, resource, action, description, supports_scope) VALUES (${code}, ${resource}, ${action}, ${code}, ${scoped})
      ON CONFLICT (code) DO UPDATE SET code = EXCLUDED.code RETURNING id::text AS id`;
    perm[code] = r[0].id;
  }
  for (const [code, grants] of Object.entries(ROLE_GRANTS)) {
    const r = await owner.$queryRaw<{ id: string }[]>`
      INSERT INTO roles (code, name, is_system) VALUES (${code}, ${code}, true) RETURNING id::text AS id`;
    ids[code] = r[0].id;
    for (const [p, scope] of grants) {
      await owner.$executeRaw`INSERT INTO role_permissions (role_id, permission_id, scope) VALUES (${r[0].id}::uuid, ${perm[p]}::uuid, ${scope}::permission_scope)`;
    }
  }
  return ids;
}

let seq = 0;
let floorId: string | null = null;

export async function ensureFloor(owner: Db): Promise<string> {
  if (floorId) return floorId;
  const r = await owner.$queryRaw<{ id: string }[]>`INSERT INTO locations (type, name, path) VALUES ('FLOOR', 'Test floor', '/test-floor') RETURNING id::text AS id`;
  floorId = r[0].id;
  return floorId;
}

export function resetFixtureCache(): void {
  floorId = null;
}

export interface FixtureUser {
  id: string;
  email: string;
  password: string;
  name: string;
}

export interface FixtureOptions {
  roles?: string[];
  password?: string;
  status?: 'ACTIVE' | 'NOTICE' | 'INACTIVE';
  managerId?: string | null;
  mustChangePassword?: boolean;
  name?: string;
  email?: string;
}

/** Inserts a user with an argon2 hash through the owner connection (the API never creates users with a chosen password). */
export async function makeUser(owner: Db, roleIds: Record<string, string>, o: FixtureOptions = {}): Promise<FixtureUser> {
  const n = ++seq;
  const password = o.password ?? PASSWORD;
  const email = (o.email ?? `user${n}.${Date.now() % 100000}@example.test`).toLowerCase();
  const name = o.name ?? `Test User ${n}`;
  const hash = await argon2.hash(password, { type: argon2.argon2id, memoryCost: 4096, timeCost: 2, parallelism: 1 });
  const floor = await ensureFloor(owner);
  const rows = await owner.$queryRaw<{ id: string }[]>`
    INSERT INTO users (employee_code, name, email, password_hash, status, floor_location_id, manager_id, joined_at, must_change_password)
    VALUES (${`T${n}-${String(Date.now()).slice(-6)}`}, ${name}, ${email}, ${hash}, ${o.status ?? 'ACTIVE'}::employee_status, ${floor}::uuid, ${o.managerId ?? null}::uuid, now(), ${o.mustChangePassword ?? false})
    RETURNING id::text AS id`;
  for (const code of o.roles ?? ['EMPLOYEE']) {
    await owner.$executeRaw`INSERT INTO user_roles (user_id, role_id) VALUES (${rows[0].id}::uuid, ${roleIds[code]}::uuid)`;
  }
  return { id: rows[0].id, email, password, name };
}

export interface Client {
  agent: ReturnType<typeof request.agent>;
  post(path: string, body?: object, ip?: string): request.Test;
  get(path: string, ip?: string): request.Test;
  patch(path: string, body?: object): request.Test;
  put(path: string, body?: object): request.Test;
  del(path: string): request.Test;
}

/** A cookie keeping client with the allowed Origin on every state-changing call. */
export function client(app: INestApplication, defaultIp = '10.0.0.1'): Client {
  const agent = request.agent(app.getHttpServer());
  const base = '/api/v1';
  return {
    agent,
    post: (p, b, ip) =>
      agent
        .post(base + p)
        .set('Origin', ORIGIN)
        .set('X-Forwarded-For', ip ?? defaultIp)
        .send(b ?? {}),
    get: (p, ip) => agent.get(base + p).set('X-Forwarded-For', ip ?? defaultIp),
    put: (p, b) =>
      agent
        .put(base + p)
        .set('Origin', ORIGIN)
        .set('X-Forwarded-For', defaultIp)
        .send(b ?? {}),
    patch: (p, b) =>
      agent
        .patch(base + p)
        .set('Origin', ORIGIN)
        .set('X-Forwarded-For', defaultIp)
        .send(b ?? {}),
    del: (p) =>
      agent
        .delete(base + p)
        .set('Origin', ORIGIN)
        .set('X-Forwarded-For', defaultIp),
  };
}

export async function loginAs(app: INestApplication, u: FixtureUser, ip = '10.0.0.1'): Promise<Client> {
  const c = client(app, ip);
  const res = await c.post('/auth/login', { email: u.email, password: u.password });
  if (res.status !== 200) throw new Error(`login failed for ${u.email}: ${res.status} ${JSON.stringify(res.body)}`);
  return c;
}

/** Raw Set-Cookie header lines of a response. */
export function setCookies(res: request.Response): string[] {
  const h = res.headers['set-cookie'] as unknown as string[] | string | undefined;
  return Array.isArray(h) ? h : h ? [h] : [];
}

export function cookieValue(res: request.Response, name: string): string | undefined {
  const line = setCookies(res).find((c) => c.startsWith(`${name}=`));
  return line?.split(';')[0].slice(name.length + 1);
}
