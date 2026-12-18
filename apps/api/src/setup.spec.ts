import type { NextFunction, Request, Response } from 'express';
import { rateLimit } from './setup';

function run(mw: ReturnType<typeof rateLimit>, ip: string) {
  const res = { setHeader: jest.fn(), status: jest.fn().mockReturnThis(), json: jest.fn() } as unknown as Response;
  const next = jest.fn() as unknown as NextFunction;
  mw({ ip } as Request, res, next);
  return { res, next };
}

describe('rateLimit', () => {
  it('lets requests through up to the limit and then answers 429 with Retry-After', () => {
    const mw = rateLimit(2);
    expect(run(mw, '1.1.1.1').next).toHaveBeenCalled();
    expect(run(mw, '1.1.1.1').next).toHaveBeenCalled();
    const blocked = run(mw, '1.1.1.1');
    expect(blocked.next).not.toHaveBeenCalled();
    expect(blocked.res.status).toHaveBeenCalledWith(429);
    expect(blocked.res.setHeader).toHaveBeenCalledWith('Retry-After', expect.any(String));
  });
  it('counts each client IP on its own', () => {
    const mw = rateLimit(1);
    run(mw, '2.2.2.2');
    expect(run(mw, '3.3.3.3').next).toHaveBeenCalled();
  });
});
