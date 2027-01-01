import { Inject, Injectable } from '@nestjs/common';
import { AuditAction } from '../audit/audit-actions';
import { AuditService } from '../audit/audit.service';
import { ApiError } from '../common/api-error';
import { ClockService } from '../common/clock.service';
import type { Principal, Scope } from '../common/permissions';
import { RequestContext } from '../common/request-context.service';
import { APP_CONFIG, AppConfig } from '../config';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { ADMIN_ROLE_CODES } from './auth.constants';
import { AuthMailer } from './auth-mailer.service';
import { AuthNotifier } from './auth-notifier.service';
import { MIN, LoginThrottleService } from './login-throttle.service';
import { menuFor, withApprovalsEntry } from './menu';
import { AccessEntry, PermissionCacheService } from './permission-cache.service';
import { PasswordService } from './password.service';
import { SessionView, TokenPair, TokenService, sha256 } from './token.service';

interface LoginRow {
  id: string;
  name: string;
  email: string;
  employee_code: string;
  password_hash: string | null;
  status: 'ACTIVE' | 'NOTICE' | 'INACTIVE';
  left_at: Date | null;
  failed_login_count: number;
  locked_until: Date | null;
  must_change_password: boolean;
  temp_password_expires_at: Date | null;
  token_version: number;
  updated_at: Date;
}

export interface PermissionView {
  code: string;
  scope: Scope;
}

export interface AuthUserView {
  id: string;
  name: string;
  email: string;
  employeeCode?: string;
  departmentId?: string | null;
  managerId?: string | null;
  jobTitle?: string | null;
  departmentName?: string | null;
  floorName?: string | null;
  lastLoginAt?: string | null;
}

export interface LoginResult {
  pair: TokenPair;
  body: { user: AuthUserView; permissions: PermissionView[]; mustChangePassword: boolean; returnTo?: string };
}

const THIRTY_MIN = 30 * MIN;
const GENERIC_CREDENTIALS = 'Invalid email or password';

