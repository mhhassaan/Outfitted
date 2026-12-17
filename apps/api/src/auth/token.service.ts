import { Inject, Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { createHash, createHmac, randomUUID } from 'node:crypto';
import { AuditAction } from '../audit/audit-actions';
import { AuditService } from '../audit/audit.service';
import { ApiError } from '../common/api-error';
import { ClockService } from '../common/clock.service';
import { RequestContext } from '../common/request-context.service';
import { APP_CONFIG, AppConfig } from '../config';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { JWT_ISSUER } from './auth.constants';
import { PermissionCacheService } from './permission-cache.service';
import { PasswordService } from './password.service';

export type RevokeReasonCode = 'LOGOUT' | 'ROTATED' | 'REUSE_DETECTED' | 'PASSWORD_CHANGE' | 'ADMIN_SIGNOUT' | 'USER_SIGNOUT' | 'DEACTIVATED';

export interface AccessClaims {
  sub: string;
  /** Session id: the refresh token family. */
  sid: string;
  /** User tokenVersion at issue time. */
  tv: number;
}

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  sessionId: string;
  userId: string;
}

export interface SessionView {
  id: string;
  createdAt: string;
  lastActivityAt: string;
  ip: string | null;
  userAgent: string | null;
  current?: boolean;
}

interface TokenRow {
  id: string;
  user_id: string;
  family_id: string;
  token_hash: string;
  expires_at: Date;
  revoked_at: Date | null;
  revoked_reason: string | null;
  replaced_by_id: string | null;
  replaced_at: Date | null;
  last_activity_at: Date;
}

export const sha256 = (v: string): string => createHash('sha256').update(v).digest('hex');

/**
 * Access JWTs and rotating refresh tokens (FR-AUTH-001, 005, 006, 032, NFR-SEC-03).
 *
 * The refresh token is 32 random bytes, stored only as a SHA-256 hash. Rotation derives the successor
 * deterministically from the used token with a server key (HMAC), so a second use inside the grace window
 * can be answered with the very same new token although only hashes are stored.
 */
