import { AuditService } from '../src/audit/audit.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { buildWorld, World } from './requests-helpers';

describe('Financial closes', () => {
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
  const annual = '/jobs/year-end-snapshot/run';
  const monthly = '/jobs/monthly-depreciation/run';
  it('limits manual closes and validates calendar dates', async () => {
    expect((await w.fin.c.post(annual, { asOf: '2026-06-30' })).status).toBe(403);
    expect((await w.sa.c.post(monthly, { asOf: '2026-02-29' })).status).toBe(400);
    expect((await w.sa.c.post(annual, { asOf: '2026-05-31' })).body.status).toBe('SKIPPED');
  });
  it('keeps the original month and year immutable after a cost edit and repeat run', async () => {
    const category = await w.owner.category.create({ data: { name: 'Closing equipment', kind: 'ASSET', tagPrefix: 'FYE', usefulLifeMonths: 24 } });
    const item = await w.owner.itemModel.create({ data: { categoryId: category.id, name: 'Closing equipment' } });
    const asset = await w.owner.asset.create({ data: { itemModelId: item.id, tag: 'OFT-FYE-00001', inServiceDate: new Date('2025-07-01'), purchaseCost: '2400.00', salvageValue: 0 } });
    const asOf = '2026-06-30';
    const close = await w.sa.c.post(annual, { asOf });
    expect(close.body).toMatchObject({ status: 'SUCCESS', itemsCreated: 1 });
    const row = await w.owner.yearEndSnapshot.findUniqueOrThrow({ where: { fiscalYearStart: new Date('2025-07-01') } });
    expect(row.totalBookValue.toFixed(2)).toBe('1200.00');
    expect(row.depreciationForYear.toFixed(2)).toBe('1200.00');
    await w.owner.asset.update({ where: { id: asset.id }, data: { purchaseCost: 3000 } });
    for (const path of [monthly, annual]) expect((await w.sa.c.post(path, { asOf })).body.status).toBe('SKIPPED');
    const monthEnd = new Date(asOf);
    const frozen = await w.owner.monthlyDepreciation.findUniqueOrThrow({ where: { monthEnd } });
    expect(frozen.payload).toMatchObject({ assets: expect.arrayContaining([expect.objectContaining({ id: asset.id, bookValue: '1200.00' })]) });
    await expect(w.owner.monthlyDepreciation.delete({ where: { monthEnd } })).rejects.toThrow();
    expect(await w.owner.auditLog.count({ where: { action: 'report.year_end_snapshot' } })).toBe(1);
  });
});
