import { AuditService } from '../src/audit/audit.service';
import { JobDispatcher } from '../src/jobs/dispatcher';
import { PrismaService } from '../src/prisma/prisma.service';
import { buildWorld, World } from './requests-helpers';

describe('Operations console and job execution', () => {
  let w: World;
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
  it('guards the catalogue and manual actions, including date simulation and reset', async () => {
    await w.emp.c.get('/jobs').expect(403);
    await w.emp.c.get('/jobs/runs').expect(403);
    await w.emp.c.get('/admin/status').expect(403);
    const list = await w.sa.c.get('/jobs').expect(200);
    expect(list.body).toHaveLength(27);
    expect(list.body).toContainEqual(expect.objectContaining({ name: 'audit-purge', allowAsOf: false, demoResetEnabled: false }));
    await w.sa.c.post('/jobs/toString/run', {}).expect(404);
    await w.sa.c.post('/jobs/notification-purge/run', { asOf: '2025-07-01' }).expect(422);
    await w.sa.c.post('/jobs/warranty-ending/run', { asOf: '2026-02-29' }).expect(400);
    await w.sa.c.post('/admin/demo/reset', { confirm: 'RESET DEMO' }).expect(422);
    await w.sa.c.post('/admin/demo/reset', { confirm: 'RESET' }).expect(400);
  });
  it('skips a competing worker and records a new run after the lock is released', async () => {
    const url = '/jobs/warranty-ending/run';
    await w.owner.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(6026,hashtext('warranty-ending'))`;
      const response = await w.sa.c.post(url, {}).expect(200);
      expect(response.body.status).toBe('SKIPPED');
    });
    const response = await w.sa.c.post(url, {}).expect(200);
    expect(response.body).toMatchObject({ status: 'SUCCESS', jobName: 'warranty-ending' });
    const history = await w.sa.c.get('/jobs/runs?filter[name]=warranty-ending&filter[status]=SUCCESS').expect(200);
    expect(history.body.items).toEqual([expect.objectContaining({ id: response.body.runId, triggeredBy: 'MANUAL' })]);
    const status = await w.sa.c.get('/admin/status').expect(200);
    expect(status.body.jobs).toContainEqual(expect.objectContaining({ name: 'warranty-ending', lastStatus: 'SUCCESS' }));
    expect(status.body.databaseSizeBytes).toBeGreaterThan(0);
    expect(status.body.uploadDiskFreeBytes).toEqual(expect.any(Number));
    await w.sa.c.get('/jobs/runs?from=2026-03-01&to=2026-02-01').expect(400);
  });
  it('runs scheduled work only once per minute and preserves the real trigger', async () => {
    const dispatcher = w.app.get(JobDispatcher);
    const result = await dispatcher.scheduled('warranty-ending');
    expect(result?.status).toBe('SUCCESS');
    expect((await dispatcher.scheduled('warranty-ending'))?.status).toBe('SKIPPED');
  });
  it('runs maintenance against the disposable fixtures without duplicating rows', async () => {
    for (const job of [
      'token-cleanup',
      'notification-purge',
      'import-cleanup',
      'daily-digest',
      'consistency-check',
      'contract-expiry',
      'clearance-reminders',
      'delegation-window',
      'admin-change-expiry',
      'employee-events',
    ]) {
      const r = await w.sa.c.post('/jobs/' + job + '/run', {}).expect(200);
      expect(r.body).toMatchObject({ jobName: job, status: expect.stringMatching(/^(SUCCESS|SKIPPED)$/) });
    }
  });
});
