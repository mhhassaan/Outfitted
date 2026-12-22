import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { ClsService } from 'nestjs-cls';
import request from 'supertest';
import { RequestContext } from '../src/common/request-context.service';
import { AuditVerifier } from '../src/audit/audit-verifier';
import { APP_CONFIG } from '../src/config';
import { PERMISSION_CATALOGUE } from '../src/rbac/permission-catalogue';
import { SETTING_DEFINITIONS } from '../src/settings/setting-definitions';
import { SeedConfigError, SeedModule, SeedRunner, SeedUsersService, assertNoDemoPasswords, resolveSeedOptions } from '../src/seed';
import { DEMO_PASSWORD } from '../src/seed/seed.data';
import { PrismaService } from '../src/prisma/prisma.service';
import { PasswordService } from '../src/auth/password.service';
import { PurchaseQuotesService } from '../src/purchases/purchase-quotes.service';
import { createAuthApp } from './auth-helpers';
import { ORIGIN, REPO_ROOT, ownerClient, resetDatabase, testConfig } from './helpers';

const quiet = () => undefined;

async function seedContext(overrides?: Record<string, string | undefined>): Promise<TestingModule> {
  const builder = Test.createTestingModule({ imports: [SeedModule] });
  if (overrides) builder.overrideProvider(APP_CONFIG).useValue(testConfig(overrides));
  const mod = await builder.compile();
  await mod.init();
  return mod;
}

