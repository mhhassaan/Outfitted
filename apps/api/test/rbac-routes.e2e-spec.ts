import { RequestMethod } from '@nestjs/common';
import { INestApplication } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { ModulesContainer } from '@nestjs/core';
import { PrismaClient } from '@prisma/client';
import { AUDITED_KEY } from '../src/audit/audited.decorator';
import { AuditVerifier } from '../src/audit/audit-verifier';
import { AuditService } from '../src/audit/audit.service';
import { AUTHENTICATED_KEY, PERMISSIONS_KEY, PUBLIC_KEY } from '../src/common/permissions';
import { PERMISSION_CATALOGUE, DEFAULT_ROLES, findPermission } from '../src/rbac/permission-catalogue';
import { PrismaService } from '../src/prisma/prisma.service';
import { ownerClient } from './helpers';
import { Person, createRbacApp, freshRbacWorld, person } from './rbac-helpers';

interface RouteInfo {
  method: string;
  path: string;
  isPublic: boolean;
  authenticated: boolean;
  permissions: string[];
  audited: string | undefined;
}

/** Walks every controller of the running application (the Nest route explorer data). */
function collectRoutes(app: INestApplication): RouteInfo[] {
  const routes: RouteInfo[] = [];
  const container = app.get(ModulesContainer);
  for (const mod of container.values()) {
    for (const wrapper of mod.controllers.values()) {
      const ctrl = wrapper.metatype as (new (...a: unknown[]) => object) | null;
      if (!ctrl) continue;
      const base = (Reflect.getMetadata(PATH_METADATA, ctrl) as string | string[] | undefined) ?? '';
      const proto = ctrl.prototype as Record<string, unknown>;
      for (const name of Object.getOwnPropertyNames(proto)) {
        const handler = proto[name];
        if (typeof handler !== 'function' || name === 'constructor') continue;
        const method = Reflect.getMetadata(METHOD_METADATA, handler) as RequestMethod | undefined;
        if (method === undefined) continue;
        const sub = (Reflect.getMetadata(PATH_METADATA, handler) as string | string[]) ?? '';
        const get = <T>(key: string) => (Reflect.getMetadata(key, handler) ?? Reflect.getMetadata(key, ctrl)) as T | undefined;
        routes.push({
          method: RequestMethod[method],
          path: `/${[base, sub].flat().join('/')}`.replace(/\/+/g, '/'),
          isPublic: !!get<boolean>(PUBLIC_KEY),
          authenticated: !!get<boolean>(AUTHENTICATED_KEY),
          permissions: get<string[]>(PERMISSIONS_KEY) ?? [],
          audited: get<string>(AUDITED_KEY),
        });
      }
    }
  }
  return routes;
}

const PUBLIC_ROUTES = [
  'POST /auth/login',
  'POST /auth/refresh',
  'POST /auth/forgot-password',
  'POST /auth/reset-password',
  'GET /settings/public',
  'GET /auth/demo-accounts',
  'GET /health',
  'GET /health/ready',
];

