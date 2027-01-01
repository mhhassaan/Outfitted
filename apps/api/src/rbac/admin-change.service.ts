import { Injectable, Logger } from '@nestjs/common';
import type { PendingAdminChange, Prisma } from '@prisma/client';
import { AuditAction } from '../audit/audit-actions';
import { AuditService } from '../audit/audit.service';
import { ADMIN_ROLE_CODES } from '../auth/auth.constants';
import { AuthMailer } from '../auth/auth-mailer.service';
import { AuthNotifier } from '../auth/auth-notifier.service';
import { PasswordService } from '../auth/password.service';
import { PermissionCacheService } from '../auth/permission-cache.service';
import { TokenService } from '../auth/token.service';
import { ApiError } from '../common/api-error';
import { ClockService } from '../common/clock.service';
import { Page, parsePagination, toPage } from '../common/pagination';
import { Perm } from '../common/permissions';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { AdminGuardRails } from '../users/admin-guard-rails.service';
import { PendingAdminChangeService, ProposeAdminChangeInput, ProposedAdminChange } from '../users/pending-admin-change.service';
import { AdminChangeApplierRegistry } from './admin-change-appliers';
import type { AdminChangeResponse, ListAdminChangesQuery } from './rbac.dto';

export const ADMIN_CHANGE_HOURS = 48;
const ADMIN_CHANGE_LOCK = 'admin-change';
const EXPIRY_ACTOR = { type: 'SYSTEM_JOB', id: null, name: 'system', jobName: 'admin-change-expiry' } as const;

type SkipReason = 'FEWER_THAN_TWO_ELIGIBLE' | 'DISABLED_BY_SETTING';
interface TwoPersonMeta {
  skipped: boolean;
  skipReason?: SkipReason;
  eligibleCount?: number;
}

/** What applying a change touched, so the caller can refresh caches AFTER commit. */
interface Applied {
  invalidate: string[];
  revokedSessions: string[];
}

const NOTHING: Applied = { invalidate: [], revokedSessions: [] };

type Row = PendingAdminChange & { targetUser: { name: string } | null; requestedBy: { name: string } | null };

/**
 * Two-person admin changes (SRS FR-AUD-026, FR-AUTH-023 to 025, 029, FR-CFG-032, BR-165, BR-186 to BR-188).
 *
 * propose  : validates, stores a PENDING row (48 hours) and writes `admin.change.request`. When fewer than two
 *            eligible people exist, or Setting `security.twoPersonAdminChange` is off, the rule is skipped:
 *            the row is stored CONFIRMED with `payload.twoPerson.skipped` and applied in the same transaction.
 * confirm  : a different active SYSTEM_ADMIN or SUPER_ADMIN holder; applies the change in the same transaction
 *            with its own audit row, then writes `admin.change.confirm`.
 * reject / cancel / expire: `admin.change.reject` rows (cancel and expiry are flagged in `after`).
 * Refused attempts leave `admin.change.confirm.denied` / `user.role.change.denied` rows (ApiError.withDenied).
 * Caches are refreshed after commit, never inside.
 */
@Injectable()
export class TwoPersonAdminChangeService extends PendingAdminChangeService {
  private readonly logger = new Logger(TwoPersonAdminChangeService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly clock: ClockService,
    private readonly settings: SettingsService,
    private readonly rails: AdminGuardRails,
    private readonly cache: PermissionCacheService,
    private readonly passwords: PasswordService,
    private readonly tokens: TokenService,
    private readonly notifier: AuthNotifier,
    private readonly mailer: AuthMailer,
    private readonly appliers: AdminChangeApplierRegistry,
  ) {
    super();
  }

  // ---- propose -----------------------------------------------------------------------------------------------------

