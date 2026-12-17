import { HealthController } from './health.controller';
import { HealthService } from './health.service';

describe('HealthController', () => {
  it('liveness reports ok without touching the database', () => {
    const svc = { readiness: jest.fn() } as unknown as HealthService;
    expect(new HealthController(svc).check().status).toBe('ok');
    expect(svc.readiness).not.toHaveBeenCalled();
  });
});