/** T-62 (seed part): the seed runs through the services, is idempotent, chains and verifies. SRS 4.9. */
describe('seed (small mode, NODE_ENV=test)', () => {
  let mod: TestingModule;
  let owner: PrismaClient;
  const n = async (sql: string): Promise<number> => Number((await owner.$queryRawUnsafe<{ n: bigint }[]>(sql))[0].n);

  beforeAll(async () => {
    resetDatabase();
    owner = ownerClient();
    mod = await seedContext();
  });

  afterAll(async () => {
    await mod?.close();
    await owner?.$disconnect();
  });

  it('defaults SEED_MODE by NODE_ENV and refuses production demo seeds', () => {
    expect(resolveSeedOptions({ NODE_ENV: 'test' })).toMatchObject({ mode: 'small', demoPasswords: true });
    expect(resolveSeedOptions({ NODE_ENV: 'development' })).toMatchObject({ mode: 'full', demoPasswords: true });
    expect(resolveSeedOptions({ NODE_ENV: 'demo' })).toMatchObject({ mode: 'full', demoPasswords: true });
    expect(resolveSeedOptions({ NODE_ENV: 'production', SEED_MODE: 'none' })).toMatchObject({ mode: 'none', demoPasswords: false });
    expect(() => resolveSeedOptions({ NODE_ENV: 'production' })).toThrow(SeedConfigError);
    expect(() => resolveSeedOptions({ NODE_ENV: 'production', SEED_MODE: 'small' })).toThrow(/production/);
    expect(() => resolveSeedOptions({ NODE_ENV: 'production', SEED_MODE: 'full' })).toThrow(SeedConfigError);
    expect(() => resolveSeedOptions({ NODE_ENV: 'test', SEED_MODE: 'huge' })).toThrow(SeedConfigError);
  });

  let first: Awaited<ReturnType<SeedRunner['run']>>;
  let interruptedRequestId: string | null = null;
  let auditAfterFirst = 0;

  it('resumes the small seed after interruption between adding and selecting the purchase quotes', async () => {
    const runner = mod.get(SeedRunner);
    const options = resolveSeedOptions({ NODE_ENV: 'test' });
    const select = jest.spyOn(mod.get(PurchaseQuotesService), 'select').mockImplementationOnce(async () => {
      interruptedRequestId = mod.get(RequestContext).meta.requestId;
      throw new Error('interrupted before quote selection');
    });
    try {
      await expect(runner.run(options, quiet)).rejects.toThrow('interrupted before quote selection');
    } finally {
      select.mockRestore();
    }
    expect(await n("SELECT count(*) AS n FROM purchase_requests WHERE status = 'DRAFT' AND selected_quote_id IS NULL")).toBe(1);
    expect(await n('SELECT count(*) AS n FROM purchase_quotes')).toBe(3);

    first = await runner.run(options, quiet);
    expect(first.ok).toBe(true);
    expect(first.mode).toBe('small');
    expect(await n('SELECT count(*) AS n FROM permissions')).toBe(PERMISSION_CATALOGUE.length);
    expect(await n('SELECT count(*) AS n FROM roles WHERE is_system')).toBe(8);
    expect(await n('SELECT count(*) AS n FROM settings')).toBe(SETTING_DEFINITIONS.length);
    expect(await n('SELECT count(*) AS n FROM users')).toBe(30);
    expect(await n('SELECT count(*) AS n FROM departments')).toBe(10);
    expect(await n('SELECT count(*) AS n FROM departments WHERE is_product_team')).toBe(4);
    expect(await n('SELECT count(*) AS n FROM departments WHERE head_id IS NULL')).toBe(0);
    expect(await n('SELECT count(*) AS n FROM departments WHERE default_kit_id IS NULL')).toBe(0);
    expect(await n("SELECT count(*) AS n FROM locations WHERE type = 'FLOOR'")).toBe(3);
    expect(await n("SELECT count(*) AS n FROM locations WHERE type = 'ROOM'")).toBe(9);
    expect(await n("SELECT count(*) AS n FROM locations WHERE type = 'DESK'")).toBe(36);
    expect(await n("SELECT count(*) AS n FROM categories WHERE kind = 'ASSET' AND id NOT IN (SELECT parent_id FROM categories WHERE parent_id IS NOT NULL)")).toBe(14);
    expect(await n('SELECT count(*) AS n FROM tag_sequences')).toBe(21);
    expect(await n("SELECT count(*) AS n FROM item_models WHERE category_id IN (SELECT id FROM categories WHERE kind = 'ASSET')")).toBe(20);
    expect(await n("SELECT count(*) AS n FROM item_models WHERE category_id IN (SELECT id FROM categories WHERE kind = 'CONSUMABLE')")).toBe(30);
    expect(await n('SELECT count(*) AS n FROM vendors')).toBe(8);
    expect(await n('SELECT count(*) AS n FROM vendors WHERE is_repair_shop')).toBe(2);
    expect(await n('SELECT count(*) AS n FROM kits')).toBe(3);
    expect(await n('SELECT count(*) AS n FROM kit_items')).toBe(9);
    expect(await n('SELECT count(*) AS n FROM request_types')).toBe(10);
    expect(await n('SELECT count(*) AS n FROM approval_rules')).toBe(11);
    expect(await n('SELECT count(*) AS n FROM approval_rule_steps')).toBe(15);
    expect(await n('SELECT count(*) AS n FROM stock_locations')).toBe(4);
    // Register assets, the maintenance loaner, one receipt asset and three disposal assets.
    expect(await n("SELECT count(*) AS n FROM assets WHERE tag NOT IN ('OFT-LAP-98001', 'OFT-MON-98002', 'OFT-LAP-98003')")).toBe(125);
    expect(await n('SELECT count(*) AS n FROM assignments WHERE returned_at IS NULL')).toBeGreaterThan(25);
    expect(await n('SELECT count(*) AS n FROM asset_history')).toBeGreaterThan(120);
    expect(await n('SELECT count(*) AS n FROM requests WHERE employee_event_id IS NULL')).toBeGreaterThanOrEqual(8);
  }, 180_000);

  it('seeds purchasing through quotes, approvals, a mixed goods receipt and an open vendor return', async () => {
    expect(await n('SELECT count(*) AS n FROM purchase_requests')).toBe(4);
    expect(await n('SELECT count(*) AS n FROM purchase_quotes WHERE attachment_id IS NOT NULL')).toBe(3);
    expect(await n('SELECT count(*) AS n FROM purchase_quotes WHERE is_selected AND amount = 300000')).toBe(1);
    expect(await n("SELECT count(*) AS n FROM purchase_orders WHERE status = 'PARTIALLY_RECEIVED' AND total = 300000")).toBe(1);
    expect(await n('SELECT count(*) AS n FROM assets WHERE goods_receipt_line_id IS NOT NULL')).toBe(1);
    expect(await n("SELECT count(*) AS n FROM stock_movements WHERE goods_receipt_line_id IS NOT NULL AND type = 'RECEIVE' AND quantity = 10")).toBe(1);
    expect(await n("SELECT count(*) AS n FROM vendor_returns WHERE status = 'OPEN' AND quantity = 1 AND debit_note_ref = 'DEMO-TRAINING-DN'")).toBe(1);
    expect(await n("SELECT count(*) AS n FROM purchase_requests WHERE status = 'REJECTED'")).toBe(1);
    expect(
      await n(
        "SELECT count(*) AS n FROM approvals a JOIN users u ON u.id = a.approver_id JOIN purchase_requests r ON r.id = a.subject_id WHERE a.subject_type = 'PURCHASE' AND r.status = 'PENDING_APPROVAL' AND u.email = 'cto@outfitted.demo' AND a.status = 'PENDING'",
      ),
    ).toBe(1);
    const approvals = await owner.$queryRaw<{ email: string; status: string; is_override: boolean }[]>`
      SELECT u.email, a.status::text, a.is_override
      FROM approvals a JOIN users u ON u.id = a.approver_id JOIN purchase_requests r ON r.id = a.subject_id
      WHERE a.subject_type = 'PURCHASE' AND r.total_estimate = 650000
      ORDER BY a.step_order`;
    expect(approvals).toEqual([
      { email: 'admin.head@outfitted.demo', status: 'SKIPPED_BY_OVERRIDE', is_override: false },
      { email: 'finance.head@outfitted.demo', status: 'SKIPPED_BY_OVERRIDE', is_override: false },
      { email: 'ceo@outfitted.demo', status: 'APPROVED', is_override: false },
      { email: 'cto@outfitted.demo', status: 'SKIPPED_BY_OVERRIDE', is_override: false },
      { email: 'ceo@outfitted.demo', status: 'APPROVED', is_override: true },
    ]);
  });

  it('seeds a proposed laptop disposal, a certified scrap and a write-off awaiting Finance', async () => {
    expect(
      await n("SELECT count(*) AS n FROM disposals d JOIN assets a ON a.id = d.asset_id WHERE d.status = 'PROPOSED' AND d.method = 'RESALE' AND a.disposal_pending AND a.status = 'IN_STOCK'"),
    ).toBe(1);
    expect(
      await n(
        "SELECT count(*) AS n FROM disposals d JOIN assets a ON a.id = d.asset_id JOIN attachments c ON c.id = d.certificate_attachment_id WHERE d.status = 'COMPLETED' AND d.method = 'SCRAP' AND a.status = 'DISPOSED' AND d.book_value_at_disposal = a.salvage_value AND c.kind = 'CERTIFICATE'",
      ),
    ).toBe(1);
    const steps = await owner.$queryRaw<{ email: string; status: string }[]>`
      SELECT u.email, a.status::text FROM approvals a JOIN users u ON u.id = a.approver_id
      JOIN disposals d ON d.id = a.subject_id JOIN assets ast ON ast.id = d.asset_id
      WHERE a.subject_type = 'WRITE_OFF' AND d.status = 'PROPOSED' AND ast.status = 'ASSIGNED' AND ast.current_holder_id IS NOT NULL AND ast.disposal_pending
      ORDER BY a.step_order`;
    expect(steps).toEqual([
      { email: 'lead@outfitted.demo', status: 'APPROVED' },
      { email: 'finance.head@outfitted.demo', status: 'PENDING' },
    ]);
  });

  it('creates a joiner, a leaver in notice with clearance lines and a mover through the people services', async () => {
    const events = await owner.$queryRawUnsafe<{ type: string; status: string; email: string; user_status: string }[]>(
      `SELECT e.type::text, e.status::text, u.email, u.status::text AS user_status FROM employee_events e JOIN users u ON u.id = e.user_id ORDER BY e.type`,
    );
    expect(events.map((e) => [e.type, e.status])).toEqual([
      ['JOINER', 'PLANNED'],
      ['LEAVER', 'PLANNED'],
      ['MOVER', 'PLANNED'],
    ]);
    expect(events.find((e) => e.type === 'LEAVER')).toMatchObject({ email: 'leaver@outfitted.demo', user_status: 'NOTICE' });
    expect(await n("SELECT count(*) AS n FROM clearance_lines cl JOIN employee_events e ON e.id = cl.employee_event_id WHERE e.type = 'LEAVER' AND cl.status = 'OPEN'")).toBeGreaterThanOrEqual(3);
    expect(await n("SELECT count(*) AS n FROM requests WHERE kind = 'RETURN' AND status = 'IN_FULFILMENT'")).toBe(1);
    expect(await n("SELECT count(*) AS n FROM requests r JOIN approvals a ON a.subject_id = r.id WHERE r.kind = 'NEW_ITEM' AND a.status = 'APPROVED' AND r.employee_event_id IS NOT NULL")).toBe(1);
    expect(await n("SELECT count(*) AS n FROM audit_logs WHERE action IN ('employee.joiner', 'employee.leaver', 'employee.mover')")).toBe(3);
  });

  it('seeds consumable stock through the stock services: 90 days of history, levels equal the ledger, items below their reorder point (4.9.8)', async () => {
    expect(await n("SELECT count(*) AS n FROM stock_locations WHERE kind = 'PANTRY'")).toBe(3);
    for (const type of ['RECEIVE', 'ISSUE', 'BULK_ISSUE', 'TRANSFER_IN', 'ADJUST']) {
      expect([type, (await n(`SELECT count(*) AS n FROM stock_movements WHERE type = '${type}'`)) > 0]).toEqual([type, true]);
    }
    expect(await n("SELECT count(*) AS n FROM stock_movements WHERE occurred_at < now() - interval '80 days'")).toBeGreaterThan(0);
    // every bulk issue is paired with a TRANSFER_IN at a pantry through counterpartId
    expect(
      await n("SELECT count(*) AS n FROM stock_movements b WHERE b.type = 'BULK_ISSUE' AND NOT EXISTS (SELECT 1 FROM stock_movements t WHERE t.counterpart_id = b.id AND t.type = 'TRANSFER_IN')"),
    ).toBe(0);
    // levels equal the ledger (the reconciliation query of 4.6.9)
    expect(
      await n(`SELECT count(*) AS n FROM stock_levels l FULL JOIN (SELECT item_model_id, stock_location_id, sum(quantity) q FROM stock_movements GROUP BY 1, 2) m
        ON m.item_model_id = l.item_model_id AND m.stock_location_id = l.stock_location_id WHERE coalesce(m.q, 0) <> coalesce(l.quantity, 0)`),
    ).toBe(0);
    expect(await n("SELECT count(*) AS n FROM stock_adjustments WHERE status = 'PENDING_APPROVAL'")).toBeGreaterThanOrEqual(1);
    expect(await n("SELECT count(*) AS n FROM stock_counts WHERE status = 'APPLIED'")).toBe(1);
    const below = await n('SELECT count(*) AS n FROM stock_levels l JOIN item_models m ON m.id = l.item_model_id WHERE l.quantity <= coalesce(l.reorder_point, m.reorder_point)');
    expect(below).toBeGreaterThanOrEqual(3);
    // Tea bags at Floor 2 Pantry is below its point with no alert sent yet, so the daily job raises it
    const tea = await owner.$queryRawUnsafe<{ q: string; notified: boolean }[]>(
      `SELECT l.quantity::text AS q, l.low_stock_notified_at IS NOT NULL AS notified FROM stock_levels l JOIN item_models m ON m.id = l.item_model_id JOIN stock_locations s ON s.id = l.stock_location_id
        WHERE m.name = 'Tea bags, 100 pack' AND s.name = 'Floor 2 Pantry' AND l.quantity < coalesce(l.reorder_point, m.reorder_point)`,
    );
    expect(tea).toHaveLength(1);
    expect(tea[0].notified).toBe(false);
  });

  it('creates the people of 4.9.11 with positions, managers and contract users', async () => {
    const email = (e: string) => `${e}@outfitted.demo`;
    const roles = async (e: string) =>
      (
        await owner.$queryRawUnsafe<{ code: string }[]>(`SELECT r.code FROM user_roles ur JOIN roles r ON r.id = ur.role_id JOIN users u ON u.id = ur.user_id WHERE u.email = '${email(e)}' ORDER BY 1`)
      ).map((r) => r.code);
    // Every person also holds EMPLOYEE: the SRS gives requests.create to the other roles "through EMPLOYEE" (5.5).
    expect(await roles('ceo')).toEqual(['EMPLOYEE', 'MANAGER', 'SUPER_ADMIN']);
    expect(await roles('finance.head')).toEqual(['EMPLOYEE', 'FINANCE', 'MANAGER']);
    expect(await roles('admin.head')).toEqual(['ADMIN_STORE', 'EMPLOYEE', 'MANAGER']);
    expect(await roles('sysadmin')).toEqual(['EMPLOYEE', 'SYSTEM_ADMIN']);
    expect(await roles('employee')).toEqual(['EMPLOYEE']);
    expect(await n("SELECT count(*) AS n FROM users WHERE email LIKE '%@outfitted.demo'")).toBe(30);
    expect(await n('SELECT count(*) AS n FROM users WHERE must_change_password')).toBe(0);
    expect(await n('SELECT count(*) AS n FROM users WHERE manager_id IS NULL')).toBe(1);
    expect(await n("SELECT count(*) AS n FROM users WHERE employment_type = 'INTERN' AND contract_ends_at IS NOT NULL")).toBe(1);
    expect(await n("SELECT count(*) AS n FROM users WHERE employment_type = 'CONTRACTOR' AND contract_ends_at IS NOT NULL")).toBe(1);
    expect(await n("SELECT count(*) AS n FROM users u JOIN users m ON m.id = u.manager_id WHERE u.email = 'employee@outfitted.demo' AND m.email = 'lead@outfitted.demo'")).toBe(1);
    const approvers = await owner.$queryRawUnsafe<{ key: string; email: string }[]>(
      `SELECT s.key, u.email FROM settings s JOIN users u ON u.id = (s.value #>> '{}')::uuid WHERE s.key LIKE 'approver.%' ORDER BY 1`,
    );
    expect(approvers).toEqual([
      { key: 'approver.ceo', email: 'ceo@outfitted.demo' },
      { key: 'approver.cto', email: 'cto@outfitted.demo' },
      { key: 'approver.fallback', email: 'finance.head@outfitted.demo' },
      { key: 'approver.financeHead', email: 'finance.head@outfitted.demo' },
    ]);
  });

  it('audits reference data and business workflows under the request IDs of the two seed runs', async () => {
    const perEntity: [string, string][] = [
      ['departments', 'department'],
      ['locations', 'location'],
      ['categories', 'category'],
      ['tag_sequences', 'tag_sequence'],
      ['custom_field_definitions', 'custom_field_definition'],
      ['request_types', 'request_type'],
      ['approval_rules', 'approval_rule'],
      ['vendors', 'vendor'],
      ['item_models', 'item_model'],
      ['software_licenses', 'software_license'],
      ['kits', 'kit'],
      ['stock_locations', 'stock_location'],
      ['users', 'user'],
    ];
    for (const [table, entity] of perEntity) {
      const created = await n(
        `SELECT count(*) AS n FROM audit_logs WHERE entity_type = '${entity}' AND action IN ('master.create','kit.create','license.create','approvalrule.create','customfield.create','user.create')`,
      );
      expect([table, created]).toEqual([table, await n(`SELECT count(*) AS n FROM ${table}`)]);
    }
    expect(await n("SELECT count(*) AS n FROM audit_logs WHERE action = 'setting.update'")).toBeGreaterThanOrEqual(SETTING_DEFINITIONS.length);
    expect(
      await n(
        "SELECT count(*) AS n FROM audit_logs WHERE (actor_type <> 'IMPORT' OR job_name <> 'seed') AND job_name IS DISTINCT FROM 'approval-reminders' AND job_name NOT IN ('maintenance-schedules', 'ticket-auto-close', 'loan-ladder', 'reservation-expiry', 'license-renewals', 'license-reclaim', 'license-unused-report')",
      ),
    ).toBe(0);
    expect(interruptedRequestId).toMatch(/^seed-[0-9a-f]{12}$/);
    expect(await n(`SELECT count(*) AS n FROM audit_logs WHERE request_id NOT IN ('${first.requestId}', '${interruptedRequestId}')`)).toBe(0);
    expect(first.requestId).toMatch(/^seed-[0-9a-f]{12}$/);
    expect(await n("SELECT count(*) AS n FROM audit_logs WHERE actor_type = 'USER' AND action IN ('purchase.request.create', 'disposal.complete', 'writeoff.request')")).toBe(6);
    expect(await n("SELECT count(*) AS n FROM audit_logs WHERE action = 'user.role.change'")).toBeGreaterThanOrEqual(30);
    expect(await n("SELECT count(*) AS n FROM audit_logs WHERE action = 'superadmin.role.grant'")).toBe(1);
    expect(JSON.stringify(await owner.$queryRawUnsafe('SELECT "after" FROM audit_logs WHERE action = \'user.create\''))).not.toContain(DEMO_PASSWORD);
  });

  it('keeps the audit chain intact', async () => {
    const v = await mod.get(AuditVerifier).verifyChain();
    expect(v.ok).toBe(true);
    expect(v.checked).toBe(Number(v.headSequence));
    auditAfterFirst = v.checked;
    expect(first.verification.ok).toBe(true);
  });

  it('is idempotent: a second run creates nothing and writes no audit row', async () => {
    const counts = () =>
      n(
        'SELECT (SELECT count(*) FROM users) + (SELECT count(*) FROM locations) + (SELECT count(*) FROM categories) + (SELECT count(*) FROM item_models) + (SELECT count(*) FROM settings) + (SELECT count(*) FROM approval_rules) + (SELECT count(*) FROM kit_items) AS n',
      );
    const before = await counts();
    // PostgreSQL gives every asset the same creation time during a transactional demo reset.
    await owner.$executeRaw`UPDATE assets SET created_at = (SELECT min(created_at) FROM assets)`;
    const second = await mod.get(SeedRunner).run(resolveSeedOptions({ NODE_ENV: 'test' }), quiet);
    expect(second.ok).toBe(true);
    expect(second.users.created).toBe(0);
    expect(Object.values(second.counts).reduce((a, c) => a + c.created, 0)).toBe(0);
    expect(await counts()).toBe(before);
    expect(await n('SELECT count(*) AS n FROM audit_logs')).toBe(auditAfterFirst);
    expect((await mod.get(AuditVerifier).verifyChain()).ok).toBe(true);
  });

  describe('demo login through the running API', () => {
    let app: INestApplication;
    beforeAll(async () => {
      app = await createAuthApp();
    });
    afterAll(async () => {
      await app?.close();
    });

    it('signs in as ceo@outfitted.demo with the shared demo password, /auth/me and /health/ready work', async () => {
      const agent = request.agent(app.getHttpServer());
      const login = await agent.post('/api/v1/auth/login').set('Origin', ORIGIN).send({ email: 'ceo@outfitted.demo', password: DEMO_PASSWORD });
      expect(login.status).toBe(200);
      const me = await agent.get('/api/v1/auth/me');
      expect(me.status).toBe(200);
      expect(me.body.user.email).toBe('ceo@outfitted.demo');
      expect(me.body.roles.map((r: { code: string }) => r.code).sort()).toEqual(['EMPLOYEE', 'MANAGER', 'SUPER_ADMIN']);
      const ready = await request(app.getHttpServer()).get('/api/v1/health/ready');
      expect(ready.status).toBe(200);
      expect(ready.body.checks.auditChain.ok).toBe(true);
    });

    it('lets sysadmin verify the audit chain and rejects a wrong password', async () => {
      const agent = request.agent(app.getHttpServer());
      expect((await agent.post('/api/v1/auth/login').set('Origin', ORIGIN).send({ email: 'sysadmin@outfitted.demo', password: DEMO_PASSWORD })).status).toBe(200);
      const verify = await agent.post('/api/v1/audit/verify').set('Origin', ORIGIN).send({});
      expect(verify.status).toBe(200);
      expect(verify.body.ok).toBe(true);
      const bad = await request(app.getHttpServer()).post('/api/v1/auth/login').set('Origin', ORIGIN).send({ email: 'ceo@outfitted.demo', password: 'not-the-password' });
      expect(bad.status).toBe(401);
    });
  });
});