  async propose(input: ProposeAdminChangeInput): Promise<ProposedAdminChange> {
    this.checkShape(input);
    // Inside the caller's transaction the caller refreshes the caches after ITS commit.
    const owns = !this.prisma.inTx;
    let applied: Applied = NOTHING;
    const result = await this.prisma.runInTx(async () => {
      const db = this.prisma.client;
      await this.lock();
      const now = this.clock.now();
      await this.checkProposal(input);

      const eligible = await this.eligibleIds();
      const twoPerson = await this.twoPersonMeta(eligible);
      if (!twoPerson.skipped && (input.type === 'ROLE' || input.type === 'PASSWORD_RESET') && !eligible.includes(input.requestedById)) {
        throw ApiError.forbidden('Only an active SYSTEM_ADMIN or SUPER_ADMIN can propose this change', { reason: 'PROPOSER_NOT_ELIGIBLE' });
      }
      await this.assertNoDuplicate(input, now);

      const expiresAt = new Date(now.getTime() + ADMIN_CHANGE_HOURS * 3_600_000);
      const row = await db.pendingAdminChange.create({
        data: {
          targetUserId: input.targetUserId,
          changeType: input.type,
          roleCode: input.roleCode ?? null,
          change: input.change ?? null,
          payload: { ...(input.payload ?? {}), twoPerson } as unknown as Prisma.InputJsonValue,
          reason: input.reason,
          requestedById: input.requestedById,
          status: 'PENDING',
          expiresAt,
          createdAt: now,
          updatedAt: now,
        },
      });
      await this.audit.record({
        action: AuditAction.ADMIN_CHANGE_REQUEST,
        entityType: 'pending_admin_change',
        entityId: row.id,
        reason: input.reason,
        after: {
          type: input.type,
          targetUserId: input.targetUserId,
          proposerId: input.requestedById,
          roleCode: input.roleCode ?? null,
          change: input.change ?? null,
          ...(input.type === 'SETTING' ? { key: input.payload?.key } : {}),
          expiresAt: expiresAt.toISOString(),
          twoPersonSkipped: twoPerson.skipped,
        },
      });

      if (!twoPerson.skipped) {
        for (const id of eligible.filter((e) => e !== input.requestedById)) {
          await this.notifier.notify(
            id,
            'ADMIN_CHANGE_PENDING',
            'Admin change waiting for confirmation',
            'An admin change needs a second person to confirm it within 48 hours.',
            row.id,
            '/settings/admin-changes',
          );
        }
        return this.proposed(row, 'PENDING', false);
      }

      // The rule is skipped and the row says so (FR-AUD-026): apply now, in this transaction.
      applied = await this.apply(row, null);
      await db.pendingAdminChange.update({ where: { id: row.id }, data: { status: 'CONFIRMED', decidedAt: now, updatedAt: now } });
      await this.audit.record({
        action: AuditAction.ADMIN_CHANGE_CONFIRM,
        entityType: 'pending_admin_change',
        entityId: row.id,
        after: {
          status: 'CONFIRMED',
          type: input.type,
          targetUserId: input.targetUserId,
          proposerId: input.requestedById,
          confirmerId: null,
          twoPersonSkipped: true,
          skipReason: twoPerson.skipReason,
        },
      });
      return this.proposed(row, 'CONFIRMED', true);
    });
    if (owns) this.afterCommit(applied);
    return result;
  }

  // ---- confirm, reject, cancel, expire ------------------------------------------------------------------------------

