import { Injectable } from '@nestjs/common';
import { AuditAction } from '../audit/audit-actions';
import { AuditService } from '../audit/audit.service';
import { ClockService } from '../common/clock.service';
import { PrismaService } from '../prisma/prisma.service';

export type PendingChangeKind = 'ROLE' | 'PASSWORD_RESET' | 'SETTING' | 'APPROVAL_RULE';

export interface ProposeAdminChangeInput {
  type: PendingChangeKind;
  targetUserId: string;
  /** ROLE changes: the role code and the direction. */
  roleCode?: string;
  change?: 'GRANT' | 'REVOKE';
  /** Free structured detail of the change (never a password or a token). */
  payload?: Record<string, unknown>;
  /** Mandatory reason, 10 to 1,000 characters (FR-AUD-026). */
  reason: string;
  /** The proposer. Defaults to the request actor. */
  requestedById: string;
}

export interface ProposedAdminChange {
  id: string;
  status: 'PENDING';
  type: PendingChangeKind;
  targetUserId: string;
  expiresAt: string;
}

/**
 * Two-person admin change (FR-AUD-026, FR-AUTH-023/029, BR-186/188). The users module only PROPOSES: it
 * calls `propose()` and answers 202 with the result. Confirming, rejecting, expiring and applying the
 * change (including generating and emailing a reset password for PASSWORD_RESET) belong to the next task,
 * which provides a real implementation:
 *
 *   { provide: PendingAdminChangeService, useClass: TwoPersonAdminChangeService }
 *
 * in a module that is imported after UsersModule (the later provider wins), or by editing UsersModule.
 * `propose` must run inside the caller's transaction (it joins through PrismaService.runInTx).
 */
export abstract class PendingAdminChangeService {
  abstract propose(input: ProposeAdminChangeInput): Promise<ProposedAdminChange>;
}

/**
 * Interim implementation: stores the PENDING row and writes `admin.change.request`. Nothing confirms or
 * applies it yet. Replaced by the admin-change task.
 */
@Injectable()
export class StubPendingAdminChangeService extends PendingAdminChangeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly clock: ClockService,
  ) {
    super();
  }

  async propose(input: ProposeAdminChangeInput): Promise<ProposedAdminChange> {
    return this.prisma.runInTx(async () => {
      const now = this.clock.now();
      const expires = new Date(now.getTime() + 48 * 3_600_000);
      const rows = await this.prisma.client.$queryRaw<{ id: string }[]>`
        INSERT INTO pending_admin_changes (target_user_id, change_type, role_code, change, payload, reason, requested_by_id, status, expires_at, created_at, updated_at)
        VALUES (${input.targetUserId}::uuid, ${input.type}::pending_change_type, ${input.roleCode ?? null}, ${input.change ?? null},
                ${input.payload ? JSON.stringify(input.payload) : null}::jsonb, ${input.reason}, ${input.requestedById}::uuid,
                'PENDING'::pending_change_status, ${expires}::timestamptz, ${now}::timestamptz, ${now}::timestamptz)
        RETURNING id::text AS id`;
      await this.audit.record({
        action: AuditAction.ADMIN_CHANGE_REQUEST,
        entityType: 'pending_admin_change',
        entityId: rows[0].id,
        reason: input.reason,
        after: { type: input.type, targetUserId: input.targetUserId, roleCode: input.roleCode ?? null, change: input.change ?? null, expiresAt: expires.toISOString() },
      });
      return { id: rows[0].id, status: 'PENDING' as const, type: input.type, targetUserId: input.targetUserId, expiresAt: expires.toISOString() };
    });
  }
}
