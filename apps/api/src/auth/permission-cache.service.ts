import { Inject, Injectable } from '@nestjs/common';
import { ClockService } from '../common/clock.service';
import type { Scope } from '../common/permissions';
import { APP_CONFIG, AppConfig } from '../config';
import { PrismaService } from '../prisma/prisma.service';
import { widestScope } from './scope';

export const PERMISSION_CACHE_TTL_MS = 60_000;

/** What the access guard needs per request, loaded at most once per minute per user (FR-AUTH-012). */
export interface AccessEntry {
  userId: string;
  name: string;
  email: string;
  status: 'ACTIVE' | 'NOTICE' | 'INACTIVE';
  tokenVersion: number;
  mustChangePassword: boolean;
  roles: { id: string; code: string; name: string }[];
  /** Effective permissions: union over the user's non-archived roles, widest scope per code (FR-AUTH-021). */
  permissions: ReadonlyMap<string, Scope>;
  loadedAt: number;
}

interface UserRow {
  id: string;
  name: string;
  email: string;
  status: AccessEntry['status'];
  token_version: number;
  must_change_password: boolean;
}

/**
 * 60 second cache of status, tokenVersion, mustChangePassword, roles and permissions per user.
 *
 * Call `invalidate(userId)` (or an array) AFTER the transaction that changed the user, their roles or a
 * role's permissions has committed, and `invalidate('all')` when a role's permissions change and you do not
 * know the holders. The rbac task calls it from the role and permission endpoints.
 *
 * It also keeps a short deny list of revoked session ids (refresh token families): an access token of a
 * signed-out session stops working at once instead of living on for its 15 minutes. Both structures live in
 * this process; a multi-instance deployment needs a shared store behind the same two methods.
 */
@Injectable()
export class PermissionCacheService {
  private readonly entries = new Map<string, AccessEntry>();
  private readonly loading = new Map<string, Promise<AccessEntry | null>>();
  private readonly revokedSessions = new Map<string, number>();
  private generation = 0;

  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: ClockService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /** Cached entry, or a fresh load when missing or older than 60 seconds. Null when the user does not exist. */
  async get(userId: string): Promise<AccessEntry | null> {
    const now = this.clock.now().getTime();
    // A transactional seed must see its own role inserts, without caching uncommitted grants.
    if (this.prisma.inTx) return this.load(userId, now);
    const hit = this.entries.get(userId);
    if (hit && now - hit.loadedAt < PERMISSION_CACHE_TTL_MS && now >= hit.loadedAt) return hit;
    const inflight = this.loading.get(userId);
    if (inflight) return inflight;
    const gen = this.generation;
    const p = this.load(userId, now)
      .then((e) => {
        // An invalidation that raced with the load wins: do not store a possibly stale row.
        if (e && gen === this.generation) this.entries.set(userId, e);
        else this.entries.delete(userId);
        return e;
      })
      .finally(() => this.loading.delete(userId));
    this.loading.set(userId, p);
    return p;
  }

  /** Drops the cached entry of one user, several users, or everyone. Call after commit. */
  invalidate(target: string | readonly string[] | 'all'): void {
    this.generation++;
    if (target === 'all') {
      this.entries.clear();
      this.loading.clear();
      return;
    }
    for (const id of typeof target === 'string' ? [target] : target) {
      this.entries.delete(id);
      this.loading.delete(id);
    }
  }

  /** Marks a session (refresh token family) as revoked so its access token is refused from now on. */
  markSessionRevoked(sessionId: string): void {
    const now = this.clock.now().getTime();
    this.revokedSessions.set(sessionId, now + this.config.jwt.accessTtlSeconds * 1000 + 60_000);
    if (this.revokedSessions.size > 5000) this.pruneRevoked(now);
  }

  isSessionRevoked(sessionId: string | null | undefined): boolean {
    if (!sessionId) return false;
    const until = this.revokedSessions.get(sessionId);
    if (until === undefined) return false;
    if (until < this.clock.now().getTime()) {
      this.revokedSessions.delete(sessionId);
      return false;
    }
    return true;
  }

  private pruneRevoked(now: number): void {
    for (const [k, until] of this.revokedSessions) if (until < now) this.revokedSessions.delete(k);
  }

  private async load(userId: string, now: number): Promise<AccessEntry | null> {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId)) return null;
    const db = this.prisma.inTx ? this.prisma.client : this.prisma;
    const users = await db.$queryRaw<UserRow[]>`
      SELECT id::text AS id, name, email::text AS email, status::text AS status, token_version, must_change_password
      FROM users WHERE id = ${userId}::uuid`;
    const u = users[0];
    if (!u) return null;
    const roles = await db.$queryRaw<{ id: string; code: string; name: string }[]>`
      SELECT r.id::text AS id, r.code, r.name
      FROM user_roles ur JOIN roles r ON r.id = ur.role_id
      WHERE ur.user_id = ${userId}::uuid AND r.archived_at IS NULL
      ORDER BY r.code`;
    const perms = await db.$queryRaw<{ code: string; scope: Scope }[]>`
      SELECT p.code, rp.scope::text AS scope
      FROM user_roles ur
      JOIN roles r ON r.id = ur.role_id AND r.archived_at IS NULL
      JOIN role_permissions rp ON rp.role_id = r.id
      JOIN permissions p ON p.id = rp.permission_id
      WHERE ur.user_id = ${userId}::uuid`;
    const byCode = new Map<string, Scope[]>();
    for (const p of perms) byCode.set(p.code, [...(byCode.get(p.code) ?? []), p.scope]);
    const permissions = new Map<string, Scope>();
    for (const [code, scopes] of byCode) permissions.set(code, widestScope(scopes) as Scope);
    return {
      userId: u.id,
      name: u.name,
      email: u.email,
      status: u.status,
      tokenVersion: u.token_version,
      mustChangePassword: u.must_change_password,
      roles,
      permissions,
      loadedAt: now,
    };
  }
}