  async confirm(id: string, confirmerId: string): Promise<AdminChangeResponse> {
    await this.expireDue();
    let applied: Applied = NOTHING;
    const row = await this.prisma.runInTx(async () => {
      const db = this.prisma.client;
      await this.lock();
      const row = await this.loadPending(id);
      const denied = (extra: Record<string, unknown> = {}) => ({
        action: AuditAction.ADMIN_CHANGE_CONFIRM,
        entityType: 'pending_admin_change',
        entityId: id,
        input: { type: row.changeType, roleCode: row.roleCode, change: row.change, ...extra },
      });
      if (confirmerId === row.requestedById) {
        throw new ApiError('SELF_APPROVAL', 'The person who proposed a change cannot confirm it', { rule: 'BR-188' }, denied({ attempt: 'self-confirm' }));
      }
      const ceoId = await this.ceoId();
      if (ceoId && ceoId === row.requestedById && ceoId === confirmerId) {
        throw ApiError.businessRule('BR-186', 'The CEO can propose or confirm a change, never both').withDenied(denied({ attempt: 'ceo-both' }));
      }
      const eligible = await this.eligibleIds();
      if (!eligible.includes(confirmerId)) {
        throw ApiError.forbidden('Only an active SYSTEM_ADMIN or SUPER_ADMIN can confirm this change', { reason: 'CONFIRMER_NOT_ELIGIBLE' }).withDenied(denied({ attempt: 'not-eligible' }));
      }
      if (row.changeType === 'ROLE' && row.change === 'GRANT' && row.targetUserId === confirmerId) {
        throw ApiError.businessRule('BR-188', 'Nobody can confirm a grant of an admin role to themselves').withDenied(denied({ attempt: 'confirm-own-grant' }));
      }
      if (row.changeType === 'PASSWORD_RESET' && !this.mailer.delivers) {
        throw ApiError.businessRule('BR-199', 'The reset of an admin account is delivered by email only and mail is not configured; the temporary password is never shown on screen', {
          changeType: 'PASSWORD_RESET',
        });
      }

      const now = this.clock.now();
      applied = await this.apply(row, confirmerId);
      await db.pendingAdminChange.update({ where: { id }, data: { status: 'CONFIRMED', decidedById: confirmerId, decidedAt: now, updatedAt: now } });
      await this.audit.record({
        action: AuditAction.ADMIN_CHANGE_CONFIRM,
        entityType: 'pending_admin_change',
        entityId: id,
        after: {
          status: 'CONFIRMED',
          type: row.changeType,
          targetUserId: row.targetUserId,
          roleCode: row.roleCode,
          change: row.change,
          proposerId: row.requestedById,
          confirmerId,
          twoPersonSkipped: false,
        },
      });
      return this.load(id);
    });
    this.afterCommit(applied);
    return this.view(row);
  }

  async reject(id: string, rejecterId: string, reason: string): Promise<AdminChangeResponse> {
    await this.expireDue();
    const row = await this.prisma.runInTx(async () => {
      const db = this.prisma.client;
      await this.lock();
      const row = await this.loadPending(id);
      if (rejecterId === row.requestedById) {
        throw ApiError.businessRule('USE_CANCEL', 'Withdraw your own proposal with POST /admin-changes/{id}/cancel');
      }
      if (!(await this.eligibleIds()).includes(rejecterId)) {
        throw ApiError.forbidden('Only an active SYSTEM_ADMIN or SUPER_ADMIN can reject this change', { reason: 'CONFIRMER_NOT_ELIGIBLE' });
      }
      const now = this.clock.now();
      await db.pendingAdminChange.update({
        where: { id },
        data: { status: 'REJECTED', decidedById: rejecterId, decidedAt: now, updatedAt: now, payload: this.withPayload(row, { decisionReason: reason }) },
      });
      await this.audit.record({
        action: AuditAction.ADMIN_CHANGE_REJECT,
        entityType: 'pending_admin_change',
        entityId: id,
        reason,
        after: { status: 'REJECTED', type: row.changeType, targetUserId: row.targetUserId, roleCode: row.roleCode, change: row.change, proposerId: row.requestedById, rejecterId },
      });
      return this.load(id);
    });
    return this.view(row);
  }