@Injectable()
export class TokenService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly clock: ClockService,
    private readonly ctx: RequestContext,
    private readonly cache: PermissionCacheService,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  signAccess(userId: string, sessionId: string, tokenVersion: number): Promise<string> {
    const claims: AccessClaims = { sub: userId, sid: sessionId, tv: tokenVersion };
    return this.jwt.signAsync(claims, {
      expiresIn: this.config.jwt.accessTtlSeconds,
      issuer: JWT_ISSUER,
      algorithm: 'HS256',
      // iat comes from the real clock; expiry is checked against it, not the application clock
    });
  }

  async verifyAccess(token: string): Promise<AccessClaims> {
    try {
      const c = await this.jwt.verifyAsync<AccessClaims>(token, { issuer: JWT_ISSUER, algorithms: ['HS256'] });
      if (typeof c.sub !== 'string' || typeof c.sid !== 'string' || typeof c.tv !== 'number') throw new Error('claims');
      return c;
    } catch (e) {
      const expired = (e as Error)?.name === 'TokenExpiredError';
      throw new ApiError('UNAUTHENTICATED', 'Authentication required', { reason: expired ? 'EXPIRED' : 'INVALID' });
    }
  }

  private successorOf(oldHash: string): string {
    return createHmac('sha256', this.config.jwt.secret).update(`refresh-successor:${oldHash}`).digest('base64url');
  }

  private expiry(): Date {
    return new Date(this.clock.now().getTime() + this.config.jwt.refreshTtlDays * 86_400_000);
  }

  /** Starts a session: a new family with its first refresh token. Call inside the login transaction. */
  async startSession(userId: string, tokenVersion: number): Promise<TokenPair> {
    const raw = PasswordService.randomToken();
    const family = randomUUID();
    const now = this.clock.now();
    const meta = this.ctx.meta;
    await this.prisma.client.$executeRaw`
      INSERT INTO refresh_tokens (user_id, token_hash, family_id, expires_at, last_activity_at, user_agent, ip, created_at, updated_at)
      VALUES (${userId}::uuid, ${sha256(raw)}, ${family}::uuid, ${this.expiry()}, ${now}, ${meta.userAgent}, ${meta.ip}::inet, ${now}, ${now})`;
    return { userId, sessionId: family, refreshToken: raw, accessToken: await this.signAccess(userId, family, tokenVersion) };
  }

  /**
   * Rotates a refresh token (FR-AUTH-005, 032). Returns the new pair. A repeat of the just-rotated token inside
   * `auth.refreshGraceSeconds` returns the same new pair; a later repeat revokes the family and fails.
   * Throws 401 UNAUTHENTICATED with `details.reason` INVALID, EXPIRED, IDLE, REUSED or DEACTIVATED.
   */
  async rotate(rawToken: string): Promise<TokenPair> {
    const graceMs = (await this.settings.get<number>('auth.refreshGraceSeconds')) * 1000;
    const idleMs = (await this.settings.get<number>('session.idleMinutes')) * 60_000;
    const hash = sha256(rawToken);

    type Outcome =
      | { kind: 'ok'; pair: Omit<TokenPair, 'accessToken'>; tokenVersion: number }
      | { kind: 'fail'; reason: string; revokedFamily?: string };

    const out = await this.prisma.runInTx<Outcome>(async () => {
      const db = this.prisma.client;
      const rows = await db.$queryRaw<TokenRow[]>`
        SELECT id::text AS id, user_id::text AS user_id, family_id::text AS family_id, token_hash, expires_at, revoked_at,
               revoked_reason::text AS revoked_reason, replaced_by_id::text AS replaced_by_id, replaced_at, last_activity_at
        FROM refresh_tokens WHERE token_hash = ${hash} FOR UPDATE`;
      const row = rows[0];
      if (!row) return { kind: 'fail', reason: 'INVALID' };
      const now = this.clock.now();
      const users = await db.$queryRaw<{ name: string; status: string; token_version: number }[]>`
        SELECT name, status::text AS status, token_version FROM users WHERE id = ${row.user_id}::uuid`;
      const user = users[0];
      if (!user || user.status === 'INACTIVE') return { kind: 'fail', reason: 'DEACTIVATED' };
      this.ctx.setActor({ type: 'USER', id: row.user_id, name: user.name, sessionId: row.family_id });

      if (row.revoked_at || row.replaced_by_id) {
        // Used before. Inside the grace window: answer with the same successor (parallel tabs).
        const rotated = row.replaced_by_id !== null && row.revoked_reason === 'ROTATED' && row.replaced_at;
        if (rotated && now.getTime() - (row.replaced_at as Date).getTime() <= graceMs) {
          const succ = await db.$queryRaw<TokenRow[]>`
            SELECT id::text AS id, user_id::text AS user_id, family_id::text AS family_id, token_hash, expires_at, revoked_at,
                   revoked_reason::text AS revoked_reason, replaced_by_id::text AS replaced_by_id, replaced_at, last_activity_at
            FROM refresh_tokens WHERE id = ${row.replaced_by_id}::uuid`;
          if (succ[0] && !succ[0].revoked_at && succ[0].expires_at > now) {
            return { kind: 'ok', pair: { userId: row.user_id, sessionId: row.family_id, refreshToken: this.successorOf(hash) }, tokenVersion: user.token_version };
          }
        }
        // Revoked for another reason (logout, admin sign-out) is a plain refusal; a rotated token used again
        // after the grace window is theft: revoke the whole family.
        if (row.revoked_reason === 'ROTATED') {
          await this.revokeFamilyInTx(row.family_id, 'REUSE_DETECTED');
          await this.audit.record({
            action: AuditAction.AUTH_SESSION_REVOKE,
            entityType: 'session',
            entityId: row.family_id,
            after: { sessionId: row.family_id, reason: 'REUSE_DETECTED' },
          });
          return { kind: 'fail', reason: 'REUSED', revokedFamily: row.family_id };
        }
        return { kind: 'fail', reason: 'INVALID' };
      }
      if (row.expires_at <= now) return { kind: 'fail', reason: 'EXPIRED' };
      if (now.getTime() - row.last_activity_at.getTime() > idleMs) return { kind: 'fail', reason: 'IDLE' };

      const next = this.successorOf(hash);
      const inserted = await db.$queryRaw<{ id: string }[]>`
        INSERT INTO refresh_tokens (user_id, token_hash, family_id, expires_at, last_activity_at, user_agent, ip, created_at, updated_at)
        SELECT user_id, ${sha256(next)}::char(64), family_id, ${this.expiry()}::timestamptz, ${now}::timestamptz, ${this.ctx.meta.userAgent ?? null}::varchar, COALESCE(${this.ctx.meta.ip}::inet, ip), ${now}::timestamptz, ${now}::timestamptz
        FROM refresh_tokens WHERE id = ${row.id}::uuid
        RETURNING id::text AS id`;
      await db.$executeRaw`
        UPDATE refresh_tokens SET revoked_at = ${now}, revoked_reason = 'ROTATED'::revoke_reason,
          replaced_by_id = ${inserted[0].id}::uuid, replaced_at = ${now}, updated_at = ${now}
        WHERE id = ${row.id}::uuid`;
      return { kind: 'ok', pair: { userId: row.user_id, sessionId: row.family_id, refreshToken: next }, tokenVersion: user.token_version };
    });

    if (out.kind === 'fail') {
      if (out.revokedFamily) this.cache.markSessionRevoked(out.revokedFamily);
      throw new ApiError('UNAUTHENTICATED', 'Session expired, sign in again', { reason: out.reason });
    }
    return { ...out.pair, accessToken: await this.signAccess(out.pair.userId, out.pair.sessionId, out.tokenVersion) };
  }

  /** Refreshes `lastActivityAt` of the live token of a session (throttled by the caller). */
  async touch(sessionId: string): Promise<void> {
    const now = this.clock.now();
    await this.prisma.$executeRaw`
      UPDATE refresh_tokens SET last_activity_at = ${now}
      WHERE family_id = ${sessionId}::uuid AND revoked_at IS NULL`;
  }

  /** Revokes every live token of one session. Runs in the caller's transaction. Returns the number revoked. */
  async revokeFamilyInTx(sessionId: string, reason: RevokeReasonCode, byUserId: string | null = null): Promise<number> {
    const now = this.clock.now();
    return this.prisma.client.$executeRaw`
      UPDATE refresh_tokens SET revoked_at = ${now}, revoked_reason = ${reason}::revoke_reason, revoked_by_id = ${byUserId}::uuid, updated_at = ${now}
      WHERE family_id = ${sessionId}::uuid AND revoked_at IS NULL`;
  }

  /**
   * Revokes every live session of a user, optionally keeping one. Returns the revoked session ids so the
   * caller can mark them in the permission cache after commit.
   */
  async revokeUserSessionsInTx(userId: string, reason: RevokeReasonCode, opts: { exceptSessionId?: string | null; byUserId?: string | null } = {}): Promise<string[]> {
    const now = this.clock.now();
    const rows = await this.prisma.client.$queryRaw<{ family_id: string }[]>`
      UPDATE refresh_tokens SET revoked_at = ${now}, revoked_reason = ${reason}::revoke_reason, revoked_by_id = ${opts.byUserId ?? null}::uuid, updated_at = ${now}
      WHERE user_id = ${userId}::uuid AND revoked_at IS NULL
        AND (${opts.exceptSessionId ?? null}::uuid IS NULL OR family_id <> ${opts.exceptSessionId ?? null}::uuid)
      RETURNING family_id::text AS family_id`;
    return [...new Set(rows.map((r) => r.family_id))];
  }

  /** Live sessions of a user: one per family that has an unrevoked, unexpired, non-idle token (FR-AUTH-031). */
  async listSessions(userId: string, currentSessionId?: string | null): Promise<SessionView[]> {
    const idleMs = (await this.settings.get<number>('session.idleMinutes')) * 60_000;
    const now = this.clock.now();
    const cutoff = new Date(now.getTime() - idleMs);
    const rows = await this.prisma.client.$queryRaw<{ id: string; created_at: Date; last_activity_at: Date; ip: string | null; user_agent: string | null }[]>`
      SELECT f.family_id::text AS id, MIN(t.created_at) AS created_at, MAX(t.last_activity_at) AS last_activity_at,
             (ARRAY_AGG(host(t.ip) ORDER BY t.created_at))[1] AS ip,
             (ARRAY_AGG(t.user_agent ORDER BY t.created_at))[1] AS user_agent
      FROM (SELECT DISTINCT family_id FROM refresh_tokens
            WHERE user_id = ${userId}::uuid AND revoked_at IS NULL AND expires_at > ${now} AND last_activity_at >= ${cutoff}) f
      JOIN refresh_tokens t ON t.family_id = f.family_id
      GROUP BY f.family_id
      ORDER BY MAX(t.last_activity_at) DESC`;
    return rows.map((r) => ({
      id: r.id,
      createdAt: r.created_at.toISOString(),
      lastActivityAt: r.last_activity_at.toISOString(),
      ip: r.ip,
      userAgent: r.user_agent,
      ...(currentSessionId !== undefined ? { current: r.id === currentSessionId } : {}),
    }));
  }
}