describe('route inventory and permission matrix (T-07, NFR-SEC-10, FR-AUTH-011)', () => {
  let app: INestApplication;
  let owner: PrismaClient;
  let roles: Record<string, string>;
  const who: Record<string, Person> = {};

  beforeAll(async () => {
    ({ app } = await createRbacApp());
    owner = ownerClient();
    roles = await freshRbacWorld(app);
    who.EMPLOYEE = await person(app, owner, roles, ['EMPLOYEE'], 'Emp');
    who.MANAGER = await person(app, owner, roles, ['MANAGER'], 'Mgr');
    who.HR = await person(app, owner, roles, ['HR'], 'Hr');
    who.IT_ASSET_MANAGER = await person(app, owner, roles, ['IT_ASSET_MANAGER'], 'It');
    who.ADMIN_STORE = await person(app, owner, roles, ['ADMIN_STORE'], 'Store');
    who.FINANCE = await person(app, owner, roles, ['FINANCE'], 'Fin');
    who.SYSTEM_ADMIN = await person(app, owner, roles, ['SYSTEM_ADMIN'], 'Sysadmin');
    who.SUPER_ADMIN = await person(app, owner, roles, ['SUPER_ADMIN'], 'Ceo');
  });
  afterAll(async () => {
    await app.get(AuditService).flushDenied();
    await app.get(PrismaService).$disconnect();
    await owner.$disconnect();
    await app.close();
  });

  const routes = () => collectRoutes(app);
  const key = (r: RouteInfo) => `${r.method} ${r.path.replace(/^\/(api\/v1\/)?/, '/').replace(/(.)\/$/, '$1')}`;

  it('finds the routes of every module, the new rbac ones included', () => {
    const keys = routes().map(key);
    expect(keys.length).toBeGreaterThan(40);
    for (const k of [
      'GET /roles',
      'POST /roles',
      'PUT /roles/:id',
      'POST /roles/:id/clone',
      'POST /roles/:id/deactivate',
      'DELETE /roles/:id',
      'GET /permissions',
      'PUT /users/:id/roles',
      'GET /admin-changes',
      'POST /admin-changes',
      'POST /admin-changes/:id/confirm',
      'POST /admin-changes/:id/reject',
      'POST /admin-changes/:id/cancel',
    ]) {
      expect(keys).toContain(k);
    }
  });

  it('every route is @Public, @Authenticated or carries @RequirePermission', () => {
    const open = routes().filter((r) => !r.isPublic && !r.authenticated && r.permissions.length === 0);
    expect(open.map(key)).toEqual([]);
  });

  it('only the documented routes are public', () => {
    const pub = routes()
      .filter((r) => r.isPublic)
      .map(key)
      .sort();
    expect(pub).toEqual([...PUBLIC_ROUTES].sort());
  });

  it('every permission code on a route exists in the catalogue', () => {
    for (const r of routes()) for (const c of r.permissions) expect({ route: key(r), code: c, known: !!findPermission(c) }).toEqual({ route: key(r), code: c, known: true });
  });

  it('every mutating route names a catalogue audit action (FR-AUD-028)', () => {
    const missing = routes()
      .filter((r) => r.method !== 'GET' && !r.audited)
      .map(key);
    // Reading-style POSTs that write no business row are listed here on purpose.
    expect(missing).toEqual([]);
  });

  it('the database holds the 53 permission rows and the eight system roles with the default grants', async () => {
    const perms = await owner.$queryRaw<{ n: bigint }[]>`SELECT COUNT(*)::bigint AS n FROM permissions`;
    expect(Number(perms[0].n)).toBe(PERMISSION_CATALOGUE.length);
    const r = await owner.$queryRaw<{ code: string; is_system: boolean; n: bigint }[]>`
      SELECT r.code, r.is_system, COUNT(rp.permission_id)::bigint AS n FROM roles r LEFT JOIN role_permissions rp ON rp.role_id = r.id GROUP BY r.code, r.is_system ORDER BY r.code`;
    expect(r).toHaveLength(8);
    for (const row of r) {
      expect(row.is_system).toBe(true);
      expect(Number(row.n)).toBe(DEFAULT_ROLES.find((d) => d.code === row.code)?.permissions.length);
    }
  });

  it('GET /auth/me shows the default permission set of each role (T-43)', async () => {
    const expected: Record<string, number> = { EMPLOYEE: 7, MANAGER: 10, HR: 7, IT_ASSET_MANAGER: 30, ADMIN_STORE: 32, FINANCE: 18, SYSTEM_ADMIN: 50, SUPER_ADMIN: 24 };
    for (const [role, n] of Object.entries(expected)) {
      const me = await who[role].c.get('/auth/me');
      expect(me.status).toBe(200);
      expect(me.body.permissions).toHaveLength(n);
      const def = DEFAULT_ROLES.find((d) => d.code === role)!;
      expect(Object.fromEntries(me.body.permissions.map((p: { code: string; scope: string }) => [p.code, p.scope]))).toEqual(Object.fromEntries(def.permissions.map((p) => [p.code, p.scope])));
    }
    const su = (await who.SUPER_ADMIN.c.get('/auth/me')).body.permissions.map((p: { code: string }) => p.code);
    expect(su).toEqual(expect.arrayContaining(['approvals.override', 'approvals.decide.any', 'superadmin.manage']));
    expect(su).not.toContain('settings.manage');
    const sa = (await who.SYSTEM_ADMIN.c.get('/auth/me')).body.permissions.map((p: { code: string }) => p.code);
    for (const c of ['approvals.override', 'approvals.decide.any', 'superadmin.manage']) expect(sa).not.toContain(c);
  });

  // role -> expected status per endpoint (SRS 5.2.2 and 5.5)
  const matrix: { route: string; call: (c: Person['c']) => ReturnType<Person['c']['get']>; expect: Record<string, number> }[] = [
    { route: 'GET /roles', call: (c) => c.get('/roles'), expect: { SYSTEM_ADMIN: 200, SUPER_ADMIN: 200, EMPLOYEE: 403, MANAGER: 403, HR: 403, IT_ASSET_MANAGER: 403, ADMIN_STORE: 403, FINANCE: 403 } },
    { route: 'GET /permissions', call: (c) => c.get('/permissions'), expect: { SYSTEM_ADMIN: 200, SUPER_ADMIN: 200, EMPLOYEE: 403, HR: 403, FINANCE: 403 } },
    {
      route: 'GET /admin-changes',
      call: (c) => c.get('/admin-changes'),
      expect: { SYSTEM_ADMIN: 200, SUPER_ADMIN: 200, EMPLOYEE: 403, MANAGER: 403, HR: 403, IT_ASSET_MANAGER: 403, ADMIN_STORE: 403, FINANCE: 403 },
    },
    { route: 'POST /roles', call: (c) => c.post('/roles', {}), expect: { SYSTEM_ADMIN: 400, SUPER_ADMIN: 403, HR: 403, FINANCE: 403 } },
    { route: 'PUT /roles/:id', call: (c) => c.put('/roles/3f2b8f0e-0000-4000-8000-000000000000', {}), expect: { SYSTEM_ADMIN: 400, SUPER_ADMIN: 403, MANAGER: 403 } },
    { route: 'PUT /users/:id/roles', call: (c) => c.put('/users/3f2b8f0e-0000-4000-8000-000000000000/roles', {}), expect: { SYSTEM_ADMIN: 400, SUPER_ADMIN: 400, HR: 403, EMPLOYEE: 403 } },
    { route: 'POST /admin-changes', call: (c) => c.post('/admin-changes', {}), expect: { SYSTEM_ADMIN: 400, HR: 403, FINANCE: 403 } },
    { route: 'GET /settings', call: (c) => c.get('/settings'), expect: { SYSTEM_ADMIN: 200, SUPER_ADMIN: 200, EMPLOYEE: 403, HR: 403, FINANCE: 403 } },
    { route: 'PUT /settings/:key', call: (c) => c.put('/settings/asset.threshold', { value: 20000, reason: 'a long enough reason' }), expect: { SUPER_ADMIN: 403, HR: 403, FINANCE: 403 } },
    { route: 'GET /audit/logs', call: (c) => c.get('/audit/logs'), expect: { SYSTEM_ADMIN: 200, SUPER_ADMIN: 200, FINANCE: 200, EMPLOYEE: 403, HR: 403, MANAGER: 403 } },
    { route: 'POST /audit/logs/export', call: (c) => c.post('/audit/logs/export', {}), expect: { SYSTEM_ADMIN: 400, SUPER_ADMIN: 400, HR: 403, FINANCE: 403, EMPLOYEE: 403 } },
    { route: 'GET /users', call: (c) => c.get('/users'), expect: { SYSTEM_ADMIN: 200, SUPER_ADMIN: 200, HR: 200, EMPLOYEE: 200, FINANCE: 200 } },
    {
      route: 'POST /users/:id/reset-password',
      call: (c) => c.post('/users/3f2b8f0e-0000-4000-8000-000000000000/reset-password', { reason: 'long enough reason' }),
      expect: { HR: 403, FINANCE: 403, EMPLOYEE: 403, MANAGER: 403 },
    },
  ];

  it.each(matrix.map((m) => [m.route, m] as const))('permission matrix: %s', async (_name, m) => {
    for (const [role, status] of Object.entries(m.expect)) {
      const res = await m.call(who[role].c);
      expect({ role, status: res.status }).toEqual({ role, status });
    }
  });

  it('an unauthenticated caller gets 401 on every protected rbac route', async () => {
    const http = (await import('supertest')).default(app.getHttpServer());
    for (const p of ['/api/v1/roles', '/api/v1/permissions', '/api/v1/admin-changes']) expect((await http.get(p)).status).toBe(401);
  });

  it('the chain of everything written so far verifies', async () => {
    await app.get(AuditService).flushDenied();
    expect(await app.get(AuditVerifier).verifyChain()).toMatchObject({ ok: true, breaks: [] });
  });
});
