import { HealthService } from './health.service';

describe('HealthService.compare', () => {
  const svc = new HealthService({} as never);
  const row = (migration_name: string, finished = true) => ({ migration_name, finished });

  it('counts applied and lists shipped migrations the database lacks', () => {
    const r = svc.compare([row('001_a'), row('002_b')], ['001_a', '002_b', '003_c']);
    expect(r).toMatchObject({ ok: false, method: 'table', applied: 2, expected: 3, pending: ['003_c'], failed: [] });
  });

  it('is ok when everything shipped is applied', () => {
    expect(svc.compare([row('001_a'), row('002_b')], ['001_a', '002_b'])).toMatchObject({ ok: true, pending: [], applied: 2 });
  });

  it('reports a failed or rolled back migration as not ok and pending', () => {
    const r = svc.compare([row('001_a'), row('002_b', false)], ['001_a', '002_b']);
    expect(r).toMatchObject({ ok: false, applied: 1, pending: ['002_b'], failed: ['002_b'] });
  });
});