/** Login, refresh, logout, change and reset password, sessions, /auth/me (SRS 3.1, FR-AUTH-001 to 012, 022, 027 to 032). */
@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly ctx: RequestContext,
    private readonly clock: ClockService,
    private readonly settings: SettingsService,
    private readonly passwords: PasswordService,
    private readonly tokens: TokenService,
    private readonly cache: PermissionCacheService,
    private readonly throttle: LoginThrottleService,
    private readonly notifier: AuthNotifier,
    private readonly mailer: AuthMailer,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  private get ip(): string {
    return this.ctx.meta.ip ?? 'unknown';
  }

  private invalidCredentials(): ApiError {
    return new ApiError('INVALID_CREDENTIALS', GENERIC_CREDENTIALS);
  }

  // ---- login ----------------------------------------------------------------------------------------------

  async login(input: { email: string; password: string; returnTo?: string }): Promise<LoginResult> {
    const email = input.email.trim().toLowerCase();
    const ip = this.ip;
    const [maxPair, maxIp, lockFailures, lockMinutes] = await Promise.all([
      this.settings.get<number>('security.loginMaxPerEmail'),
      this.settings.get<number>('security.loginMaxPerIp'),
      this.settings.get<number>('security.lockoutFailures'),
      this.settings.get<number>('security.lockoutMinutes'),
    ]);

    const limited = this.throttle.checkLogin(email, ip, maxPair, maxIp);
    if (limited.limited) {
      await this.audit.recordFailedLogin({ email, ip, errorCode: 'RATE_LIMITED' });
      throw new ApiError('RATE_LIMITED', 'Too many sign-in attempts, try again later', { retryAfterSeconds: limited.retryAfterSeconds }, undefined, {
        'Retry-After': String(limited.retryAfterSeconds),
      });
    }

    const rows = await this.prisma.client.$queryRaw<LoginRow[]>`
      SELECT id::text AS id, name, email::text AS email, employee_code, password_hash, status::text AS status, left_at,
             failed_login_count, locked_until, must_change_password, temp_password_expires_at, token_version, updated_at
      FROM users WHERE email = ${email}::citext`;
    const user = rows[0];

    if (!user || !user.password_hash) {
      // Same work as a wrong password so the response time does not tell the two apart (FR-AUTH-003).
      await this.passwords.dummyVerify(input.password);
      this.throttle.recordLoginFailure(email, ip);
      await this.audit.recordFailedLogin({ email, ip, errorCode: 'INVALID_CREDENTIALS' });
      throw this.invalidCredentials();
    }

    const now = this.clock.now();
    if (user.locked_until && user.locked_until > now) {
      const retry = Math.max(1, Math.ceil((user.locked_until.getTime() - now.getTime()) / 1000));
      await this.audit.recordFailedLogin({ email, ip, errorCode: 'ACCOUNT_LOCKED' });
      throw new ApiError(
        'ACCOUNT_LOCKED',
        'Account is locked, try again later or ask an administrator to unlock it',
        { lockedUntil: user.locked_until.toISOString(), retryAfterSeconds: retry },
        undefined,
        {
          'Retry-After': String(retry),
        },
      );
    }

    const ok = await this.passwords.verify(user.password_hash, input.password);
    if (!ok) {
      await this.registerFailure(user, email, ip, lockFailures, lockMinutes);
      throw this.invalidCredentials();
    }

    // Correct password: only now say anything about the state of the account.
    if (user.status === 'INACTIVE' || this.hasLeft(user.left_at, await this.settings.get<string>('company.timeZone'))) {
      await this.audit.recordFailedLogin({ email, ip, errorCode: 'ACCOUNT_INACTIVE' });
      throw ApiError.forbidden('This account is not active', { reason: 'ACCOUNT_INACTIVE' });
    }
    if (user.must_change_password && user.temp_password_expires_at && user.temp_password_expires_at <= now) {
      await this.audit.recordFailedLogin({ email, ip, errorCode: 'TEMP_PASSWORD_EXPIRED' });
      throw new ApiError('UNAUTHENTICATED', 'The temporary password has expired, ask an administrator for a reset', { reason: 'TEMP_PASSWORD_EXPIRED' });
    }

    const pair = await this.prisma.runInTx(async () => {
      const db = this.prisma.client;
      await db.$executeRaw`
        UPDATE users SET failed_login_count = 0, locked_until = NULL, locked_at = NULL, last_login_at = ${now}::timestamptz, updated_at = ${now}::timestamptz
        WHERE id = ${user.id}::uuid`;
      const p = await this.tokens.startSession(user.id, user.token_version);
      this.ctx.setActor({ type: 'USER', id: user.id, name: user.name, sessionId: p.sessionId });
      await this.audit.record({ action: AuditAction.AUTH_LOGIN_SUCCESS, entityType: 'user', entityId: user.id, after: { sessionId: p.sessionId } });
      return p;
    });
    this.throttle.clearPair(email, ip);
    this.throttle.clearAccount(user.id);

    const entry = (await this.cache.get(user.id)) as AccessEntry;
    return {
      pair,
      body: {
        user: { id: user.id, name: user.name, email: user.email, employeeCode: user.employee_code },
        permissions: permissionList(entry),
        mustChangePassword: user.must_change_password,
        ...(safeReturnTo(input.returnTo) ? { returnTo: safeReturnTo(input.returnTo) } : {}),
      },
    };
  }

  private hasLeft(leftAt: Date | null, timeZone: string): boolean {
    if (!leftAt) return false;
    const today = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(this.clock.now());
    return leftAt.toISOString().slice(0, 10) < today;
  }

  /** Counts a wrong password and applies the lock or delay (FR-AUTH-004). Commits before the caller answers 401. */
  private async registerFailure(user: LoginRow, email: string, ip: string, lockFailures: number, lockMinutes: number): Promise<void> {
    this.throttle.recordLoginFailure(email, ip);
    this.throttle.accountFailures(user.id, THIRTY_MIN, { count: user.failed_login_count, at: user.updated_at });
    this.throttle.recordAccountFailure(user.id);
    const count = this.throttle.accountFailures(user.id, THIRTY_MIN);
    const isAdmin = await this.holdsAdminRole(user.id);
    const now = this.clock.now();

    await this.prisma.runInTx(async () => {
      const db = this.prisma.client;
      if (count < lockFailures) {
        await db.$executeRaw`UPDATE users SET failed_login_count = ${count}, updated_at = ${now}::timestamptz WHERE id = ${user.id}::uuid`;
        return;
      }
      // Admin accounts: 1, 2, 4, 8 minutes, then the cap (never a hard lock); others: the fixed lockout.
      const minutes = isAdmin ? Math.min(lockMinutes, 2 ** (count - lockFailures)) : lockMinutes;
      const lockedUntil = new Date(now.getTime() + minutes * MIN);
      await db.$executeRaw`
        UPDATE users SET failed_login_count = ${isAdmin ? count : 0}, locked_until = ${lockedUntil}::timestamptz, locked_at = ${now}::timestamptz, updated_at = ${now}::timestamptz
        WHERE id = ${user.id}::uuid`;
      await this.notifier.notify(
        user.id,
        'ACCOUNT_LOCKED',
        isAdmin ? 'Sign-in delayed after failed attempts' : 'Account locked after failed attempts',
        `Your account is locked until ${lockedUntil.toISOString()} after repeated failed sign-ins. An administrator can unlock it earlier.`,
        now.toISOString(),
      );
      await this.audit.record({
        action: AuditAction.AUTH_ACCOUNT_LOCK,
        entityType: 'user',
        entityId: user.id,
        after: { lockedUntil: lockedUntil.toISOString(), failedLogins: count, delayMinutes: minutes, kind: isAdmin ? 'DELAY' : 'LOCK' },
      });
    });
    if (count >= lockFailures && !isAdmin) this.throttle.clearAccount(user.id);
    await this.audit.recordFailedLogin({ email, ip, errorCode: 'INVALID_CREDENTIALS' });
  }

  private async holdsAdminRole(userId: string): Promise<boolean> {
    const rows = await this.prisma.client.$queryRaw<{ n: number }[]>`
      SELECT 1 AS n FROM user_roles ur JOIN roles r ON r.id = ur.role_id
      WHERE ur.user_id = ${userId}::uuid AND r.archived_at IS NULL AND r.code = ANY(${[...ADMIN_ROLE_CODES]}::text[]) LIMIT 1`;
    return rows.length > 0;
  }

  // ---- refresh and logout -------------------------------------------------------------------------------------

  refresh(rawToken: string | undefined): Promise<TokenPair> {
    if (!rawToken) throw new ApiError('UNAUTHENTICATED', 'Authentication required', { reason: 'INVALID' });
    return this.tokens.rotate(rawToken);
  }

  async logout(principal: Principal): Promise<void> {
    const sid = principal.sessionId;
    await this.prisma.runInTx(async () => {
      if (sid) await this.tokens.revokeFamilyInTx(sid, 'LOGOUT');
      await this.audit.record({ action: AuditAction.AUTH_LOGOUT, entityType: 'user', entityId: principal.userId, after: { sessionId: sid } });
    });
    if (sid) this.cache.markSessionRevoked(sid);
  }

  // ---- me -------------------------------------------------------------------------------------------------------

  async me(principal: Principal) {
    const entry = await this.cache.get(principal.userId);
    if (!entry) throw ApiError.unauthenticated();
    const rows = await this.prisma.client.$queryRaw<
      {
        employee_code: string;
        department_id: string | null;
        manager_id: string | null;
        job_title: string | null;
        department_name: string | null;
        floor_name: string | null;
        last_login_at: Date | null;
        password_changed_at: Date | null;
      }[]
    >`SELECT employee_code, u.department_id::text AS department_id, manager_id::text AS manager_id, job_title, d.name AS department_name, f.name AS floor_name, last_login_at, password_changed_at FROM users u LEFT JOIN departments d ON d.id = u.department_id LEFT JOIN locations f ON f.id = u.floor_location_id WHERE u.id = ${principal.userId}::uuid`;
    const u = rows[0];
    return {
      user: {
        id: entry.userId,
        name: entry.name,
        email: entry.email,
        employeeCode: u?.employee_code,
        departmentId: u?.department_id ?? null,
        managerId: u?.manager_id ?? null,
        jobTitle: u?.job_title ?? null,
        departmentName: u?.department_name ?? null,
        floorName: u?.floor_name ?? null,
        lastLoginAt: u?.last_login_at?.toISOString() ?? null,
      } satisfies AuthUserView,
      roles: entry.roles,
      permissions: permissionList(entry),
      menu: withApprovalsEntry(menuFor(new Set(entry.permissions.keys()), entry.permissions), await this.hasOpenApprovalWork(principal.userId)),
      mustChangePassword: entry.mustChangePassword,
    };
  }

  /** An open approval step or an active delegation (FR-REQ-047): lets the Approvals menu show without `requests.approve`. */
  private async hasOpenApprovalWork(userId: string): Promise<boolean> {
    const now = this.clock.now();
    const rows = await this.prisma.client.$queryRaw<{ n: number }[]>`
      SELECT 1 AS n WHERE EXISTS (SELECT 1 FROM approvals a WHERE a.approver_id = ${userId}::uuid AND a.status IN ('PENDING', 'ESCALATED'))
         OR EXISTS (SELECT 1 FROM delegations d WHERE d.delegate_id = ${userId}::uuid AND d.revoked_at IS NULL AND d.starts_at <= ${now} AND d.ends_at > ${now})`;
    return rows.length > 0;
  }

  // ---- change password --------------------------------------------------------------------------------------------

  /** Returns a new access token for the current session (its tokenVersion changed). */
  async changePassword(principal: Principal, input: { currentPassword: string; newPassword: string }): Promise<string> {
    const limited = this.throttle.checkChangeFailures(principal.userId);
    if (limited.limited) {
      throw new ApiError('RATE_LIMITED', 'Too many attempts, try again later', { retryAfterSeconds: limited.retryAfterSeconds }, undefined, { 'Retry-After': String(limited.retryAfterSeconds) });
    }
    const rows = await this.prisma.client.$queryRaw<{ email: string; name: string; password_hash: string | null; must_change_password: boolean }[]>`
      SELECT email::text AS email, name, password_hash, must_change_password FROM users WHERE id = ${principal.userId}::uuid`;
    const u = rows[0];
    if (!u) throw ApiError.unauthenticated();
    if (!(await this.passwords.verify(u.password_hash, input.currentPassword))) {
      this.throttle.recordChangeFailure(principal.userId);
      throw new ApiError('INVALID_CREDENTIALS', 'The current password is not correct');
    }
    this.passwords.assertPolicy(input.newPassword, { email: u.email, name: u.name });
    if (input.newPassword === input.currentPassword) {
      throw ApiError.validation([{ field: 'newPassword', message: 'The new password must be different from the current password' }]);
    }
    const hash = await this.passwords.hash(input.newPassword);
    const now = this.clock.now();

    const result = await this.prisma.runInTx(async () => {
      const db = this.prisma.client;
      const upd = await db.$queryRaw<{ token_version: number }[]>`
        UPDATE users SET password_hash = ${hash}, password_changed_at = ${now}::timestamptz, must_change_password = FALSE,
          temp_password_issued_at = NULL, temp_password_issued_by_id = NULL, temp_password_expires_at = NULL,
          token_version = token_version + 1, updated_at = ${now}::timestamptz
        WHERE id = ${principal.userId}::uuid
        RETURNING token_version`;
      const revoked = await this.tokens.revokeUserSessionsInTx(principal.userId, 'PASSWORD_CHANGE', { exceptSessionId: principal.sessionId });
      await this.notifier.notify(principal.userId, 'ACCOUNT_SECURITY', 'Password changed', 'Your password was changed and your other sessions were signed out.', now.toISOString());
      await this.audit.record({
        action: u.must_change_password ? AuditAction.AUTH_PASSWORD_FIRST_CHANGE : AuditAction.AUTH_PASSWORD_CHANGE,
        entityType: 'user',
        entityId: principal.userId,
        after: { revokedSessions: revoked.length },
      });
      return { tokenVersion: upd[0].token_version, revoked };
    });
    this.cache.invalidate(principal.userId);
    for (const sid of result.revoked) this.cache.markSessionRevoked(sid);
    return this.tokens.signAccess(principal.userId, principal.sessionId as string, result.tokenVersion);
  }

  // ---- password reset (self service) ---------------------------------------------------------------------------------

  /** Always resolves with nothing to tell the caller; rejects only with 429 (FR-AUTH-008, NFR-SEC-08). */
  async forgotPassword(rawEmail: string): Promise<void> {
    const email = rawEmail.trim().toLowerCase();
    const limited = this.throttle.resetRequest(email, this.ip);
    if (limited.limited) {
      throw new ApiError('RATE_LIMITED', 'Too many requests, try again later', { retryAfterSeconds: limited.retryAfterSeconds }, undefined, { 'Retry-After': String(limited.retryAfterSeconds) });
    }
    const rows = await this.prisma.client.$queryRaw<{ id: string; name: string; email: string; status: string }[]>`
      SELECT id::text AS id, name, email::text AS email, status::text AS status FROM users WHERE email = ${email}::citext`;
    const user = rows[0];
    if (!user || user.status === 'INACTIVE') return;
    // Admin accounts may use the emailed link only when mail is really delivered (FR-AUTH-008).
    if ((await this.holdsAdminRole(user.id)) && !this.mailer.delivers) return;

    const minutes = await this.settings.get<number>('security.resetTokenMinutes');
    const raw = PasswordService.randomToken();
    const now = this.clock.now();
    const expires = new Date(now.getTime() + minutes * MIN);
    await this.prisma.runInTx(async () => {
      const db = this.prisma.client;
      // One live link at a time: a new request retires the older ones.
      await db.$executeRaw`UPDATE password_reset_tokens SET used_at = ${now}::timestamptz, updated_at = ${now}::timestamptz WHERE user_id = ${user.id}::uuid AND used_at IS NULL`;
      await db.$executeRaw`
        INSERT INTO password_reset_tokens (user_id, token_hash, expires_at, requested_ip, purpose, delivered_via, created_at, updated_at)
        VALUES (${user.id}::uuid, ${sha256(raw)}, ${expires}::timestamptz, ${this.ctx.meta.ip}::inet, 'SELF_SERVICE'::reset_purpose, 'EMAIL'::delivery_channel, ${now}::timestamptz, ${now}::timestamptz)`;
      this.ctx.setActor({ type: 'USER', id: user.id, name: user.name });
      await this.audit.record({ action: AuditAction.AUTH_PASSWORD_RESET, entityType: 'user', entityId: user.id, after: { stage: 'REQUESTED', expiresAt: expires.toISOString() } });
    });
    await this.mailer.sendResetLink(user, `${this.config.allowedOrigins[0]}/reset-password?token=${raw}`);
  }

  async resetPassword(input: { token: string; newPassword: string }): Promise<void> {
    const hash = sha256(input.token);
    const rows = await this.prisma.client.$queryRaw<{ id: string; user_id: string; expires_at: Date; used_at: Date | null; email: string; name: string }[]>`
      SELECT t.id::text AS id, t.user_id::text AS user_id, t.expires_at, t.used_at, u.email::text AS email, u.name
      FROM password_reset_tokens t JOIN users u ON u.id = t.user_id WHERE t.token_hash = ${hash}`;
    const t = rows[0];
    const now = this.clock.now();
    if (!t || t.used_at || t.expires_at <= now) throw ApiError.businessRule('RESET_TOKEN_INVALID', 'This reset link is invalid, expired or already used');
    this.passwords.assertPolicy(input.newPassword, { email: t.email, name: t.name });
    const pw = await this.passwords.hash(input.newPassword);

    const revoked = await this.prisma.runInTx(async () => {
      const db = this.prisma.client;
      // Single use even under a race: only one caller gets the row back.
      const used = await db.$queryRaw<{ id: string }[]>`
        UPDATE password_reset_tokens SET used_at = ${now}::timestamptz, updated_at = ${now}::timestamptz
        WHERE id = ${t.id}::uuid AND used_at IS NULL AND expires_at > ${now}::timestamptz RETURNING id::text AS id`;
      if (used.length === 0) throw ApiError.businessRule('RESET_TOKEN_INVALID', 'This reset link is invalid, expired or already used');
      await db.$executeRaw`
        UPDATE users SET password_hash = ${pw}, password_changed_at = ${now}::timestamptz, must_change_password = FALSE,
          temp_password_issued_at = NULL, temp_password_issued_by_id = NULL, temp_password_expires_at = NULL,
          failed_login_count = 0, token_version = token_version + 1, updated_at = ${now}::timestamptz
        WHERE id = ${t.user_id}::uuid`;
      const sessions = await this.tokens.revokeUserSessionsInTx(t.user_id, 'PASSWORD_CHANGE');
      this.ctx.setActor({ type: 'USER', id: t.user_id, name: t.name });
      await this.notifier.notify(t.user_id, 'ACCOUNT_SECURITY', 'Password reset', 'Your password was reset with an emailed link and all sessions were signed out.', now.toISOString());
      await this.audit.record({ action: AuditAction.AUTH_PASSWORD_RESET, entityType: 'user', entityId: t.user_id, after: { stage: 'COMPLETED', revokedSessions: sessions.length } });
      return sessions;
    });
    this.cache.invalidate(t.user_id);
    for (const sid of revoked) this.cache.markSessionRevoked(sid);
    this.throttle.clearAccount(t.user_id);
  }

  // ---- sessions -----------------------------------------------------------------------------------------------------

  listSessions(principal: Principal): Promise<SessionView[]> {
    return this.tokens.listSessions(principal.userId, principal.sessionId);
  }

  async revokeSession(principal: Principal, sessionId: string): Promise<void> {
    if (sessionId === principal.sessionId) {
      throw ApiError.businessRule('SESSION_IS_CURRENT', 'This is your current session, use logout to end it');
    }
    const live = (await this.tokens.listSessions(principal.userId)).some((s) => s.id === sessionId);
    if (!live) throw ApiError.notFound('Session');
    await this.prisma.runInTx(async () => {
      await this.tokens.revokeFamilyInTx(sessionId, 'USER_SIGNOUT', principal.userId);
      await this.audit.record({ action: AuditAction.AUTH_SESSION_REVOKE, entityType: 'session', entityId: sessionId, after: { sessionId, scope: 'ONE', userId: principal.userId } });
    });
    this.cache.markSessionRevoked(sessionId);
  }

  async revokeOtherSessions(principal: Principal): Promise<void> {
    const revoked = await this.prisma.runInTx(async () => {
      const ids = await this.tokens.revokeUserSessionsInTx(principal.userId, 'USER_SIGNOUT', { exceptSessionId: principal.sessionId, byUserId: principal.userId });
      await this.audit.record({ action: AuditAction.AUTH_SESSION_REVOKE, entityType: 'user', entityId: principal.userId, after: { scope: 'OTHERS', count: ids.length } });
      return ids;
    });
    for (const sid of revoked) this.cache.markSessionRevoked(sid);
  }
}

export function permissionList(entry: Pick<AccessEntry, 'permissions'>): PermissionView[] {
  return [...entry.permissions].map(([code, scope]) => ({ code, scope })).sort((a, b) => a.code.localeCompare(b.code));
}

/** `returnTo` may only be a local path (UI-024): starts with one slash, no scheme, no `//`. */
function safeReturnTo(v: string | undefined): string | undefined {
  if (!v || v.length > 500) return undefined;
  return /^\/(?![/\\])[^\s\u0000-\u001f]*$/.test(v) ? v : undefined;
}