  /** The proposer withdraws a pending change. Stored as REJECTED with no decider (the CHECK forbids decider = proposer). */
  async cancel(id: string, userId: string, reason: string): Promise<AdminChangeResponse> {
    await this.expireDue();
    const row = await this.prisma.runInTx(async () => {
      const db = this.prisma.client;
      await this.lock();
      const row = await this.loadPending(id);
      if (userId !== row.requestedById) throw ApiError.forbidden('Only the proposer can cancel a pending change');
      const now = this.clock.now();
      await db.pendingAdminChange.update({
        where: { id },
        data: { status: 'REJECTED', decidedAt: now, updatedAt: now, payload: this.withPayload(row, { decisionReason: reason, cancelledBy: userId }) },
      });
      await this.audit.record({
        action: AuditAction.ADMIN_CHANGE_REJECT,
        entityType: 'pending_admin_change',
        entityId: id,
        reason,
        after: { status: 'REJECTED', cancelled: true, type: row.changeType, targetUserId: row.targetUserId, roleCode: row.roleCode, change: row.change, proposerId: row.requestedById },
      });
      return this.load(id);
    });
    return this.view(row);
  }

  /**
   * Marks every PENDING change past its 48 hours EXPIRED (FR-AUD-026). Decisions and the scheduled job share this
   * path, including the system audit entry and proposer notification.
   */
  async expireDue(): Promise<number> {
    const now = this.clock.now();
    const due = await this.prisma.client.pendingAdminChange.count({ where: { status: 'PENDING', expiresAt: { lte: now } } });
    if (due === 0) return 0;
    return this.prisma.runInTx(async () => {
      const db = this.prisma.client;
      await this.lock();
      const rows = await db.pendingAdminChange.findMany({ where: { status: 'PENDING', expiresAt: { lte: now } }, orderBy: { createdAt: 'asc' } });
      for (const row of rows) {
        await db.pendingAdminChange.update({ where: { id: row.id }, data: { status: 'EXPIRED', decidedAt: now, updatedAt: now } });
        await this.audit.record({
          action: AuditAction.ADMIN_CHANGE_REJECT,
          entityType: 'pending_admin_change',
          entityId: row.id,
          reason: 'Not confirmed within 48 hours; the change expired and was not applied',
          actor: EXPIRY_ACTOR,
          after: { status: 'EXPIRED', expired: true, type: row.changeType, targetUserId: row.targetUserId, roleCode: row.roleCode, change: row.change, proposerId: row.requestedById },
        });
        await this.notifier.notify(
          row.requestedById,
          'ACCOUNT_SECURITY',
          'Admin change expired',
          'Your proposed admin change expired after 48 hours without confirmation.',
          `admin-change-expired:${row.id}`,
          '/settings/admin-changes',
        );
      }
      return rows.length;
    });
  }

  // ---- read --------------------------------------------------------------------------------------------------------

  async list(q: ListAdminChangesQuery): Promise<Page<AdminChangeResponse>> {
    const paging = parsePagination(q);
    const now = this.clock.now();
    const and: Prisma.PendingAdminChangeWhereInput[] = [];
    if (q.roleCode) and.push({ roleCode: q.roleCode });
    if (q.changeType) and.push({ changeType: q.changeType });
    // A PENDING row past its time counts as EXPIRED even before the next decision writes it.
    if (q.status === 'PENDING') and.push({ status: 'PENDING', expiresAt: { gt: now } });
    else if (q.status === 'EXPIRED') and.push({ OR: [{ status: 'EXPIRED' }, { status: 'PENDING', expiresAt: { lte: now } }] });
    else if (q.status) and.push({ status: q.status });
    const where: Prisma.PendingAdminChangeWhereInput = { AND: and };
    const db = this.prisma.client;
    const [total, rows] = await Promise.all([
      db.pendingAdminChange.count({ where }),
      db.pendingAdminChange.findMany({
        where,
        include: { targetUser: { select: { name: true } }, requestedBy: { select: { name: true } } },
        orderBy: { createdAt: 'desc' },
        skip: paging.skip,
        take: paging.take,
      }),
    ]);
    return toPage(
      rows.map((r) => this.view(r)),
      total,
      paging,
    );
  }

  async get(id: string): Promise<AdminChangeResponse> {
    return this.view(await this.load(id));
  }

  // ---- apply -------------------------------------------------------------------------------------------------------

