import { Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { AuditAction } from '../audit/audit-actions';
import { AuditService } from '../audit/audit.service';
import { ADMIN_ROLE_CODES, EMPLOYEE_ROLE_CODE } from '../auth/auth.constants';
import { AuthMailer } from '../auth/auth-mailer.service';
import { AuthNotifier } from '../auth/auth-notifier.service';
import { LoginThrottleService } from '../auth/login-throttle.service';
import { PasswordService } from '../auth/password.service';
import { PermissionCacheService } from '../auth/permission-cache.service';
import { requireScope, scopeWhere } from '../auth/scope';
import { SessionView, TokenService } from '../auth/token.service';
import { ApiError } from '../common/api-error';
import { ClockService } from '../common/clock.service';
import { Page, parsePagination, parseSort, toPage } from '../common/pagination';
import { Perm, Principal } from '../common/permissions';
import { RequestContext } from '../common/request-context.service';
import { APP_CONFIG, AppConfig } from '../config';
import { PrismaService } from '../prisma/prisma.service';
import { DepartureService } from '../employees/departure.service';
import { EmployeeEventsService } from '../employees/employee-events.service';
import { SettingsService } from '../settings/settings.service';
import { AdminGuardRails } from './admin-guard-rails.service';
import { PendingAdminChangeService } from './pending-admin-change.service';
import type { CreateUserBody, ListUsersQuery, UpdateUserBody, UserResponse } from './users.dto';

const USER_INCLUDE = { userRolesByUser: { include: { role: true } } } satisfies Prisma.UserInclude;
type UserWithRoles = Prisma.UserGetPayload<{ include: typeof USER_INCLUDE }>;

const dateOnly = (d: Date | null): string | null => (d ? d.toISOString().slice(0, 10) : null);
const toDate = (s: string | null | undefined): Date | null => (s ? new Date(`${s}T00:00:00.000Z`) : null);

/** Fields a user may change on their own profile without employees.manage. */
const SELF_FIELDS: readonly (keyof UpdateUserBody)[] = ['phone'];

export interface ResetPasswordResult {
  status: 'DONE' | 'PENDING_CONFIRMATION';
  temporaryPassword?: string;
  pendingChangeId?: string;
  expiresAt?: string;
}

/**
 * Users: create, edit, deactivate (never delete), unlock, reset password, sessions (SRS 3.1, FR-AUTH-014 to
 * 018, 024 to 031). Every write runs in one transaction with its audit row. Temporary passwords are never
 * written to an audit row, a log, or the database in clear.
 */
@Injectable()
export class UsersService {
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
    private readonly rails: AdminGuardRails,
    private readonly pending: PendingAdminChangeService,
    private readonly departure: DepartureService,
    private readonly events: EmployeeEventsService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  // ---- read ------------------------------------------------------------------------------------------------------

  async list(q: ListUsersQuery, principal: Principal): Promise<Page<UserResponse>> {
    const scope = requireScope(principal, Perm.EMPLOYEES_READ);
    const paging = parsePagination(q);
    const sort = parseSort(q.sort, ['name', 'employeeCode', 'email', 'joinedAt', 'createdAt'], [{ field: 'name', direction: 'asc' }]);
    const now = this.clock.now();
    const and: Prisma.UserWhereInput[] = [scopeWhere(scope, principal.userId, { ownerIdField: 'id' }) as Prisma.UserWhereInput];
    if (q.q) {
      and.push({ OR: [{ name: { contains: q.q, mode: 'insensitive' } }, { employeeCode: { contains: q.q, mode: 'insensitive' } }, { email: { contains: q.q, mode: 'insensitive' } }] });
    }
    if (q.departmentId) and.push({ departmentId: q.departmentId });
    if (q.floorLocationId) and.push({ floorLocationId: q.floorLocationId });
    if (q.status) and.push({ status: q.status });
    if (q.managerId) and.push({ managerId: q.managerId });
    if (q.employmentType) and.push({ employmentType: q.employmentType });
    if (q.role) and.push({ userRolesByUser: { some: { role: { code: q.role } } } });
    if (q.contractEndingBefore) and.push({ contractEndsAt: { lte: toDate(q.contractEndingBefore) as Date } });
    if (q.locked === 'true') and.push({ lockedUntil: { gt: now } });
    if (q.locked === 'false') and.push({ OR: [{ lockedUntil: null }, { lockedUntil: { lte: now } }] });
    const where: Prisma.UserWhereInput = { AND: and };
    const db = this.prisma.client;
    const [total, rows] = await Promise.all([
      db.user.count({ where }),
      db.user.findMany({ where, include: USER_INCLUDE, orderBy: sort.map((s) => ({ [s.field]: s.direction })) as Prisma.UserOrderByWithRelationInput[], skip: paging.skip, take: paging.take }),
    ]);
    return toPage(
      rows.map((r) => this.redact(this.view(r), principal)),
      total,
      paging,
    );
  }

  /** IT-09: a reader without employees.manage or users.manage gets a short record, without sign-in, lock and role details of others. */
  private redact(v: UserResponse, principal: Principal): UserResponse {
    if (v.id === principal.userId || principal.permissions.has(Perm.EMPLOYEES_MANAGE) || principal.permissions.has(Perm.USERS_MANAGE)) return v;
    return { ...v, lastLoginAt: null, mustChangePassword: false, locked: false, lockedUntil: null, roles: [] };
  }

  /** One user inside the caller's scope; outside it the answer is 404, never 403 (NFR-SEC-11). */
  async get(id: string, principal: Principal): Promise<UserResponse> {
    const scope = requireScope(principal, Perm.EMPLOYEES_READ);
    const row = await this.prisma.client.user.findFirst({
      where: { AND: [{ id }, scopeWhere(scope, principal.userId, { ownerIdField: 'id' }) as Prisma.UserWhereInput] },
      include: USER_INCLUDE,
    });
    if (!row) throw ApiError.notFound('User');
    return this.redact(this.view(row), principal);
  }

  /** One user without a scope check, for admin flows that already hold users.manage (role assignment). */
  async getForAdmin(id: string): Promise<UserResponse> {
    const row = await this.prisma.client.user.findUnique({ where: { id }, include: USER_INCLUDE });
    if (!row) throw ApiError.notFound('User');
    return this.view(row);
  }

  async listSessions(id: string): Promise<SessionView[]> {
    await this.mustExist(id);
    return this.tokens.listSessions(id);
  }

  // ---- create ----------------------------------------------------------------------------------------------------

  async create(dto: CreateUserBody, principal: Principal): Promise<{ user: UserResponse; temporaryPassword?: string }> {
    const input = { email: dto.email, employeeCode: dto.employeeCode, roleIds: dto.roleIds ?? [] };
    const denied = (message: string, extra: Record<string, unknown> = {}) => ApiError.businessRule('BR-188', message, extra).withDenied({ action: 'user.create', entityType: 'user', input });

    const roleIds = [...new Set(dto.roleIds ?? [])];
    let roleRows: { id: string; code: string }[];
    if (roleIds.length > 0) {
      if (!principal.permissions.has(Perm.USERS_MANAGE)) {
        throw denied('Only a holder of users.manage can assign roles; a new user receives the EMPLOYEE role only');
      }
      roleRows = await this.prisma.client.role.findMany({ where: { id: { in: roleIds } }, select: { id: true, code: true, archivedAt: true } });
      if (roleRows.length !== roleIds.length) throw ApiError.validation([{ field: 'roleIds', message: 'unknown role id' }]);
      this.assertGrantable(roleRows, denied);
    } else {
      const emp = await this.prisma.client.role.findFirst({ where: { code: EMPLOYEE_ROLE_CODE, archivedAt: null }, select: { id: true, code: true } });
      if (!emp) throw ApiError.internal('The EMPLOYEE role is not set up');
      roleRows = [emp];
    }

    const employmentType = dto.employmentType ?? 'EMPLOYEE';
    this.checkContract(employmentType, dto.contractEndsAt ?? null, dto.joinedAt);
    // FR-AUTH-014: without a manager given, the department head becomes the line manager (when the department has one).
    let managerId = dto.managerId ?? null;
    if (!managerId && dto.departmentId) {
      const dept = await this.prisma.client.department.findUnique({ where: { id: dto.departmentId }, select: { head: { select: { id: true, status: true } } } });
      if (dept?.head && dept.head.status === 'ACTIVE') managerId = dept.head.id;
    }
    if (managerId) await this.assertManager(managerId, null);

    const temporary = this.passwords.generateTemporary();
    const hash = await this.passwords.hash(temporary);
    const hours = await this.settings.get<number>('security.tempPasswordHours');
    const now = this.clock.now();

    const created = await this.prisma.runInTx(async () => {
      const db = this.prisma.client;
      const row = await db.user.create({
        data: {
          employeeCode: dto.employeeCode,
          name: dto.name.trim(),
          email: dto.email.trim().toLowerCase(),
          passwordHash: hash,
          departmentId: dto.departmentId ?? null,
          managerId,
          floorLocationId: dto.floorLocationId,
          deskLocationId: dto.deskLocationId ?? null,
          jobTitle: dto.jobTitle ?? null,
          phone: dto.phone ?? null,
          joinedAt: toDate(dto.joinedAt) as Date,
          employmentType,
          contractEndsAt: toDate(dto.contractEndsAt),
          mustChangePassword: true,
          tempPasswordIssuedAt: now,
          tempPasswordIssuedById: principal.userId,
          tempPasswordExpiresAt: new Date(now.getTime() + hours * 3_600_000),
          userRolesByUser: { create: roleRows.map((r) => ({ roleId: r.id, assignedById: principal.userId })) },
        },
        include: USER_INCLUDE,
      });
      await this.audit.record({
        action: AuditAction.USER_CREATE,
        entityType: 'user',
        entityId: row.id,
        after: { ...this.snapshot(row), initialAccess: 'GENERATED_ONE_TIME' },
      });
      return row;
    });
    return { user: this.view(created), ...(this.mailer.delivers ? {} : { temporaryPassword: temporary }) };
  }

  // ---- update ----------------------------------------------------------------------------------------------------

  async update(id: string, dto: UpdateUserBody, principal: Principal): Promise<UserResponse> {
    const isManager = principal.permissions.has(Perm.EMPLOYEES_MANAGE) || principal.permissions.has(Perm.USERS_MANAGE);
    const given = (Object.keys(dto) as (keyof UpdateUserBody)[]).filter((k) => dto[k] !== undefined);
    if (!isManager) {
      if (id !== principal.userId) throw ApiError.forbidden('Missing permission', { required: [Perm.EMPLOYEES_MANAGE] });
      const extra = given.filter((k) => !SELF_FIELDS.includes(k));
      if (extra.length) throw ApiError.forbidden('You may only change your own phone number', { fields: extra });
    }
    if (dto.status === 'INACTIVE') {
      // FR-ASG-047: an open departure checklist answers 409 DEPARTURE_OPEN before the hint to use the deactivate route.
      await this.departure.assertDeactivationAllowed(id);
      throw ApiError.businessRule('USE_DEACTIVATE', 'Deactivate a user with POST /users/{id}/deactivate (with a reason)');
    }
    const current = await this.prisma.client.user.findUnique({ where: { id }, include: USER_INCLUDE });
    if (!current) throw ApiError.notFound('User');
    if (id !== principal.userId) this.assertMayTouchPrivileged(current, principal);

    // Role set (FR-AUTH-026): same rules as create, plus a reason.
    let roleChange: { add: { id: string; code: string }[]; remove: { id: string; code: string }[] } | null = null;
    if (dto.roleIds !== undefined) {
      const deniedChange = (message: string) => ApiError.businessRule('BR-188', message).withDenied({ action: 'user.role.change', entityType: 'user', entityId: id, input: { roleIds: dto.roleIds } });
      if (!principal.permissions.has(Perm.USERS_MANAGE)) throw deniedChange('Only a holder of users.manage can change roles');
      const wanted = [...new Set(dto.roleIds)];
      const rows = await this.prisma.client.role.findMany({ where: { id: { in: wanted } }, select: { id: true, code: true, archivedAt: true } });
      if (rows.length !== wanted.length) throw ApiError.validation([{ field: 'roleIds', message: 'unknown role id' }]);
      const have = new Map(current.userRolesByUser.map((ur) => [ur.roleId, ur.role]));
      const add = rows.filter((r) => !have.has(r.id));
      const remove = [...have.values()].filter((r) => !wanted.includes(r.id));
      this.assertGrantable(add, deniedChange);
      if (remove.some((r) => (ADMIN_ROLE_CODES as readonly string[]).includes(r.code))) {
        throw deniedChange('SYSTEM_ADMIN and SUPER_ADMIN are removed through the two-person admin change');
      }
      if (wanted.length === 0) throw ApiError.validation([{ field: 'roleIds', message: 'a user needs at least one role' }]);
      roleChange = add.length || remove.length ? { add, remove } : null;
    }

    const data: Prisma.UserUncheckedUpdateInput = {};
    const touched = new Set<string>();
    const set = <K extends keyof Prisma.UserUncheckedUpdateInput>(k: K, v: Prisma.UserUncheckedUpdateInput[K], same: boolean) => {
      if (!same) {
        data[k] = v;
        touched.add(k as string);
      }
    };
    if (dto.name !== undefined) set('name', dto.name.trim(), dto.name.trim() === current.name);
    if (dto.email !== undefined) set('email', dto.email.trim().toLowerCase(), dto.email.trim().toLowerCase() === current.email.toLowerCase());
    if (dto.employeeCode !== undefined) set('employeeCode', dto.employeeCode, dto.employeeCode === current.employeeCode);
    if (dto.departmentId !== undefined) set('departmentId', dto.departmentId, dto.departmentId === current.departmentId);
    if (dto.floorLocationId !== undefined) set('floorLocationId', dto.floorLocationId, dto.floorLocationId === current.floorLocationId);
    if (dto.deskLocationId !== undefined) set('deskLocationId', dto.deskLocationId, dto.deskLocationId === current.deskLocationId);
    if (dto.jobTitle !== undefined) set('jobTitle', dto.jobTitle, dto.jobTitle === current.jobTitle);
    if (dto.phone !== undefined) set('phone', dto.phone, dto.phone === current.phone);
    if (dto.joinedAt !== undefined) set('joinedAt', toDate(dto.joinedAt) as Date, dto.joinedAt === dateOnly(current.joinedAt));
    if (dto.leftAt !== undefined) set('leftAt', toDate(dto.leftAt), dto.leftAt === dateOnly(current.leftAt));
    if (dto.status !== undefined) set('status', dto.status, dto.status === current.status);
    if (dto.managerId !== undefined && dto.managerId !== current.managerId) {
      if (dto.managerId) await this.assertManager(dto.managerId, id);
      set('managerId', dto.managerId, false);
    }
    const employmentFields = ['employmentType', 'contractEndsAt'] as const;
    const type = dto.employmentType ?? current.employmentType;
    const ends = dto.contractEndsAt !== undefined ? dto.contractEndsAt : dateOnly(current.contractEndsAt);
    if (dto.employmentType !== undefined || dto.contractEndsAt !== undefined) {
      this.checkContract(type, ends, dto.joinedAt ?? (dateOnly(current.joinedAt) as string));
      set('employmentType', type, type === current.employmentType);
      set('contractEndsAt', toDate(ends), ends === dateOnly(current.contractEndsAt));
      if (touched.has('contractEndsAt')) data.contractAlertSentAt = null; // FR-AUTH-034: a new date re-arms the alert
    }
    const employmentChanged = employmentFields.some((f) => touched.has(f));
    const needsReason = employmentChanged || roleChange !== null;
    if (needsReason && (!dto.reason || dto.reason.trim().length < 10)) {
      throw ApiError.validation([{ field: 'reason', message: 'A reason is required when roles or employment details change. Use 10 to 1,000 characters.' }]);
    }
    if (touched.size === 0 && !roleChange) return this.view(current);

    const updated = await this.prisma.runInTx(async () => {
      const db = this.prisma.client;
      if (touched.has('contractEndsAt')) {
        await db.$queryRaw`SELECT id FROM users WHERE id = ${id}::uuid FOR UPDATE`;
        if (ends) {
          const automatic = await db.employeeEvent.findFirst({
            where: { userId: id, type: 'LEAVER', status: 'PLANNED', createdById: null, effectiveDate: { lt: toDate(ends) as Date } },
            select: { id: true },
          });
          if (automatic) await this.events.cancel(automatic.id, dto.reason as string, principal);
        }
      }
      if (roleChange) {
        data.tokenVersion = { increment: 1 }; // role change forces a token refresh (data dictionary: tokenVersion)
        if (roleChange.remove.length) await db.userRole.deleteMany({ where: { userId: id, roleId: { in: roleChange.remove.map((r) => r.id) } } });
        if (roleChange.add.length) await db.userRole.createMany({ data: roleChange.add.map((r) => ({ userId: id, roleId: r.id, assignedById: principal.userId })) });
      }
      const row = await db.user.update({ where: { id }, data, include: USER_INCLUDE });
      const before = this.snapshot(current);
      const after = this.snapshot(row);
      const generalChanged = [...touched].some((f) => !(employmentFields as readonly string[]).includes(f));
      if (generalChanged) {
        await this.audit.record({ action: AuditAction.USER_UPDATE, entityType: 'user', entityId: id, before: pickKeys(before, touched), after: pickKeys(after, touched) });
      }
      if (employmentChanged) {
        await this.audit.record({
          action: AuditAction.USER_EMPLOYMENT_UPDATE,
          entityType: 'user',
          entityId: id,
          reason: dto.reason,
          before: pickKeys(before, new Set(employmentFields)),
          after: pickKeys(after, new Set(employmentFields)),
        });
      }
      if (roleChange) {
        await this.audit.record({
          action: AuditAction.USER_ROLE_CHANGE,
          entityType: 'user',
          entityId: id,
          reason: dto.reason,
          before: { roles: current.userRolesByUser.map((ur) => ur.role.code).sort() },
          after: { roles: row.userRolesByUser.map((ur) => ur.role.code).sort() },
        });
      }
      return row;
    });
    if (roleChange || touched.has('status')) this.cache.invalidate(id);
    return this.view(updated);
  }

  // ---- deactivate --------------------------------------------------------------------------------------------------

  /** Only a holder of users.manage may change or deactivate a SYSTEM_ADMIN or SUPER_ADMIN account (HR has only employees.manage). */
  private assertMayTouchPrivileged(target: UserWithRoles, principal: Principal): void {
    if (principal.permissions.has(Perm.USERS_MANAGE)) return;
    if (target.userRolesByUser.some((ur) => ur.role.code === 'SYSTEM_ADMIN' || ur.role.code === 'SUPER_ADMIN')) {
      throw ApiError.forbidden('Only a system administrator can change this account', { required: [Perm.USERS_MANAGE] });
    }
  }

  async deactivate(id: string, reason: string, principal: Principal): Promise<UserResponse> {
    const { row, revoked } = await this.prisma.runInTx(async () => {
      const db = this.prisma.client;
      const current = await db.user.findUnique({ where: { id }, include: USER_INCLUDE });
      if (!current) throw ApiError.notFound('User');
      if (current.status === 'INACTIVE') throw ApiError.conflict('User is already inactive');
      this.assertMayTouchPrivileged(current, principal);
      // FR-AUTH-018, 024: never leave the system without an active SYSTEM_ADMIN or SUPER_ADMIN.
      await this.rails.assertNotLastActiveHolder(id, 'deactivate');
      // FR-ASG-047: a manager, department head or owner of open work hands it over first (409 DEPARTURE_OPEN).
      await this.departure.assertDeactivationAllowed(id);
      const updated = await db.user.update({ where: { id }, data: { status: 'INACTIVE', tokenVersion: { increment: 1 } }, include: USER_INCLUDE });
      const sessions = await this.tokens.revokeUserSessionsInTx(id, 'DEACTIVATED', { byUserId: this.ctx.actor?.id ?? null });
      await this.audit.record({
        action: AuditAction.USER_DEACTIVATE,
        entityType: 'user',
        entityId: id,
        reason,
        before: { status: current.status },
        after: { status: 'INACTIVE', revokedSessions: sessions.length },
      });
      return { row: updated, revoked: sessions };
    });
    this.afterSessionsRevoked(id, revoked);
    return this.view(row);
  }

  // ---- unlock, reset, sessions -----------------------------------------------------------------------------------------

  async unlock(id: string, reason: string, principal: Principal): Promise<UserResponse> {
    const now = this.clock.now();
    const row = await this.prisma.runInTx(async () => {
      const db = this.prisma.client;
      const current = await db.user.findUnique({ where: { id }, include: USER_INCLUDE });
      if (!current) throw ApiError.notFound('User');
      // Idempotent: a user who is only throttled (not locked) is let through too, so the answer is 200 either way.
      if (!current.lockedUntil || current.lockedUntil <= now) return current;
      const updated = await db.user.update({
        where: { id },
        data: { failedLoginCount: 0, lockedUntil: null, lockedAt: null, unlockedAt: now, unlockedById: principal.userId },
        include: USER_INCLUDE,
      });
      await this.notifier.notify(id, 'ACCOUNT_UNLOCKED', 'Account unlocked', 'An administrator unlocked your account. You can sign in again.', now.toISOString());
      await this.audit.record({
        action: AuditAction.AUTH_ACCOUNT_UNLOCK,
        entityType: 'user',
        entityId: id,
        reason,
        before: { lockedUntil: current.lockedUntil.toISOString(), failedLoginCount: current.failedLoginCount },
        after: { lockedUntil: null, failedLoginCount: 0 },
      });
      return updated;
    });
    this.throttle.clearAccount(id);
    this.throttle.clearEmail(row.email.toLowerCase());
    return this.view(row);
  }

  async resetPassword(id: string, reason: string, principal: Principal): Promise<ResetPasswordResult> {
    const target = await this.prisma.client.user.findUnique({ where: { id }, select: { id: true, status: true } });
    if (!target) throw ApiError.notFound('User');

    // SYSTEM_ADMIN and SUPER_ADMIN: never a direct reset, never shown on screen (FR-AUTH-029).
    if (await this.rails.holdsAdminRole(id)) {
      const change = await this.pending.propose({ type: 'PASSWORD_RESET', targetUserId: id, reason, requestedById: principal.userId });
      // Rule skipped (fewer than two eligible people): applied at once, delivered by email only, never on screen.
      if (change.status === 'CONFIRMED') return { status: 'DONE', pendingChangeId: change.id };
      return { status: 'PENDING_CONFIRMATION', pendingChangeId: change.id, expiresAt: change.expiresAt };
    }

    const temporary = this.passwords.generateTemporary();
    const hash = await this.passwords.hash(temporary);
    const hours = await this.settings.get<number>('security.tempPasswordHours');
    const now = this.clock.now();
    const revoked = await this.prisma.runInTx(async () => {
      const db = this.prisma.client;
      await db.user.update({
        where: { id },
        data: {
          passwordHash: hash,
          mustChangePassword: true,
          tempPasswordIssuedAt: now,
          tempPasswordIssuedById: principal.userId,
          tempPasswordExpiresAt: new Date(now.getTime() + hours * 3_600_000),
          tokenVersion: { increment: 1 },
        },
      });
      const sessions = await this.tokens.revokeUserSessionsInTx(id, 'ADMIN_SIGNOUT', { byUserId: principal.userId });
      await this.notifier.notify(
        id,
        'PASSWORD_RESET_BY_ADMIN',
        'Your password was reset',
        'An administrator reset your password. Sign in with the temporary password you were given and choose a new one.',
        now.toISOString(),
      );
      // The audit row carries the reason and who acted, never the password.
      await this.audit.record({
        action: AuditAction.AUTH_PASSWORD_RESET_ADMIN,
        entityType: 'user',
        entityId: id,
        reason,
        after: { forcedChange: true, revokedSessions: sessions.length, expiresAt: new Date(now.getTime() + hours * 3_600_000).toISOString() },
      });
      return sessions;
    });
    this.afterSessionsRevoked(id, revoked);
    // A new password starts clean: the sign-in throttle of the email (every IP) and of the account is cleared.
    const email = await this.prisma.client.user.findUnique({ where: { id }, select: { email: true } });
    this.throttle.clearAccount(id);
    if (email) this.throttle.clearEmail(email.email.toLowerCase());
    return { status: 'DONE', ...(this.mailer.delivers ? {} : { temporaryPassword: temporary }) };
  }

  async revokeSessions(id: string, reason: string, principal: Principal): Promise<void> {
    const revoked = await this.prisma.runInTx(async () => {
      const db = this.prisma.client;
      const exists = await db.user.updateMany({ where: { id }, data: { tokenVersion: { increment: 1 } } });
      if (exists.count === 0) throw ApiError.notFound('User');
      const sessions = await this.tokens.revokeUserSessionsInTx(id, 'ADMIN_SIGNOUT', { byUserId: principal.userId });
      await this.audit.record({ action: AuditAction.AUTH_SESSION_REVOKE, entityType: 'user', entityId: id, reason, after: { scope: 'ALL', count: sessions.length, byAdmin: true } });
      return sessions;
    });
    this.afterSessionsRevoked(id, revoked);
  }

  // ---- helpers -----------------------------------------------------------------------------------------------------------

  /** After commit: the user's cached access entry and the revoked sessions' access tokens stop working now. */
  private afterSessionsRevoked(userId: string, sessionIds: string[]): void {
    this.cache.invalidate(userId);
    for (const sid of sessionIds) this.cache.markSessionRevoked(sid);
  }

  private async mustExist(id: string): Promise<void> {
    const n = await this.prisma.client.user.count({ where: { id } });
    if (n === 0) throw ApiError.notFound('User');
  }

  /** FR-AUTH-026: archived roles and SYSTEM_ADMIN / SUPER_ADMIN can never be granted through users calls. */
  private assertGrantable(roles: { code: string; archivedAt?: Date | null }[], refuse: (message: string, extra?: Record<string, unknown>) => ApiError): void {
    const admin = roles.find((r) => (ADMIN_ROLE_CODES as readonly string[]).includes(r.code));
    if (admin) throw refuse(`${admin.code} cannot be granted here; it needs the two-person admin change`, { role: admin.code });
    const archived = roles.find((r) => r.archivedAt);
    if (archived) throw refuse(`Role ${archived.code} is archived and cannot be granted`, { role: archived.code });
  }

  private checkContract(type: string, endsAt: string | null | undefined, joinedAt: string): void {
    if (type !== 'EMPLOYEE' && !endsAt) throw ApiError.validation([{ field: 'contractEndsAt', message: `contractEndsAt is required for ${type}` }]);
    if (endsAt && joinedAt && endsAt < joinedAt) throw ApiError.validation([{ field: 'contractEndsAt', message: 'contractEndsAt must be on or after the joined date' }]);
  }

  /** FR-AUTH-015 and the managerId rule: an ACTIVE user, not the user, and no cycle through the management chain. */
  private async assertManager(managerId: string, userId: string | null): Promise<void> {
    if (userId && managerId === userId) throw ApiError.businessRule('MANAGER_CYCLE', 'A user cannot be their own manager', { field: 'managerId' });
    const rows = await this.prisma.client.$queryRaw<{ status: string }[]>`SELECT status::text AS status FROM users WHERE id = ${managerId}::uuid`;
    if (rows.length === 0) throw ApiError.validation([{ field: 'managerId', message: 'manager does not exist' }]);
    if (rows[0].status !== 'ACTIVE' && rows[0].status !== 'NOTICE') throw ApiError.validation([{ field: 'managerId', message: 'manager must be an ACTIVE user' }]);
    if (userId) {
      const cycle = await this.prisma.client.$queryRaw<{ n: number }[]>`
        WITH RECURSIVE chain AS (
          SELECT id, manager_id FROM users WHERE id = ${managerId}::uuid
          UNION
          SELECT u.id, u.manager_id FROM users u JOIN chain c ON u.id = c.manager_id
        ) SELECT 1 AS n FROM chain WHERE id = ${userId}::uuid LIMIT 1`;
      if (cycle.length) throw ApiError.businessRule('MANAGER_CYCLE', 'This manager assignment would create a cycle in the reporting line', { field: 'managerId' });
    }
  }

  private view(u: UserWithRoles): UserResponse {
    const now = this.clock.now();
    const locked = !!u.lockedUntil && u.lockedUntil > now;
    return {
      id: u.id,
      employeeCode: u.employeeCode,
      name: u.name,
      email: u.email,
      status: u.status,
      departmentId: u.departmentId,
      managerId: u.managerId,
      floorLocationId: u.floorLocationId,
      deskLocationId: u.deskLocationId,
      jobTitle: u.jobTitle,
      phone: u.phone,
      joinedAt: dateOnly(u.joinedAt) as string,
      leftAt: dateOnly(u.leftAt),
      employmentType: u.employmentType,
      contractEndsAt: dateOnly(u.contractEndsAt),
      lastLoginAt: u.lastLoginAt?.toISOString() ?? null,
      mustChangePassword: u.mustChangePassword,
      locked,
      lockedUntil: locked ? (u.lockedUntil as Date).toISOString() : null,
      roles: u.userRolesByUser.map((ur) => ({ id: ur.role.id, code: ur.role.code, name: ur.role.name })).sort((a, b) => a.code.localeCompare(b.code)),
    };
  }

  /** Audit snapshot: profile fields only, no hashes, no tokens (the audit sanitiser masks email and phone). */
  private snapshot(u: UserWithRoles): Record<string, unknown> {
    return {
      employeeCode: u.employeeCode,
      name: u.name,
      email: u.email,
      status: u.status,
      departmentId: u.departmentId,
      managerId: u.managerId,
      floorLocationId: u.floorLocationId,
      deskLocationId: u.deskLocationId,
      jobTitle: u.jobTitle,
      phone: u.phone,
      joinedAt: dateOnly(u.joinedAt),
      leftAt: dateOnly(u.leftAt),
      employmentType: u.employmentType,
      contractEndsAt: dateOnly(u.contractEndsAt),
      roles: u.userRolesByUser.map((ur) => ur.role.code).sort(),
    };
  }
}

function pickKeys(o: Record<string, unknown>, keys: Set<string>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(o).filter(([k]) => keys.has(k)));
}
