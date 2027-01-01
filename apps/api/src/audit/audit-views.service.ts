import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ApiError } from '../common/api-error';
import { Page, parsePagination, toPage } from '../common/pagination';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { AuditAction } from './audit-actions';
import { AuditService } from './audit.service';
import { AuditLogView, FINANCIAL_ENTITY_TYPES } from './audit-query.service';
import { CustodyQuery, EntityHistoryQuery, UserActivityQuery } from './audit.dto';

const SELECT_ROWS = Prisma.sql`
  SELECT id::text AS id, sequence::text AS sequence,
         to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "createdAt",
         actor_type::text AS "actorType", actor_id::text AS "actorId", actor_name AS "actorName",
         job_name AS "jobName", on_behalf_of_id::text AS "onBehalfOfId", session_id AS "sessionId",
         correlation_id::text AS "correlationId", action, outcome::text AS outcome,
         entity_type AS "entityType", entity_id::text AS "entityId", reason, "before", "after",
         abbrev(ip) AS ip, user_agent AS "userAgent", request_id AS "requestId",
         prev_hash AS "prevHash", row_hash AS "rowHash"
  FROM audit_logs`;

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

export interface SessionRow {
  sessionId: string;
  firstSeenAt: string;
  lastActivityAt: string;
  ip: string | null;
  userAgent: string | null;
  revoked: boolean;
}

const ASSIGN_ACTIONS = ['assignment.create', 'assignment.transfer', 'loan.checkout', 'license.seat.assign'];