  /** Applies a change inside the open transaction, with its own audit row. `confirmerId` null = rule skipped. */
  private async apply(row: PendingAdminChange, confirmerId: string | null): Promise<Applied> {
    switch (row.changeType) {
      case 'ROLE':
        return this.applyRole(row, confirmerId);
      case 'PASSWORD_RESET':
        return this.applyPasswordReset(row, confirmerId);
      case 'SETTING':
        return this.applySetting(row, confirmerId);
      case 'APPROVAL_RULE': {
        const applier = this.appliers.get('APPROVAL_RULE');
        if (!applier) throw ApiError.businessRule('NO_APPLIER', 'Approval rule changes cannot be applied yet: the approval rules module is not installed');
        await applier.apply({
          id: row.id,
          type: 'APPROVAL_RULE',
          requestedById: row.requestedById,
          confirmedById: confirmerId,
          reason: row.reason,
          payload: (row.payload ?? {}) as Record<string, unknown>,
        });
        return NOTHING;
      }
    }
  }

  private async applyRole(row: PendingAdminChange, confirmerId: string | null): Promise<Applied> {
    const db = this.prisma.client;
    const roleCode = row.roleCode as string;
    const target = await db.user.findUnique({ where: { id: row.targetUserId }, select: { id: true, status: true } });
    if (!target) throw ApiError.notFound('User');
    const role = await db.role.findFirst({ where: { code: roleCode, archivedAt: null }, select: { id: true } });
    if (!role) throw ApiError.internal(`The ${roleCode} role is not set up`);
    const before = await this.roleCodesOf(target.id);

    if (row.change === 'GRANT') {
      if (target.status === 'INACTIVE') throw ApiError.conflict('The user is inactive; an admin role cannot be granted');
      if (target.id === row.requestedById) throw this.selfGrant(target.id, roleCode);
      await db.userRole.upsert({
        where: { userId_roleId: { userId: target.id, roleId: role.id } },
        create: { userId: target.id, roleId: role.id, assignedById: confirmerId ?? row.requestedById },
        update: {},
      });
    } else {
      await this.rails.assertNotLastActiveHolder(target.id, 'confirm', [roleCode]);
      await db.userRole.deleteMany({ where: { userId: target.id, roleId: role.id } });
    }
    await db.user.update({ where: { id: target.id }, data: { tokenVersion: { increment: 1 } } });
    const after = await this.roleCodesOf(target.id);
    await this.audit.record({
      action: AuditAction.USER_ROLE_CHANGE,
      entityType: 'user',
      entityId: target.id,
      reason: row.reason,
      before: { roles: before },
      after: { roles: after, pendingChangeId: row.id, proposerId: row.requestedById, confirmerId },
    });
    if (roleCode === 'SUPER_ADMIN') {
      await this.audit.record({
        action: row.change === 'GRANT' ? AuditAction.SUPERADMIN_ROLE_GRANT : AuditAction.SUPERADMIN_ROLE_REVOKE,
        entityType: 'user',
        entityId: target.id,
        reason: row.reason,
        after: { roleCode, targetUserId: target.id, proposerId: row.requestedById, confirmerId, pendingChangeId: row.id, twoPersonSkipped: confirmerId === null },
      });
    }
    return { invalidate: [target.id], revokedSessions: [] };
  }

