import type { DashboardResponse, TrendsResponse } from '@outfitted/shared';
import { AuditService } from '../src/audit/audit.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { buildWorld, World } from './requests-helpers';

describe('Dashboard visibility and refresh', () => {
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
  async function panels(person: World['emp']) {
    const response = await person.c.get('/dashboard');
    expect(response.status).toBe(200);
    return (response.body as DashboardResponse).panels;
  }
  it('keeps personal, team, financial and administration panels separate', async () => {
    const employee = await panels(w.emp);
    expect(employee[0].id).toBe('personal');
    expect(employee.map((p) => p.id)).not.toEqual(expect.arrayContaining(['system']));
    expect(employee.some((p) => ['finance-approvals', 'team', 'portfolio', 'audit-activity'].includes(p.id))).toBe(false);
    expect((await panels(w.lead)).map((p) => p.id)).toContain('team');
    expect((await panels(w.fin)).map((p) => p.id)).toContain('finance-approvals');
    expect((await panels(w.sa)).map((p) => p.id)).toContain('system');
  });
  it('refreshes unread totals immediately without mixing recipients', async () => {
    const count = async () => Number((await panels(w.emp))[0].metrics?.find((m) => m.href === '/notifications')?.value);
    const before = await count();
    for (const person of [w.emp, w.other]) await w.owner.notification.create({ data: { userId: person.user.id, type: 'LOW_STOCK', title: 'Low stock', message: 'Test', dedupeKey: 'dashboard-test' } });
    expect(await count()).toBe(before + 1);
    await w.owner.notification.updateMany({ where: { userId: w.emp.user.id, dedupeKey: 'dashboard-test' }, data: { dismissedAt: new Date() } });
    expect(await count()).toBe(before);
  });
  it('loads the executive dashboard with 2,000 assets on the first request', async () => {
    const category = await w.owner.category.create({ data: { name: 'Dashboard equipment', kind: 'ASSET', tagPrefix: 'DBX', usefulLifeMonths: 36 } });
    const item = await w.owner.itemModel.create({ data: { name: 'Dashboard equipment', categoryId: category.id } });
    await w.owner.asset.createMany({
      data: Array.from({ length: 2000 }, (_, i) => ({
        itemModelId: item.id,
        tag: 'OFT-DBX-' + String(i + 1).padStart(5, '0'),
        purchaseCost: 1500,
        inServiceDate: new Date('2025-06-15'),
      })),
    });
    const start = performance.now();
    const result = await panels(w.ceo);
    const elapsed = performance.now() - start;
    expect(result.map((panel) => panel.id)).toContain('portfolio');
    expect(elapsed).toBeLessThan(2000);
  });
  it('gives each role only the trend charts its permissions allow', async () => {
    const ids = async (person: World['emp']) => {
      const response = await person.c.get('/dashboard/trends');
      expect(response.status).toBe(200);
      const body = response.body as TrendsResponse;
      for (const series of body.series) {
        expect(series.points).toHaveLength(8);
        for (const point of series.points) for (const key of series.keys) expect(point.values[key.key]).toEqual(expect.any(Number));
      }
      return body.series.map((series) => series.id);
    };
    expect(await ids(w.emp)).toEqual([]);
    expect(await ids(w.lead)).toEqual(['requests']);
    expect(await ids(w.fin)).toEqual(expect.arrayContaining(['spend']));
    expect(await ids(w.fin)).not.toContain('audit');
    expect(await ids(w.sa)).toEqual(expect.arrayContaining(['audit']));
  });
});
