import { ExecutionContext } from '@nestjs/common';
import { lastValueFrom, of } from 'rxjs';
import { IdempotencyInterceptor } from './idempotency.interceptor';

function ctx(key: string | undefined, userId = 'u1', path = '/stock/issue') {
  const res = {
    statusCode: 201,
    status(c: number) {
      this.statusCode = c;
      return this;
    },
    setHeader: jest.fn(),
  };
  const req = { method: 'POST', path, principal: { userId }, header: (n: string) => (n === 'idempotency-key' ? key : undefined) };
  return { res, c: { getType: () => 'http', switchToHttp: () => ({ getRequest: () => req, getResponse: () => res }) } as unknown as ExecutionContext };
}

describe('IdempotencyInterceptor', () => {
  it('runs the handler one time for the same key and replays the answer', async () => {
    const i = new IdempotencyInterceptor();
    let runs = 0;
    const handler = {
      handle: () => {
        runs += 1;
        return of({ n: runs });
      },
    };
    const a = await lastValueFrom(i.intercept(ctx('k1').c, handler));
    const b = await lastValueFrom(i.intercept(ctx('k1').c, handler));
    expect(runs).toBe(1);
    expect(b).toEqual(a);
  });
  it('runs again for another key, another user, or no key', async () => {
    const i = new IdempotencyInterceptor();
    let runs = 0;
    const handler = {
      handle: () => {
        runs += 1;
        return of(runs);
      },
    };
    await lastValueFrom(i.intercept(ctx('k1').c, handler));
    await lastValueFrom(i.intercept(ctx('k2').c, handler));
    await lastValueFrom(i.intercept(ctx('k1', 'u2').c, handler));
    await lastValueFrom(i.intercept(ctx(undefined).c, handler));
    expect(runs).toBe(4);
  });
});