  private async applyPasswordReset(row: PendingAdminChange, confirmerId: string | null): Promise<Applied> {
    const db = this.prisma.client;
    // The password is delivered by email only, never on screen (FR-AUTH-029, BR-199). Refuse before touching anything.
    if (!this.mailer.delivers) {
      throw ApiError.businessRule('BR-199', 'The reset of an admin account is delivered by email only and mail is not configured; the temporary password is never shown on screen', {
        changeType: 'PASSWORD_RESET',
      });
    }
    const target = await db.user.findUnique({ where: { id: row.targetUserId }, select: { id: true, status: true, email: true, name: true } });
    if (!target) throw ApiError.notFound('User');
    if (target.status === 'INACTIVE') throw ApiError.conflict('The user is inactive');
    const now = this.clock.now();
    const hours = await this.settings.get<number>('security.tempPasswordHours');
    const expiresAt = new Date(now.getTime() + hours * 3_600_000);
    const temporary = this.passwords.generateTemporary();
    const hash = await this.passwords.hash(temporary);
    await db.user.update({
      where: { id: target.id },
      data: {
        passwordHash: hash,
        mustChangePassword: true,
        tempPasswordIssuedAt: now,
        tempPasswordIssuedById: confirmerId ?? row.requestedById,
        tempPasswordExpiresAt: expiresAt,
        tokenVersion: { increment: 1 },
      },
    });
    const sessions = await this.tokens.revokeUserSessionsInTx(target.id, 'ADMIN_SIGNOUT', { byUserId: confirmerId ?? row.requestedById });
    await this.notifier.notify(
      target.id,
      'PASSWORD_RESET_BY_ADMIN',
      'Your password was reset',
      'An administrator reset your password. A temporary password was emailed to you; sign in with it and choose a new one.',
      row.id,
    );
    // Delivered before the audit row so a mail failure rolls the whole change back and it stays PENDING.
    await this.mailer.sendTemporaryPassword({ email: target.email, name: target.name }, temporary);
    await this.audit.record({
      action: AuditAction.AUTH_PASSWORD_RESET_ADMIN,
      entityType: 'user',
      entityId: target.id,
      reason: row.reason,
      after: { forcedChange: true, deliveredBy: 'EMAIL', revokedSessions: sessions.length, expiresAt: expiresAt.toISOString(), pendingChangeId: row.id, proposerId: row.requestedById, confirmerId },
    });
    return { invalidate: [target.id], revokedSessions: sessions };
  }

  private async applySetting(row: PendingAdminChange, confirmerId: string | null): Promise<Applied> {
    const p = (row.payload ?? {}) as { key?: string; value?: unknown; categoryId?: string | null };
    if (!p.key) throw ApiError.internal('The pending setting change has no key');
    await this.settings.set({ key: p.key, value: p.value, categoryId: p.categoryId ?? null, reason: row.reason, actorId: confirmerId ?? row.requestedById });
    return NOTHING;
  }

  // ---- checks ------------------------------------------------------------------------------------------------------

  private checkShape(input: ProposeAdminChangeInput): void {
    const fields: { field: string; message: string }[] = [];
    if (!input.reason || input.reason.trim().length < 10 || input.reason.length > 1000) fields.push({ field: 'reason', message: 'A reason is required. Use 10 to 1,000 characters.' });
    if (input.type === 'ROLE') {
      if (!input.roleCode || !(ADMIN_ROLE_CODES as readonly string[]).includes(input.roleCode)) fields.push({ field: 'roleCode', message: 'roleCode must be SYSTEM_ADMIN or SUPER_ADMIN' });
      if (input.change !== 'GRANT' && input.change !== 'REVOKE') fields.push({ field: 'change', message: 'change must be GRANT or REVOKE' });
    } else {
      if (input.roleCode) fields.push({ field: 'roleCode', message: `roleCode applies to ROLE changes only` });
      if (input.change) fields.push({ field: 'change', message: `change applies to ROLE changes only` });
    }
    if (input.type === 'SETTING' && typeof input.payload?.key !== 'string') fields.push({ field: 'payload.key', message: 'a SETTING change needs the setting key' });
    if (fields.length) throw ApiError.validation(fields);
  }