describe('seed in production (SEED_MODE=none)', () => {
  const prod = {
    NODE_ENV: 'production',
    JWT_SECRET: 'p'.repeat(40),
    AUDIT_HMAC_KEY: 'k'.repeat(40),
    CORS_ORIGIN: 'https://ims.example.test',
  };
  let mod: TestingModule;
  let owner: PrismaClient;
  const n = async (sql: string): Promise<number> => Number((await owner.$queryRawUnsafe<{ n: bigint }[]>(sql))[0].n);

  beforeAll(async () => {
    resetDatabase();
    owner = ownerClient();
    mod = await seedContext(prod);
  });

  afterAll(async () => {
    await mod?.close();
    await owner?.$disconnect();
  });

  it('loads reference data only: no demo users, no demo password, chain verifies', async () => {
    const report = await mod.get(SeedRunner).run(resolveSeedOptions({ NODE_ENV: 'production', SEED_MODE: 'none' }), quiet);
    expect(report.ok).toBe(true);
    expect(report.mode).toBe('none');
    expect(await n('SELECT count(*) AS n FROM users')).toBe(0);
    expect(await n("SELECT count(*) AS n FROM users WHERE email LIKE '%@outfitted.demo'")).toBe(0);
    expect(await n('SELECT count(*) AS n FROM roles WHERE is_system')).toBe(8);
    expect(await n('SELECT count(*) AS n FROM kits')).toBe(3);
    expect(await n("SELECT count(*) AS n FROM item_models WHERE category_id IN (SELECT id FROM categories WHERE kind = 'CONSUMABLE')")).toBe(0);
    expect(await n('SELECT count(*) AS n FROM vendors')).toBe(0);
    expect(await n('SELECT count(*) AS n FROM purchase_requests')).toBe(0);
    expect(await n('SELECT count(*) AS n FROM disposals')).toBe(0);
    expect(await n("SELECT count(*) AS n FROM locations WHERE type IN ('ROOM','DESK')")).toBe(0);
    expect(await n("SELECT count(*) AS n FROM settings WHERE key LIKE 'approver.%'")).toBe(0);
    expect((await mod.get(AuditVerifier).verifyChain()).ok).toBe(true);
  });

  it('refuses the shared demo password and demo modes in production', async () => {
    const users = mod.get(SeedUsersService);
    const floor = (await owner.$queryRawUnsafe<{ id: string }[]>("SELECT id::text AS id FROM locations WHERE type = 'FLOOR' LIMIT 1"))[0].id;
    await expect(
      users.create({
        employeeCode: 'E9999',
        name: 'Demo Person',
        email: 'demo.person@outfitted.demo',
        departmentId: null,
        managerId: null,
        floorLocationId: floor,
        joinedAt: '2026-01-01',
        roles: ['EMPLOYEE'],
        access: 'demo',
      }),
    ).rejects.toThrow(/demo password/i);
    expect(await n('SELECT count(*) AS n FROM users')).toBe(0);
    expect(() => resolveSeedOptions({ NODE_ENV: 'production', SEED_MODE: 'full' })).toThrow(SeedConfigError);
  });

  it('creates an administrator with a one-time temporary password, never the demo password', async () => {
    const floor = (await owner.$queryRawUnsafe<{ id: string }[]>("SELECT id::text AS id FROM locations WHERE type = 'FLOOR' LIMIT 1"))[0].id;
    const r = await mod.get(ClsService).run(async () => {
      mod.get(RequestContext).setActor({ type: 'IMPORT', id: null, name: 'test', jobName: 'test' });
      return mod.get(SeedUsersService).create({
        employeeCode: 'E0001',
        name: 'Ada Admin',
        email: 'ada@example.test',
        departmentId: null,
        managerId: null,
        floorLocationId: floor,
        joinedAt: '2026-01-01',
        roles: ['SYSTEM_ADMIN', 'EMPLOYEE'],
        access: 'temporary',
      });
    });
    expect(r.created).toBe(true);
    expect(r.temporaryPassword).toMatch(/^[A-Za-z0-9]{16}$/);
    expect(r.temporaryPassword).not.toBe(DEMO_PASSWORD);
    expect(await n("SELECT count(*) AS n FROM users WHERE email = 'ada@example.test' AND must_change_password AND temp_password_expires_at IS NOT NULL")).toBe(1);
    const passwords = mod.get(PasswordService);
    const hash = (await owner.$queryRawUnsafe<{ h: string }[]>("SELECT password_hash AS h FROM users WHERE email = 'ada@example.test'"))[0].h;
    expect(await passwords.verify(hash, DEMO_PASSWORD)).toBe(false);
    expect(await passwords.verify(hash, r.temporaryPassword as string)).toBe(true);
    // The startup guard passes when no demo account accepts the shared password.
    await expect(assertNoDemoPasswords(mod.get(PrismaService), passwords)).resolves.toBeUndefined();
  });

  it('the guard refuses to start when a demo account still has the shared password', async () => {
    const passwords = mod.get(PasswordService);
    const floor = (await owner.$queryRawUnsafe<{ id: string }[]>("SELECT id::text AS id FROM locations WHERE type = 'FLOOR' LIMIT 1"))[0].id;
    const hash = await passwords.hash(DEMO_PASSWORD);
    await owner.$executeRawUnsafe(
      `INSERT INTO users (employee_code, name, email, password_hash, floor_location_id, joined_at) VALUES ('E0777', 'Leftover Demo', 'ceo@outfitted.demo', '${hash}', '${floor}'::uuid, now())`,
    );
    await expect(assertNoDemoPasswords(mod.get(PrismaService), passwords)).rejects.toThrow(/shared demo password/);
  });

  it('the database reset is refused with NODE_ENV=production', () => {
    let failed = false;
    try {
      execFileSync('bash', [join(REPO_ROOT, 'scripts/db/reset.sh')], { env: { ...process.env, NODE_ENV: 'production', ENABLE_DB_RESET: 'true', RESET_SKIP_MIGRATE: '1' }, stdio: 'pipe' });
    } catch (e) {
      failed = true;
      expect(String((e as { stderr?: Buffer }).stderr)).toMatch(/forbidden/);
    }
    expect(failed).toBe(true);
  });
});