/** Audit read views of SRS 3.14 (FR-AUD-023, FR-AUD-024, SCR-75 to 78). Rows are read-only; the callers write the audit.view row. */
@Injectable()
export class AuditViewsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
  ) {}

  private get db() {
    return this.prisma.client;
  }

  async assertUserExists(id: string): Promise<{ id: string; name: string }> {
    const u = await this.db.user.findUnique({ where: { id }, select: { id: true, name: true } });
    if (!u) throw ApiError.notFound('User');
    return u;
  }

  /** Everything the user did, and everything done on their behalf, with their sessions (FR-AUD-023). */
  async userActivity(userId: string, q: UserActivityQuery): Promise<Page<AuditLogView> & { sessions: SessionRow[] }> {
    await this.assertUserExists(userId);
    const p = parsePagination(q);
    const where: Prisma.Sql[] = [Prisma.sql`(actor_id = ${userId}::uuid OR on_behalf_of_id = ${userId}::uuid)`];
    if (q.entityType) where.push(Prisma.sql`entity_type = ${q.entityType}`);
    if (q.action) where.push(q.action.endsWith('.') ? Prisma.sql`action LIKE ${escapeLike(q.action) + '%'}` : Prisma.sql`action = ${q.action}`);
    if (q.from) where.push(Prisma.sql`created_at >= ${q.from}::timestamptz`);
    if (q.to) where.push(Prisma.sql`created_at < ${q.to}::timestamptz`);
    const cond = Prisma.sql`WHERE ${Prisma.join(where, ' AND ')}`;
    const dir = q.order === 'asc' ? Prisma.sql`ASC` : Prisma.sql`DESC`;
    const [rows, count, sessions] = await Promise.all([
      this.db.$queryRaw<AuditLogView[]>`${SELECT_ROWS} ${cond} ORDER BY audit_logs.sequence ${dir} LIMIT ${p.take} OFFSET ${p.skip}`,
      this.db.$queryRaw<{ n: bigint }[]>`SELECT count(*)::bigint AS n FROM audit_logs ${cond}`,
      this.db.$queryRaw<SessionRow[]>`
        SELECT family_id::text AS "sessionId",
               to_char(MIN(created_at) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "firstSeenAt",
               to_char(MAX(last_activity_at) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "lastActivityAt",
               (ARRAY_AGG(host(ip) ORDER BY created_at))[1] AS ip,
               (ARRAY_AGG(user_agent ORDER BY created_at))[1] AS "userAgent",
               bool_and(revoked_at IS NOT NULL) AS revoked
        FROM refresh_tokens WHERE user_id = ${userId}::uuid
        GROUP BY family_id ORDER BY MAX(last_activity_at) DESC LIMIT 50`,
    ]);
    return { ...toPage(rows, Number(count[0].n), p), sessions };
  }

  /** Oldest first, with before and after, including denied attempts (FR-AUD-023). 404 when no row exists for the record. */
  async entityHistory(type: string, id: string, q: EntityHistoryQuery, scope: { all: boolean }): Promise<Page<AuditLogView>> {
    if (!/^[a-z][a-z0-9_]{0,39}$/.test(type)) throw ApiError.validation([{ field: 'type', message: 'entity type is a lower-case name such as asset or user' }]);
    if (!scope.all && !(FINANCIAL_ENTITY_TYPES as readonly string[]).includes(type)) {
      throw ApiError.forbidden('audit.read.financial covers financial entities only', { required: ['audit.read'] });
    }
    const p = parsePagination(q);
    // Some older rows carry the class name (GoodsReceipt) instead of the snake_case name (goods_receipt). Read both.
    const types = [type, type.replace(/(^|_)([a-z])/g, (_m, _u, c: string) => c.toUpperCase())];
    const [rows, count] = await Promise.all([
      this.db.$queryRaw<AuditLogView[]>`${SELECT_ROWS} WHERE entity_type = ANY(${types}::text[]) AND entity_id = ${id}::uuid ORDER BY audit_logs.sequence ASC LIMIT ${p.take} OFFSET ${p.skip}`,
      this.db.$queryRaw<{ n: bigint }[]>`SELECT count(*)::bigint AS n FROM audit_logs WHERE entity_type = ANY(${types}::text[]) AND entity_id = ${id}::uuid`,
    ]);
    const total = Number(count[0].n);
    if (total === 0) throw ApiError.notFound('Record history');
    return toPage(rows, total, p);
  }

  // ---- custody (FR-AUD-024) -------------------------------------------------------------------------------------------

  private async dayBounds(date: string): Promise<{ start: Date; end: Date; tz: string }> {
    const tz = await this.settings.get<string>('company.timeZone');
    const d = new Date(`${date}T00:00:00Z`);
    if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== date) throw ApiError.validation([{ field: 'date', message: 'date must be a real calendar date, YYYY-MM-DD' }]);
    const r = await this.db.$queryRaw<{ s: Date; e: Date }[]>`
      SELECT (${date}::date)::timestamp AT TIME ZONE ${tz} AS s, ((${date}::date + 1))::timestamp AT TIME ZONE ${tz} AS e`;
    return { start: r[0].s, end: r[0].e, tz };
  }

  private async auditFor(ids: string[], at: Date): Promise<string | null> {
    const r = await this.db.$queryRaw<{ id: string }[]>`
      SELECT id::text AS id FROM audit_logs
      WHERE entity_id = ANY(${ids}::uuid[]) AND action = ANY(${ASSIGN_ACTIONS}::text[]) AND outcome = 'SUCCESS'
        AND created_at BETWEEN ${at}::timestamptz - interval '1 hour' AND ${at}::timestamptz + interval '1 hour'
      ORDER BY abs(extract(epoch FROM created_at - ${at}::timestamptz)), sequence LIMIT 1`;
    return r[0]?.id ?? null;
  }

  async custody(q: CustodyQuery) {
    if (!!q.assetId === !!q.userId) throw ApiError.validation([{ field: 'assetId', message: 'give exactly one of assetId or userId' }]);
    const { start, end } = await this.dayBounds(q.date);
    const iso = (d: Date | null) => (d ? d.toISOString() : null);

    if (q.assetId) {
      const asset = await this.db.asset.findUnique({ where: { id: q.assetId }, select: { id: true, tag: true } });
      if (!asset) throw ApiError.notFound('Asset');
      const [assignments, loans] = await Promise.all([
        this.db.$queryRaw<{ id: string; user_id: string | null; name: string | null; location_id: string | null; assigned_at: Date; returned_at: Date | null }[]>`
          SELECT a.id::text AS id, a.user_id::text AS user_id, u.name, a.location_id::text AS location_id, a.assigned_at, a.returned_at
          FROM assignments a LEFT JOIN users u ON u.id = a.user_id
          WHERE a.asset_id = ${q.assetId}::uuid AND a.voided_at IS NULL AND a.assigned_at < ${end} AND (a.returned_at IS NULL OR a.returned_at >= ${start})
          ORDER BY a.assigned_at`,
        this.db.$queryRaw<{ id: string; user_id: string; name: string; loaned_at: Date; returned_at: Date | null }[]>`
          SELECT l.id::text AS id, l.borrower_id::text AS user_id, u.name, l.loaned_at, l.returned_at
          FROM loans l JOIN users u ON u.id = l.borrower_id
          WHERE l.asset_id = ${q.assetId}::uuid AND l.status <> 'CANCELLED' AND l.loaned_at < ${end} AND (l.returned_at IS NULL OR l.returned_at >= ${start})
          ORDER BY l.loaned_at`,
      ]);
      const holders = [
        ...(await Promise.all(
          assignments.map(async (a) => ({
            userId: a.user_id,
            name: a.name,
            locationId: a.location_id,
            from: iso(a.assigned_at),
            to: iso(a.returned_at),
            source: 'ASSIGNMENT',
            sourceId: a.id,
            auditId: await this.auditFor([a.id, q.assetId as string], a.assigned_at),
          })),
        )),
        ...(await Promise.all(
          loans.map(async (l) => ({
            userId: l.user_id,
            name: l.name,
            locationId: null,
            from: iso(l.loaned_at),
            to: iso(l.returned_at),
            source: 'LOAN',
            sourceId: l.id,
            auditId: await this.auditFor([l.id, q.assetId as string], l.loaned_at),
          })),
        )),
      ].sort((a, b) => (a.from ?? '').localeCompare(b.from ?? ''));
      return { assetId: asset.id, tag: asset.tag, date: q.date, holders };
    }

    const user = await this.assertUserExists(q.userId as string);
    const [assignments, loans, seats] = await Promise.all([
      this.db.$queryRaw<{ id: string; asset_id: string; tag: string; assigned_at: Date; returned_at: Date | null }[]>`
        SELECT a.id::text AS id, a.asset_id::text AS asset_id, s.tag, a.assigned_at, a.returned_at FROM assignments a JOIN assets s ON s.id = a.asset_id
        WHERE a.user_id = ${user.id}::uuid AND a.voided_at IS NULL AND a.assigned_at < ${end} AND (a.returned_at IS NULL OR a.returned_at >= ${start}) ORDER BY a.assigned_at`,
      this.db.$queryRaw<{ id: string; asset_id: string; tag: string; loaned_at: Date; returned_at: Date | null }[]>`
        SELECT l.id::text AS id, l.asset_id::text AS asset_id, s.tag, l.loaned_at, l.returned_at FROM loans l JOIN assets s ON s.id = l.asset_id
        WHERE l.borrower_id = ${user.id}::uuid AND l.status <> 'CANCELLED' AND l.loaned_at < ${end} AND (l.returned_at IS NULL OR l.returned_at >= ${start}) ORDER BY l.loaned_at`,
      this.db.$queryRaw<{ id: string; product: string; assigned_at: Date; revoked_at: Date | null }[]>`
        SELECT s.id::text AS id, l.name AS product, s.assigned_at, s.revoked_at FROM license_seats s JOIN software_licenses l ON l.id = s.license_id
        WHERE s.user_id = ${user.id}::uuid AND s.assigned_at < ${end} AND (s.revoked_at IS NULL OR s.revoked_at >= ${start}) ORDER BY s.assigned_at`,
    ]);
    const items = [
      ...(await Promise.all(
        assignments.map(async (a) => ({
          kind: 'ASSET',
          id: a.asset_id,
          tag: a.tag,
          from: iso(a.assigned_at),
          to: iso(a.returned_at),
          source: 'ASSIGNMENT',
          sourceId: a.id,
          auditId: await this.auditFor([a.id, a.asset_id], a.assigned_at),
        })),
      )),
      ...(await Promise.all(
        loans.map(async (l) => ({
          kind: 'ASSET',
          id: l.asset_id,
          tag: l.tag,
          from: iso(l.loaned_at),
          to: iso(l.returned_at),
          source: 'LOAN',
          sourceId: l.id,
          auditId: await this.auditFor([l.id, l.asset_id], l.loaned_at),
        })),
      )),
      ...(await Promise.all(
        seats.map(async (s) => ({
          kind: 'LICENSE_SEAT',
          id: s.id,
          product: s.product,
          from: iso(s.assigned_at),
          to: iso(s.revoked_at),
          source: 'LICENSE_SEAT',
          sourceId: s.id,
          auditId: await this.auditFor([s.id], s.assigned_at),
        })),
      )),
    ];
    return { userId: user.id, name: user.name, date: q.date, items };
  }

  /** Custody lookup plus its audit.view row, in one transaction (FR-AUD-030). */
  custodyAudited(q: CustodyQuery) {
    return this.prisma.runInTx(async () => {
      const result = await this.custody(q);
      const rowCount = ('holders' in result ? result.holders : result.items)?.length ?? 0;
      await this.audit.record({ action: AuditAction.AUDIT_VIEW, entityType: 'audit_log', after: { view: 'custody', assetId: q.assetId ?? null, userId: q.userId ?? null, date: q.date, rowCount } });
      return result;
    });
  }

  // ---- chain verification status ----------------------------------------------------------------------------------------------

  /** SCR-78 / GET /audit/verify: the last `audit.verify` run and the head. NEVER_RUN until one exists. */
  async verifyStatus() {
    const [head, last] = await Promise.all([
      this.db.$queryRaw<{ last_sequence: bigint; last_hash: string }[]>`SELECT last_sequence, last_hash FROM audit_chain_head WHERE id`,
      this.db.$queryRaw<
        { sequence: string; createdAt: string; after: { ok?: boolean; lastSequence?: string; firstBreakSequence?: string | null; breakCount?: number; code?: string | null; checked?: number } }[]
      >`
        SELECT sequence::text AS sequence, "after", to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "createdAt"
        FROM audit_logs WHERE action = 'audit.verify' ORDER BY audit_logs.sequence DESC LIMIT 1`,
    ]);
    const l = last[0];
    const r = l?.after;
    return {
      lastRunAt: l?.createdAt ?? null,
      lastSequence: r?.lastSequence != null ? String(r.lastSequence) : null,
      checked: r?.checked ?? null,
      status: !l ? 'NEVER_RUN' : r?.ok ? 'OK' : 'BROKEN',
      breaks: l && !r?.ok && r?.firstBreakSequence != null ? [{ sequence: String(r.firstBreakSequence), kind: r.code ?? 'UNKNOWN', total: r.breakCount ?? 1 }] : [],
      headSequence: head[0].last_sequence.toString(),
      headHash: head[0].last_hash,
    };
  }
}