  private async checkProposal(input: ProposeAdminChangeInput): Promise<void> {
    const db = this.prisma.client;
    const target = await db.user.findUnique({ where: { id: input.targetUserId }, select: { id: true, status: true } });
    if (!target) throw ApiError.notFound('User');
    if (input.type === 'ROLE') {
      const roleCode = input.roleCode as string;
      if (input.change === 'GRANT' && input.targetUserId === input.requestedById) throw this.selfGrant(input.targetUserId, roleCode);
      if (roleCode === 'SUPER_ADMIN') {
        const entry = await this.cache.get(input.requestedById);
        if (!entry || !entry.permissions.has(Perm.SUPERADMIN_MANAGE)) {
          throw ApiError.forbidden('Only a holder of superadmin.manage can propose a change to SUPER_ADMIN', { required: [Perm.SUPERADMIN_MANAGE] });
        }
      }
      const held = (await this.roleCodesOf(target.id)).includes(roleCode);
      if (input.change === 'GRANT') {
        if (target.status === 'INACTIVE') throw ApiError.conflict('The user is inactive; an admin role cannot be granted');
        if (held) throw ApiError.conflict(`The user already holds ${roleCode}`);
      } else {
        if (!held) throw ApiError.conflict(`The user does not hold ${roleCode}`);
        await this.rails.assertNotLastActiveHolder(target.id, 'revoke', [roleCode]);
      }
    } else if (input.type === 'PASSWORD_RESET') {
      if (target.status === 'INACTIVE') throw ApiError.conflict('The user is inactive');
      if (!(await this.rails.holdsAdminRole(target.id))) {
        throw ApiError.businessRule('BR-188', 'Only the password of a SYSTEM_ADMIN or SUPER_ADMIN account goes through a pending change; use POST /users/{id}/reset-password');
      }
    }
  }

  private async assertNoDuplicate(input: ProposeAdminChangeInput, now: Date): Promise<void> {
    const db = this.prisma.client;
    let dup: unknown[];
    if (input.type === 'SETTING') {
      dup = await db.$queryRaw<unknown[]>`
        SELECT 1 FROM pending_admin_changes WHERE status = 'PENDING' AND change_type = 'SETTING' AND expires_at > ${now}
          AND payload->>'key' = ${String(input.payload?.key)} AND COALESCE(payload->>'categoryId', '') = ${String(input.payload?.categoryId ?? '')} LIMIT 1`;
    } else if (input.type === 'ROLE' || input.type === 'PASSWORD_RESET') {
      dup = await db.pendingAdminChange.findMany({
        where: { status: 'PENDING', expiresAt: { gt: now }, changeType: input.type, targetUserId: input.targetUserId, roleCode: input.roleCode ?? null, change: input.change ?? null },
        take: 1,
      });
    } else {
      return;
    }
    if (dup.length) throw ApiError.conflict('The same change is already waiting for confirmation', { reason: 'ALREADY_PENDING' });
  }

  private selfGrant(userId: string, roleCode: string): ApiError {
    return ApiError.businessRule('BR-188', `Nobody can grant ${roleCode} to themselves`, { role: roleCode }).withDenied({
      action: AuditAction.USER_ROLE_CHANGE,
      entityType: 'user',
      entityId: userId,
      input: { role: roleCode, attempt: 'self-grant' },
    });
  }

  // ---- helpers -----------------------------------------------------------------------------------------------------

  /** Active (ACTIVE or NOTICE) holders of SYSTEM_ADMIN or SUPER_ADMIN: the people who may propose and confirm. */
  private async eligibleIds(): Promise<string[]> {
    const rows = await this.prisma.client.$queryRaw<{ id: string }[]>`
      SELECT DISTINCT u.id::text AS id FROM user_roles ur
      JOIN roles r ON r.id = ur.role_id AND r.archived_at IS NULL AND r.code = ANY(${[...ADMIN_ROLE_CODES]}::text[])
      JOIN users u ON u.id = ur.user_id AND u.status <> 'INACTIVE'::employee_status`;
    return rows.map((r) => r.id);
  }

