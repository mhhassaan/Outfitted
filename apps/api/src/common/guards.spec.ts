import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AppConfig } from '../config';
import { ApiError } from './api-error';
import { OriginGuard, PermissionGuard } from './guards';
import { AUTHENTICATED_KEY, PERMISSIONS_KEY, PUBLIC_KEY, PermissionChecker, Principal } from './permissions';

const config = (over: Partial<AppConfig> = {}): AppConfig => ({ allowedOrigins: ['https://app.test'], isProduction: false, apiPublicOrigin: undefined, ...over }) as AppConfig;

function http(method: string, headers: Record<string, string> = {}, protocol = 'http'): ExecutionContext {
  return {
    getType: () => 'http',
    getHandler: () => () => undefined,
    getClass: () => class {},
    switchToHttp: () => ({ getRequest: () => ({ method, headers, protocol }) }),
  } as unknown as ExecutionContext;
}

describe('OriginGuard (FR-AUTH-007, NFR-SEC-05)', () => {
  const guard = new OriginGuard(config());
  it('lets reads through without an Origin', () => {
    expect(guard.canActivate(http('GET'))).toBe(true);
  });
  it.each(['POST', 'PUT', 'PATCH', 'DELETE'])('%s needs an allowed Origin', (m) => {
    expect(guard.canActivate(http(m, { origin: 'https://app.test' }))).toBe(true);
    expect(() => guard.canActivate(http(m))).toThrow(expect.objectContaining({ code: 'FORBIDDEN' }));
    expect(() => guard.canActivate(http(m, { origin: 'https://evil.test' }))).toThrow(expect.objectContaining({ code: 'FORBIDDEN' }));
  });
  it('ignores case and a trailing slash', () => {
    expect(guard.canActivate(http('POST', { origin: 'HTTPS://APP.test/' }))).toBe(true);
  });
  it('adds the API own origin outside production only (Swagger)', () => {
    const own = { origin: 'http://localhost:3001', host: 'localhost:3001' };
    expect(guard.canActivate(http('POST', own))).toBe(true);
    const prod = new OriginGuard(config({ isProduction: true }));
    expect(() => prod.canActivate(http('POST', own))).toThrow(ApiError);
  });
});

describe('PermissionGuard', () => {
  const principal: Principal = { userId: 'u', name: 'U', sessionId: null, permissions: new Set(['audit.read']) };
  const checker: PermissionChecker = { authenticate: async () => principal };
  const ctxService = { setActor: jest.fn() } as never;
  const reflect = (meta: Record<string, unknown>) => ({ getAllAndOverride: (k: string) => meta[k] }) as unknown as Reflector;

  it('passes public routes without authenticating', async () => {
    const failing: PermissionChecker = {
      authenticate: async () => {
        throw ApiError.unauthenticated();
      },
    };
    expect(await new PermissionGuard(reflect({ [PUBLIC_KEY]: true }), failing, ctxService).canActivate(http('GET'))).toBe(true);
  });
  it('fails closed on a route with no declaration', async () => {
    await expect(new PermissionGuard(reflect({}), checker, ctxService).canActivate(http('GET'))).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
  it('lets any authenticated user through a route marked @Authenticated, but still fails closed without one', async () => {
    await expect(new PermissionGuard(reflect({ [AUTHENTICATED_KEY]: true }), checker, ctxService).canActivate(http('GET'))).resolves.toBe(true);
    const none: PermissionChecker = {
      authenticate: async () => {
        throw ApiError.unauthenticated();
      },
    };
    await expect(new PermissionGuard(reflect({ [AUTHENTICATED_KEY]: true }), none, ctxService).canActivate(http('GET'))).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
  });
  it('requires one of the listed codes', async () => {
    await expect(new PermissionGuard(reflect({ [PERMISSIONS_KEY]: ['audit.read'] }), checker, ctxService).canActivate(http('GET'))).resolves.toBe(true);
    await expect(new PermissionGuard(reflect({ [PERMISSIONS_KEY]: ['settings.manage'] }), checker, ctxService).canActivate(http('GET'))).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
  it('401 when the checker cannot authenticate', async () => {
    const none: PermissionChecker = {
      authenticate: async () => {
        throw ApiError.unauthenticated();
      },
    };
    await expect(new PermissionGuard(reflect({ [PERMISSIONS_KEY]: ['x'] }), none, ctxService).canActivate(http('GET'))).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
  });
});
