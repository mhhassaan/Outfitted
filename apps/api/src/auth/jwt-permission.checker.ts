import { ExecutionContext, Inject, Injectable, Logger } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { ApiError } from '../common/api-error';
import { ClockService } from '../common/clock.service';
import { ALLOW_PASSWORD_CHANGE_PENDING_KEY, PermissionChecker, Principal } from '../common/permissions';
import { ACCESS_COOKIE } from './auth.constants';
import { PermissionCacheService } from './permission-cache.service';
import { TokenService } from './token.service';

const TOUCH_EVERY_MS = 60_000;

/**
 * Authenticates the `access_token` cookie (FR-AUTH-011, 012, 028). Steps: verify the JWT; load the cached
 * status, tokenVersion and permissions (60 seconds); refuse a deactivated user, an old tokenVersion or a
 * revoked session with 401; enforce the first-login gate with 403 PASSWORD_CHANGE_REQUIRED; return the Principal.
 */
@Injectable()
export class JwtPermissionChecker extends PermissionChecker {
  private readonly logger = new Logger(JwtPermissionChecker.name);
  private readonly lastTouch = new Map<string, number>();

  constructor(
    private readonly tokens: TokenService,
    private readonly cache: PermissionCacheService,
    private readonly reflector: Reflector,
    private readonly clock: ClockService,
  ) {
    super();
  }

  async authenticate(request: unknown, context: ExecutionContext): Promise<Principal> {
    const req = request as Request;
    const token = (req.cookies as Record<string, string> | undefined)?.[ACCESS_COOKIE];
    if (!token) throw ApiError.unauthenticated();
    const claims = await this.tokens.verifyAccess(token);

    const entry = await this.cache.get(claims.sub);
    if (!entry || entry.status === 'INACTIVE') throw new ApiError('UNAUTHENTICATED', 'Authentication required', { reason: 'DEACTIVATED' });
    if (entry.tokenVersion !== claims.tv || this.cache.isSessionRevoked(claims.sid)) {
      throw new ApiError('UNAUTHENTICATED', 'Authentication required', { reason: 'REVOKED' });
    }

    if (entry.mustChangePassword) {
      const allowed = this.reflector.getAllAndOverride<boolean>(ALLOW_PASSWORD_CHANGE_PENDING_KEY, [context.getHandler(), context.getClass()]);
      if (!allowed) throw new ApiError('PASSWORD_CHANGE_REQUIRED', 'You must change your password before continuing');
    }

    this.touch(claims.sid);
    return {
      userId: entry.userId,
      name: entry.name,
      sessionId: claims.sid,
      permissions: new Set(entry.permissions.keys()),
      scopes: entry.permissions,
      roleCodes: entry.roles.map((r) => r.code),
    };
  }

  /** Keeps `RefreshToken.lastActivityAt` current so the idle timeout measures real use (FR-AUTH-032), at most once a minute. */
  private touch(sessionId: string): void {
    const now = this.clock.now().getTime();
    const last = this.lastTouch.get(sessionId);
    if (last !== undefined && now - last < TOUCH_EVERY_MS) return;
    this.lastTouch.set(sessionId, now);
    if (this.lastTouch.size > 5000) for (const [k, t] of this.lastTouch) if (now - t > TOUCH_EVERY_MS) this.lastTouch.delete(k);
    this.tokens.touch(sessionId).catch((e: Error) => this.logger.warn(`could not touch session: ${e.message}`));
  }
}