  private async twoPersonMeta(eligible: string[]): Promise<TwoPersonMeta> {
    const required = await this.settings.get<boolean>('security.twoPersonAdminChange');
    if (!required) return { skipped: true, skipReason: 'DISABLED_BY_SETTING', eligibleCount: eligible.length };
    if (eligible.length < 2) return { skipped: true, skipReason: 'FEWER_THAN_TWO_ELIGIBLE', eligibleCount: eligible.length };
    return { skipped: false, eligibleCount: eligible.length };
  }

  private async ceoId(): Promise<string | null> {
    return (await this.settings.get<string | null>('approver.ceo')) ?? null;
  }

  private async roleCodesOf(userId: string): Promise<string[]> {
    const rows = await this.prisma.client.userRole.findMany({ where: { userId }, include: { role: { select: { code: true } } } });
    return rows.map((r) => r.role.code).sort();
  }

  private async lock(): Promise<void> {
    await this.prisma.client.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${ADMIN_CHANGE_LOCK}))`;
  }

  private async load(id: string): Promise<Row> {
    const row = await this.prisma.client.pendingAdminChange.findUnique({
      where: { id },
      include: { targetUser: { select: { name: true } }, requestedBy: { select: { name: true } } },
    });
    if (!row) throw ApiError.notFound('Admin change');
    return row;
  }

  private async loadPending(id: string): Promise<Row> {
    const row = await this.load(id);
    if (row.status !== 'PENDING') {
      throw ApiError.conflict(`The change is already ${row.status.toLowerCase()}`, { status: row.status });
    }
    if (row.expiresAt <= this.clock.now()) throw ApiError.conflict('The change has expired', { status: 'EXPIRED' });
    return row;
  }

  private withPayload(row: PendingAdminChange, extra: Record<string, unknown>): Prisma.InputJsonValue {
    return { ...((row.payload ?? {}) as Record<string, unknown>), ...extra } as Prisma.InputJsonValue;
  }

  private proposed(row: PendingAdminChange, status: 'PENDING' | 'CONFIRMED', skipped: boolean): ProposedAdminChange {
    return { id: row.id, status, type: row.changeType, targetUserId: row.targetUserId, expiresAt: row.expiresAt.toISOString(), twoPersonSkipped: skipped };
  }

  /** After commit only: the permission cache and the revoked sessions' access tokens. */
  private afterCommit(applied: Applied): void {
    if (applied.invalidate.length) this.cache.invalidate(applied.invalidate);
    for (const sid of applied.revokedSessions) this.cache.markSessionRevoked(sid);
  }

  private view(r: Row): AdminChangeResponse {
    const payload = (r.payload ?? {}) as Record<string, unknown>;
    const tp = (payload.twoPerson ?? { skipped: false }) as TwoPersonMeta;
    const expired = r.status === 'PENDING' && r.expiresAt <= this.clock.now();
    return {
      id: r.id,
      changeType: r.changeType,
      status: expired ? 'EXPIRED' : r.status,
      targetUserId: r.targetUserId,
      targetName: r.targetUser?.name ?? null,
      roleCode: r.roleCode,
      change: r.change,
      reason: r.reason,
      requestedById: r.requestedById,
      requestedByName: r.requestedBy?.name ?? null,
      decidedById: r.decidedById,
      decidedAt: r.decidedAt?.toISOString() ?? null,
      decisionReason: typeof payload.decisionReason === 'string' ? payload.decisionReason : null,
      expiresAt: r.expiresAt.toISOString(),
      createdAt: r.createdAt.toISOString(),
      twoPerson: { skipped: !!tp.skipped, ...(tp.skipReason ? { skipReason: tp.skipReason } : {}), ...(tp.eligibleCount !== undefined ? { eligibleCount: tp.eligibleCount } : {}) },
      detail:
        r.changeType === 'SETTING'
          ? { key: payload.key, value: payload.value, categoryId: payload.categoryId ?? null }
          : r.changeType === 'APPROVAL_RULE'
            ? { operation: payload.operation, ruleId: payload.ruleId ?? null, rule: payload.rule ?? null, before: payload.before ?? null }
            : null,
    };
  }
}
