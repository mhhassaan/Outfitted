import { createHash, randomUUID } from 'node:crypto';
import { AuditService } from '../src/audit/audit.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { buildWorld, World } from './requests-helpers';

/**
 * Job level tests (SRS 5.4, T-72 style): each job is run through the real route and its effect on the data is
 * checked, not only that it ran. Covers the audit verify, audit purge guard, leaver anonymisation, the three
 * cleanup jobs and the monthly stock count reminder.
 */
describe('scheduled jobs change only what they should', () => {
  let w: World;
  const DAY = 86_400_000;
  const ago = (days: number) => new Date(Date.now() - days * DAY);
  const hash = () => createHash('sha256').update(randomUUID()).digest('hex');
  const run = async (name: string, body: Record<string, unknown> = {}) => (await w.sa.c.post(`/jobs/${name}/run`, body).expect(200)).body;

  beforeAll(async () => {
    w = await buildWorld();
  });
  afterAll(async () => {
    if (!w) return;
    await w.app.get(AuditService).flushDenied();
    await w.app.get(PrismaService).$disconnect();
    await w.owner.$disconnect();
    await w.app.close();
  });

  it('token-cleanup deletes reset and refresh tokens expired over 30 days ago and keeps recent ones', async () => {
    const { owner, emp } = w;
    const old = await owner.passwordResetToken.create({ data: { userId: emp.user.id, tokenHash: hash(), expiresAt: ago(45) } });
    const recent = await owner.passwordResetToken.create({ data: { userId: emp.user.id, tokenHash: hash(), expiresAt: ago(2) } });
    const oldRefresh = await owner.refreshToken.create({ data: { userId: emp.user.id, tokenHash: hash(), familyId: randomUUID(), expiresAt: ago(45) } });
    const result = await run('token-cleanup');
    expect(result.status).toBe('SUCCESS');
    expect(await owner.passwordResetToken.findUnique({ where: { id: old.id } })).toBeNull();
    expect(await owner.passwordResetToken.findUnique({ where: { id: recent.id } })).not.toBeNull();
    expect(await owner.refreshToken.findUnique({ where: { id: oldRefresh.id } })).toBeNull();
    expect(result.itemsProcessed).toBeGreaterThanOrEqual(2);
  });

  it('notification-purge removes read notifications after the retention days and unread ones after a year', async () => {
    const { owner, emp } = w;
    const make = (key: string, extra: Record<string, unknown>) =>
      owner.notification.create({ data: { userId: emp.user.id, type: 'LOW_STOCK', title: 'Job test', message: 'Job test', dedupeKey: `JOBTEST:${key}`, ...extra } });
    const oldRead = await make('old-read', { readAt: ago(200), createdAt: ago(210) });
    const freshRead = await make('fresh-read', { readAt: ago(5), createdAt: ago(6) });
    const oldUnread = await make('old-unread', { createdAt: ago(400) });
    const freshUnread = await make('fresh-unread', { createdAt: ago(30) });
    const result = await run('notification-purge');
    expect(result.status).toBe('SUCCESS');
    const left = await owner.notification.findMany({ where: { id: { in: [oldRead.id, freshRead.id, oldUnread.id, freshUnread.id] } }, select: { id: true } });
    expect(left.map((n) => n.id).sort()).toEqual([freshRead.id, freshUnread.id].sort());
  });

  it('import-cleanup deletes dry runs older than the retention days and keeps applied batches and fresh dry runs', async () => {
    const { owner, sa } = w;
    const batch = (fileHash: string, extra: Record<string, unknown>) =>
      owner.importBatch.create({ data: { entity: 'LOCATIONS', fileName: 'job-test.csv', fileHash, totalRows: 1, dryRun: true, status: 'VALIDATED', uploadedById: sa.user.id, ...extra } as never });
    const stale = await batch(hash(), { createdAt: ago(40) });
    const fresh = await batch(hash(), {});
    const applied = await batch(hash(), { dryRun: false, status: 'APPLIED', appliedById: sa.user.id, appliedAt: ago(40), createdAt: ago(40) });
    const result = await run('import-cleanup');
    expect(result.status).toBe('SUCCESS');
    expect(await owner.importBatch.findUnique({ where: { id: stale.id } })).toBeNull();
    expect(await owner.importBatch.findUnique({ where: { id: fresh.id } })).not.toBeNull();
    expect(await owner.importBatch.findUnique({ where: { id: applied.id } })).not.toBeNull();
  });

  it('anonymise-leavers pseudonymises a leaver after the retention years and leaves recent leavers alone', async () => {
    const { owner, emp, other } = w;
    const years = Number((await owner.setting.findFirst({ where: { key: 'retention.leaverAnonymiseYears', categoryId: null } }))?.value ?? 3);
    const beforeName = emp.user.name;
    await owner.user.update({ where: { id: emp.user.id }, data: { status: 'INACTIVE', leftAt: new Date(Date.now() - (years * 365 + 30) * DAY) } });
    await owner.user.update({ where: { id: other.user.id }, data: { status: 'INACTIVE', leftAt: new Date(Date.now() - 30 * DAY) } });
    const result = await run('anonymise-leavers');
    expect(result.status).toBe('SUCCESS');
    const gone = await owner.user.findUniqueOrThrow({ where: { id: emp.user.id } });
    expect(gone.anonymisedAt).not.toBeNull();
    expect(gone.name).not.toBe(beforeName);
    expect(gone.name).toContain('Former employee');
    const kept = await owner.user.findUniqueOrThrow({ where: { id: other.user.id } });
    expect(kept.anonymisedAt).toBeNull();
    await owner.user.update({ where: { id: other.user.id }, data: { status: 'ACTIVE', leftAt: null } });
  });

  it('audit-purge deletes nothing when no row is past the retention and the chain still verifies', async () => {
    const before = await w.owner.auditLog.count();
    const result = await run('audit-purge');
    expect(['SUCCESS', 'SKIPPED']).toContain(result.status);
    expect(await w.owner.auditLog.count()).toBeGreaterThanOrEqual(before);
    const verify = await w.sa.c.get('/audit/verify').expect(200);
    expect(verify.body.breaks).toEqual([]);
  });

  it('stock-count-reminder tells store keepers once per month for each location without a count', async () => {
    const { owner, sa, store } = w;
    const loc = await owner.stockLocation.create({ data: { name: 'Job test store', kind: 'STORE', responsiblePersonId: store.user.id } });
    // 2026-12-01 is a Tuesday: the first working day of December 2026.
    const first = await run('stock-count-reminder', { asOf: '2026-12-01' });
    expect(first.status).toBe('SUCCESS');
    const key = `STOCK_COUNT_DUE:${loc.id}:2026-12`;
    expect(await owner.notification.count({ where: { dedupeKey: key, userId: store.user.id } })).toBe(1);
    const second = await run('stock-count-reminder', { asOf: '2026-12-01' });
    expect(second.status).toBe('SUCCESS');
    expect(await owner.notification.count({ where: { dedupeKey: key } })).toBe(1);
    const notFirst = await run('stock-count-reminder', { asOf: '2026-12-02' });
    expect(notFirst.itemsCreated).toBe(0);
    expect(sa.user.id).toBeDefined();
  });

  it('audit-verify passes on a clean chain, then reports the exact break and alerts every administrator', async () => {
    const { owner, sa } = w;
    const clean = await run('audit-verify');
    expect(clean.status).toBe('SUCCESS');
    const row = await owner.$queryRaw<{ sequence: bigint }[]>`SELECT sequence FROM audit_logs ORDER BY sequence LIMIT 1 OFFSET 3`;
    const seq = row[0].sequence;
    const original = (await owner.$queryRaw<{ after: unknown }[]>`SELECT "after" FROM audit_logs WHERE sequence = ${seq}`)[0].after;
    const rewrite = (value: unknown) =>
      owner.$transaction(async (tx) => {
        await tx.$executeRawUnsafe('ALTER TABLE audit_logs DISABLE TRIGGER USER');
        await tx.$executeRawUnsafe(`UPDATE audit_logs SET "after" = $1::jsonb WHERE sequence = ${seq}`, JSON.stringify(value));
        await tx.$executeRawUnsafe('ALTER TABLE audit_logs ENABLE TRIGGER USER');
      });
    await rewrite({ forged: true });
    try {
      const broken = await run('audit-verify');
      expect(broken.status).toBe('FAILED');
      expect(broken.error).toContain(`sequence ${seq}`);
      const alerts = await owner.notification.findMany({ where: { type: 'AUDIT_CHAIN_BROKEN', userId: sa.user.id } });
      expect(alerts.length).toBeGreaterThanOrEqual(1);
    } finally {
      await rewrite(original);
    }
    expect((await run('audit-verify')).status).toBe('SUCCESS');
  });
});
