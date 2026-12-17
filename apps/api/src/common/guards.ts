import { CanActivate, ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { APP_CONFIG, AppConfig } from '../config';
import { ApiError } from './api-error';
import { AUTHENTICATED_KEY, PERMISSIONS_KEY, PUBLIC_KEY, PermissionChecker, Principal } from './permissions';
import { RequestContext } from './request-context.service';

const STATE_CHANGING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * Every POST, PUT, PATCH and DELETE must carry an Origin header on the allowlist, otherwise 403 FORBIDDEN
 * (FR-AUTH-007, NFR-SEC-05). Outside production the API's own origin is added so Swagger "Try it out" works.
 */
@Injectable()
export class OriginGuard implements CanActivate {
  private readonly allowed: Set<string>;

  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {
    this.allowed = new Set(config.allowedOrigins.map(normalise));
    if (config.apiPublicOrigin && !config.isProduction) this.allowed.add(normalise(config.apiPublicOrigin));
  }

  canActivate(context: ExecutionContext): boolean {
    if (context.getType() !== 'http') return true;
    const req = context.switchToHttp().getRequest<Request>();
    if (!STATE_CHANGING.has(req.method.toUpperCase())) return true;
    const origin = req.headers.origin;
    if (typeof origin === 'string' && this.isAllowed(origin, req)) return true;
    throw ApiError.forbidden('Origin not allowed', { reason: 'ORIGIN' });
  }

  isAllowed(origin: string, req: Pick<Request, 'protocol' | 'headers'>): boolean {
    const o = normalise(origin);
    if (this.allowed.has(o)) return true;
    if (!this.config.isProduction) {
      const host = req.headers.host;
      if (host && o === `${req.protocol}://${host}`.toLowerCase()) return true; // the API's own origin
    }
    return false;
  }
}

function normalise(o: string): string {
  return o.trim().replace(/\/+$/, '').toLowerCase();
}

/**
 * Global guard: public routes pass, every other route needs an authenticated principal that holds one of
 * the codes of @RequirePermission. A route with no declaration is refused (fails closed, NFR-SEC-10).
 * Sets the audit actor from the verified principal, never from the body (FR-AUD-032).
 */
@Injectable()
export class PermissionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly checker: PermissionChecker,
    private readonly ctx: RequestContext,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true;
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(PUBLIC_KEY, targets)) return true;

    const codes = this.reflector.getAllAndOverride<string[]>(PERMISSIONS_KEY, targets);
    const req = context.switchToHttp().getRequest<Request & { principal?: Principal }>();
    const principal = await this.checker.authenticate(req, context);
    req.principal = principal;
    this.ctx.setActor({
      type: 'USER',
      id: principal.userId,
      name: principal.name,
      sessionId: principal.sessionId,
      onBehalfOfId: principal.onBehalfOfId ?? null,
    });
    if ((!codes || codes.length === 0) && this.reflector.getAllAndOverride<boolean>(AUTHENTICATED_KEY, targets)) return true;
    if (!codes || codes.length === 0) {
      throw ApiError.forbidden('Route has no permission declaration', { reason: 'NO_PERMISSION_DECLARED' });
    }
    if (!codes.some((c) => principal.permissions.has(c))) {
      throw ApiError.forbidden('Missing permission', { required: codes });
    }
    return true;
  }
}

/** Fail-closed default until the auth phase binds a real PermissionChecker. */
@Injectable()
export class DenyAllPermissionChecker extends PermissionChecker {
  async authenticate(): Promise<Principal> {
    throw ApiError.unauthenticated();
  }
}
