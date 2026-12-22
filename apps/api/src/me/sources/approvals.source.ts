import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ApprovalSubjectRegistry } from '../../approvals/approval-subject';
import { mapLimit } from '../../common/map-limit';
import { PrismaService } from '../../prisma/prisma.service';
import { waitingItem } from '../waiting-rules';
import { SOURCE_LIMIT, WaitingContext, WaitingItem, WaitingSource } from '../waiting.types';

interface Row {
  id: string;
  subject_type: string;
  subject_id: string;
  status: string;
  activated_at: Date;
  own: boolean;
  delegator_name: string | null;
}

/**
 * Approval steps that wait for the caller: their own current steps, steps of people who delegated to them, steps of a
 * role group they belong to, and escalated steps (FR-NTF-021, FR-REQ-047). Only the current step of a chain counts, and
 * a request the caller raised is left out (they cannot decide it, BR-010).
 */
@Injectable()
export class ApprovalsWaitingSource implements WaitingSource {
  readonly key = 'approvals' as const;

  constructor(
    private readonly prisma: PrismaService,
    private readonly registry: ApprovalSubjectRegistry,
  ) {}

  async collect(ctx: WaitingContext): Promise<WaitingItem[]> {
    const me = ctx.principal.userId;
    const now = ctx.now;
    const rows = await this.prisma.client.$queryRaw<Row[]>(Prisma.sql`
      SELECT a.id::text AS id, a.subject_type::text AS subject_type, a.subject_id::text AS subject_id, a.status::text AS status,
             a.activated_at AS activated_at, (a.approver_id = ${me}::uuid) AS own,
             (SELECT u.name FROM delegations d JOIN users u ON u.id = d.delegator_id
               WHERE d.delegator_id = a.approver_id AND d.delegate_id = ${me}::uuid AND d.revoked_at IS NULL AND d.starts_at <= ${now} AND d.ends_at > ${now} LIMIT 1) AS delegator_name
      FROM approvals a
      WHERE a.status IN ('PENDING', 'ESCALATED') AND a.activated_at IS NOT NULL
        AND a.step_order = (SELECT MIN(x.step_order) FROM approvals x WHERE x.subject_type = a.subject_type AND x.subject_id = a.subject_id AND x.status IN ('PENDING', 'ESCALATED'))
        AND (a.approver_id = ${me}::uuid
          OR a.approver_id IN (SELECT d.delegator_id FROM delegations d WHERE d.delegate_id = ${me}::uuid AND d.revoked_at IS NULL AND d.starts_at <= ${now} AND d.ends_at > ${now})
          OR (a.approver_type = 'ROLE' AND a.rule_id IN (SELECT s.rule_id FROM approval_rule_steps s JOIN user_roles ur ON ur.role_id = s.role_id WHERE s.approver_type = 'ROLE' AND ur.user_id = ${me}::uuid)))
      ORDER BY a.activated_at ASC, a.id ASC
      LIMIT ${SOURCE_LIMIT * 2}`);
    const loaded = await mapLimit(rows, 6, async (r) => {
      const handler = this.registry.find(r.subject_type as never);
      return { r, info: handler ? await handler.load(r.subject_id) : null };
    });
    const items: WaitingItem[] = [];
    for (const { r, info } of loaded) {
      if (info?.requesterId === me) continue;
      const escalated = r.status === 'ESCALATED';
      const number = info?.number != null ? ` ${info.number}` : '';
      const label = `Approve ${r.subject_type === 'REQUEST' ? 'request' : r.subject_type.replace(/_/g, ' ').toLowerCase()}${number}`;
      const detail = [info?.summary, r.delegator_name && !r.own ? `Delegated to you by ${r.delegator_name}` : null, escalated ? 'Escalated' : null].filter(Boolean).join(' - ');
      items.push(waitingItem(ctx, { kind: 'approvals', id: r.id, label, detail: detail || null, href: info?.link ?? '/approvals', since: r.activated_at, escalated }));
    }
    return items.slice(0, SOURCE_LIMIT);
  }
}
