import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Page, parsePagination, toPage } from '../common/pagination';
import { PrismaService } from '../prisma/prisma.service';
import { ListAuditLogsQuery } from './audit.dto';

/** Entity types a holder of only `audit.read.financial` may see (SRS decision 77: Finance reads financial entities). */
export const FINANCIAL_ENTITY_TYPES = [
  'asset_cost',
  'purchase_request',
  'purchase_order',
  'goods_receipt',
  'vendor',
  'vendor_return',
  'software_license',
  'license_renewal',
  'disposal',
  'write_off',
  'stock_adjustment',
  'year_end_snapshot',
  'report',
  'export',
] as const;

export interface AuditLogView {
  id: string;
  sequence: string;
  createdAt: string;
  actorType: string;
  actorId: string | null;
  actorName: string;
  jobName: string | null;
  onBehalfOfId: string | null;
  sessionId: string | null;
  correlationId: string;
  action: string;
  outcome: string;
  entityType: string;
  entityId: string | null;
  reason: string | null;
  before: unknown;
  after: unknown;
  /** Hidden from callers without `audit.read` (FR-AUD-008). */
  ip: string | null;
  userAgent: string | null;
  requestId: string | null;
  prevHash: string;
  rowHash: string;
}

@Injectable()
export class AuditQueryService {
  constructor(private readonly prisma: PrismaService) {}

  private conditions(q: ListAuditLogsQuery, scope: { all: boolean }): Prisma.Sql[] {
    const where: Prisma.Sql[] = [];
    if (!scope.all) where.push(Prisma.sql`entity_type IN (${Prisma.join([...FINANCIAL_ENTITY_TYPES])})`);
    if (q.actorId) where.push(Prisma.sql`actor_id = ${q.actorId}::uuid`);
    if (q.entityType) where.push(Prisma.sql`entity_type = ${q.entityType}`);
    if (q.entityId) where.push(Prisma.sql`entity_id = ${q.entityId}::uuid`);
    if (q.action) {
      where.push(q.action.endsWith('.') ? Prisma.sql`action LIKE ${escapeLike(q.action) + '%'}` : Prisma.sql`action = ${q.action}`);
    }
    if (q.outcome) where.push(Prisma.sql`outcome = ${q.outcome}::audit_outcome`);
    if (q.correlationId) where.push(Prisma.sql`correlation_id = ${q.correlationId}::uuid`);
    if (q.sessionId) where.push(Prisma.sql`session_id = ${q.sessionId}`);
    if (q.from) where.push(Prisma.sql`created_at >= ${q.from}::timestamptz`);
    if (q.to) where.push(Prisma.sql`created_at < ${q.to}::timestamptz`);
    return where;
  }

  /** Every row of a filtered view for the CSV export (FR-AUD-011), newest first unless `order` says otherwise; `max + 1` rows at most so the caller can refuse a view that is too large. */
  async exportRows(q: ListAuditLogsQuery, scope: { all: boolean }, max: number): Promise<AuditLogView[]> {
    const where = this.conditions(q, scope);
    const cond = where.length ? Prisma.sql`WHERE ${Prisma.join(where, ' AND ')}` : Prisma.empty;
    const dir = q.order === 'asc' ? Prisma.sql`ASC` : Prisma.sql`DESC`;
    return this.prisma.client.$queryRaw<AuditLogView[]>`
      SELECT id::text AS id, sequence::text AS sequence,
             to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "createdAt",
             actor_type::text AS "actorType", actor_id::text AS "actorId", actor_name AS "actorName",
             job_name AS "jobName", on_behalf_of_id::text AS "onBehalfOfId", session_id AS "sessionId",
             correlation_id::text AS "correlationId", action, outcome::text AS outcome,
             entity_type AS "entityType", entity_id::text AS "entityId", reason, "before", "after",
             abbrev(ip) AS ip, user_agent AS "userAgent", request_id AS "requestId",
             prev_hash AS "prevHash", row_hash AS "rowHash"
      FROM audit_logs ${cond} ORDER BY audit_logs.sequence ${dir} LIMIT ${max + 1}`;
  }

  async list(q: ListAuditLogsQuery, scope: { all: boolean }): Promise<Page<AuditLogView>> {
    const p = parsePagination(q);
    const where = this.conditions(q, scope);
    const cond = where.length ? Prisma.sql`WHERE ${Prisma.join(where, ' AND ')}` : Prisma.empty;
    const dir = q.order === 'asc' ? Prisma.sql`ASC` : Prisma.sql`DESC`;
    const db = this.prisma.client;

    const [rows, count] = await Promise.all([
      db.$queryRaw<Record<string, unknown>[]>`
        SELECT id::text AS id, sequence::text AS sequence,
               to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "createdAt",
               actor_type::text AS "actorType", actor_id::text AS "actorId", actor_name AS "actorName",
               job_name AS "jobName", on_behalf_of_id::text AS "onBehalfOfId", session_id AS "sessionId",
               correlation_id::text AS "correlationId", action, outcome::text AS outcome,
               entity_type AS "entityType", entity_id::text AS "entityId", reason, "before", "after",
               abbrev(ip) AS ip, user_agent AS "userAgent", request_id AS "requestId",
               prev_hash AS "prevHash", row_hash AS "rowHash"
        FROM audit_logs ${cond} ORDER BY audit_logs.sequence ${dir} LIMIT ${p.take} OFFSET ${p.skip}`,
      db.$queryRaw<{ n: bigint }[]>`SELECT count(*)::bigint AS n FROM audit_logs ${cond}`,
    ]);
    return toPage(rows as unknown as AuditLogView[], Number(count[0].n), p);
  }

  async chainStatus() {
    const db = this.prisma.client;
    const head = await db.$queryRaw<{ last_sequence: bigint; last_hash: string }[]>`
      SELECT last_sequence, last_hash FROM audit_chain_head WHERE id`;
    const last = await db.$queryRaw<{ createdAt: string; after: unknown; sequence: string }[]>`
      SELECT sequence::text AS sequence, "after",
             to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "createdAt"
      FROM audit_logs WHERE action = 'audit.verify' ORDER BY audit_logs.sequence DESC LIMIT 1`;
    return {
      headSequence: head[0].last_sequence.toString(),
      headHash: head[0].last_hash,
      lastVerification: last[0] ? { at: last[0].createdAt, sequence: last[0].sequence, result: last[0].after } : null,
    };
  }
}

function escapeLike(s: string): string {
  return s.replace(/[\\%_]/g, (c) => `\\${c}`);
}
