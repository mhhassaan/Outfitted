import { Inject, Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { createHmac, randomUUID } from 'node:crypto';
import { isIP } from 'node:net';
import { ApiError } from '../common/api-error';
import { ClockService } from '../common/clock.service';
import { ANONYMOUS_ACTOR, AuditActor, RequestContext } from '../common/request-context.service';
import { APP_CONFIG, AppConfig } from '../config';
import { PrismaService } from '../prisma/prisma.service';
import { AuditActionName, deniedOf, isCatalogueAction, reasonRequired } from './audit-actions';
import { HashedAuditFields, ZERO_HASH, computeRowHash } from './audit-hash';
import { cleanText, sanitizeForAudit } from './audit-sanitize';

export type AuditOutcome = 'SUCCESS' | 'DENIED';

export interface AuditRecordInput {
  /** Catalogue action (3.14.1), see AuditAction. A name outside the catalogue throws. */
  action: AuditActionName | (string & {});
  entityType: string;
  entityId?: string | null;
  /** State before and after. Secrets are stripped and personal data masked here, callers pass raw snapshots. */
  before?: unknown;
  after?: unknown;
  /** Mandatory (10 to 1,000 characters) for the actions marked Y in the catalogue. */
  reason?: string | null;
  outcome?: AuditOutcome;
  /** Defaults to the actor of the current request/job (RequestContext). Never read from a request body. */
  actor?: AuditActor;
  /** Defaults to the correlation id of the current action. */
  correlationId?: string;
  ip?: string | null;
  userAgent?: string | null;
  requestId?: string | null;
}

export interface AuditRowRef {
  id: string;
  /** Decimal string (the API returns sequence as a string). */
  sequence: string;
  createdAt: string;
  correlationId: string;
  prevHash: string;
  rowHash: string;
}

export interface DeniedInput {
  /** The refused action, for example `stock.issue` or `stock.issue.denied` (the suffix is added). */
  action: string;
  entityType: string;
  entityId?: string | null;
  errorCode: string;
  /** Refused input without secrets. */
  input?: unknown;
  actor?: AuditActor;
  correlationId?: string;
}

export const REASON_MIN = 10;
export const REASON_MAX = 1000;
export const DENIED_WINDOW_MS = 60_000;
const MAX_AGGREGATES = 5000;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface Aggregate {
  firstAt: number;
  lastAt: number;
  suppressed: number;
  timer: NodeJS.Timeout;
  template: Omit<AuditRecordInput, 'after'> & { after: Record<string, unknown> };
}

/**
 * Writes the hash-chained audit log (SRS 3.14, 4.6.11).
 *
 * record() joins the business transaction through PrismaService.runInTx (CLS), takes the chain head lock
 * as late as possible, and inserts the row as the last statement, so the row and the change commit or roll
 * back together (FR-AUD-002). Call it last in the transaction.
 */
@Injectable()
export class AuditService implements OnModuleDestroy {
  private readonly logger = new Logger(AuditService.name);
  private readonly aggregates = new Map<string, Aggregate>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly ctx: RequestContext,
    private readonly clock: ClockService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /** HMAC of a lower-cased email, for failed-login rows (the email itself is never stored). */
  hashEmail(email: string): string {
    return createHmac('sha256', this.config.auditHmacKey).update(`email:${email.trim().toLowerCase()}`).digest('hex');
  }

  /**
   * Appends one row to the chain. Runs inside the current transaction (or its own when none is open).
   * Throws ApiError VALIDATION_FAILED when a required reason is missing, and lets database errors through
   * for the global filter (500 INTERNAL_ERROR, or 503 SERVICE_BUSY on a lock timeout, FR-AUD-029/039).
   */
  async record(input: AuditRecordInput): Promise<AuditRowRef> {
    const prepared = await this.prepare(input);
    return this.prisma.runInTx(async () => {
      const tx = this.prisma.client;
      // 1. Take the chain head lock now: everything above was computed outside it.
      const head = await tx.$queryRaw<{ last_sequence: bigint; last_hash: string }[]>`
        SELECT last_sequence, last_hash FROM audit_chain_lock()`;
      if (head.length !== 1) throw new Error('audit_chain_lock() returned no head row');
      const sequence = head[0].last_sequence + 1n;
      const prevHash = head[0].last_hash;
      // 2. createdAt is generated here (UTC, ms) and is the exact value stored and hashed.
      const createdAt = this.clock.nowIso();
      const fields: HashedAuditFields = {
        sequence: sequence.toString(),
        createdAt,
        actorType: prepared.actorType,
        actorId: prepared.actorId,
        jobName: prepared.jobName,
        onBehalfOfId: prepared.onBehalfOfId,
        sessionId: prepared.sessionId,
        correlationId: prepared.correlationId,
        action: prepared.action,
        outcome: prepared.outcome,
        entityType: prepared.entityType,
        entityId: prepared.entityId,
        reason: prepared.reason,
        before: prepared.before,
        after: prepared.after,
        ip: prepared.ip,
        userAgent: prepared.userAgent,
        requestId: prepared.requestId,
      };
      const rowHash = computeRowHash(this.config.auditHmacKey, prevHash, fields);
      const beforeJson = prepared.before === null ? null : JSON.stringify(prepared.before);
      const afterJson = prepared.after === null ? null : JSON.stringify(prepared.after);
      // 3. The guard trigger checks sequence and prev_hash against the head and advances it.
      const rows = await tx.$queryRaw<{ id: string }[]>`
        INSERT INTO audit_logs (sequence, created_at, actor_type, actor_id, actor_name, job_name, on_behalf_of_id,
          session_id, correlation_id, action, outcome, entity_type, entity_id, reason, "before", "after",
          ip, user_agent, request_id, prev_hash, row_hash)
        VALUES (${sequence}::bigint, ${createdAt}::timestamptz, ${prepared.actorType}::audit_actor_type,
          ${prepared.actorId}::uuid, ${prepared.actorName}, ${prepared.jobName}, ${prepared.onBehalfOfId}::uuid,
          ${prepared.sessionId}, ${prepared.correlationId}::uuid, ${prepared.action}, ${prepared.outcome}::audit_outcome,
          ${prepared.entityType}, ${prepared.entityId}::uuid, ${prepared.reason}, ${beforeJson}::jsonb, ${afterJson}::jsonb,
          ${prepared.ip}::inet, ${prepared.userAgent}, ${prepared.requestId}, ${prevHash}, ${rowHash})
        RETURNING id::text AS id`;
      return {
        id: rows[0].id,
        sequence: sequence.toString(),
        createdAt,
        correlationId: prepared.correlationId,
        prevHash,
        rowHash,
      };
    });
  }

  /**
   * Writes a DENIED row in its own short transaction (FR-AUD-017). Call it after the refused action has
   * rolled back (the exception filter does), never while the same request still holds the chain lock.
   * Repeats by one actor for the same action and entity within one minute are merged: the first row is
   * written at once, the rest are counted and written as one summary row (`after.repeatCount`) when the
   * window closes. Never throws: a failure to write the denial is logged, the refusal still reaches the caller.
   */
  async recordDenied(input: DeniedInput): Promise<void> {
    const actor = input.actor ?? this.ctx.actor ?? ANONYMOUS_ACTOR;
    const action = deniedOf(input.action);
    const key = ['denied', actor.id ?? `${actor.type}:${actor.name}:${this.ctx.meta.ip ?? ''}`, action, input.entityType, input.entityId ?? ''].join('|');
    await this.throttled(key, {
      action,
      entityType: input.entityType,
      entityId: input.entityId ?? null,
      outcome: 'DENIED',
      actor,
      correlationId: input.correlationId,
      after: { errorCode: input.errorCode, ...(input.input !== undefined ? { input: input.input } : {}) },
    });
  }

  /**
   * Failed login row (`auth.login.failed`). Stores an HMAC of the email, never the email, and is throttled
   * per email hash and IP the same way as denied rows (FR-AUD-017).
   */
  async recordFailedLogin(args: { email: string; ip?: string | null; errorCode?: string }): Promise<void> {
    const emailHash = this.hashEmail(args.email);
    const ip = args.ip ?? this.ctx.meta.ip ?? '';
    await this.throttled(['login', emailHash, ip].join('|'), {
      action: 'auth.login.failed',
      entityType: 'user',
      entityId: null,
      outcome: 'DENIED',
      actor: ANONYMOUS_ACTOR,
      ip: args.ip ?? undefined,
      after: { emailHash, errorCode: args.errorCode ?? 'INVALID_CREDENTIALS' },
    });
  }

  /** Writes every pending aggregate summary now (tests, shutdown, the verify job). */
  async flushDenied(): Promise<void> {
    for (const key of [...this.aggregates.keys()]) await this.flushKey(key);
  }

  async onModuleDestroy(): Promise<void> {
    try {
      await this.flushDenied();
    } catch (e) {
      this.logger.warn(`could not flush denied audit aggregates: ${(e as Error).message}`);
    }
  }

  // ---------------------------------------------------------------------------------------------

  private async throttled(key: string, template: Aggregate['template']): Promise<void> {
    const now = this.clock.now().getTime();
    const existing = this.aggregates.get(key);
    if (existing && now - existing.firstAt < DENIED_WINDOW_MS) {
      existing.suppressed += 1;
      existing.lastAt = now;
      return;
    }
    if (existing) await this.flushKey(key);
    if (this.aggregates.size >= MAX_AGGREGATES) {
      const oldest = this.aggregates.keys().next().value as string | undefined;
      if (oldest) await this.flushKey(oldest);
    }
    const timer = setTimeout(() => void this.flushKey(key), DENIED_WINDOW_MS);
    timer.unref();
    this.aggregates.set(key, { firstAt: now, lastAt: now, suppressed: 0, timer, template });
    await this.writeDetached({ ...template, after: { ...template.after, count: 1 } });
  }

  private async flushKey(key: string): Promise<void> {
    const agg = this.aggregates.get(key);
    if (!agg) return;
    this.aggregates.delete(key);
    clearTimeout(agg.timer);
    if (agg.suppressed === 0) return;
    await this.writeDetached({
      ...agg.template,
      after: {
        ...agg.template.after,
        aggregated: true,
        repeatCount: agg.suppressed,
        windowStart: new Date(agg.firstAt).toISOString(),
        windowEnd: new Date(agg.lastAt).toISOString(),
      },
    });
  }

  private async writeDetached(input: AuditRecordInput): Promise<void> {
    try {
      await this.prisma.runInNewTx(() => this.record(input));
    } catch (e) {
      this.logger.error(`could not write ${input.action} audit row: ${(e as Error).message}`);
    }
  }

  private async prepare(input: AuditRecordInput) {
    if (!isCatalogueAction(input.action)) {
      throw new Error(`audit action "${input.action}" is not in the catalogue (SRS 3.14.1)`);
    }
    if (input.action.length > 60) throw new Error(`audit action "${input.action}" is longer than 60 characters`);
    const outcome: AuditOutcome = input.outcome ?? 'SUCCESS';
    const actor = input.actor ?? this.ctx.actor ?? ANONYMOUS_ACTOR;
    if (actor.type !== 'USER') {
      if (actor.id !== null) throw new Error(`${actor.type} audit rows carry no actorId`);
      if (!actor.jobName) throw new Error(`${actor.type} audit rows need jobName`);
    }
    const reason = this.checkReason(input.action, input.reason, outcome);
    const meta = this.ctx.meta;
    const ip = await this.normaliseIp(input.ip !== undefined ? input.ip : meta.ip);
    const clip = (s: string | null | undefined, n: number) => (s == null ? null : cleanText(s).slice(0, n));
    const jsonOrNull = (v: unknown) => {
      if (v === undefined || v === null) return null;
      const clean = sanitizeForAudit(v);
      // Round trip so the hashed value is exactly what jsonb will return.
      return clean === null ? null : (JSON.parse(JSON.stringify(clean)) as unknown);
    };
    return {
      actorType: actor.type,
      actorId: this.uuidOrNull(actor.id, 'actorId'),
      actorName: clip(actor.name, 120) ?? 'unknown',
      jobName: clip(actor.jobName ?? null, 60),
      onBehalfOfId: this.uuidOrNull(actor.onBehalfOfId ?? null, 'onBehalfOfId'),
      sessionId: clip(actor.sessionId ?? null, 64),
      correlationId: this.uuidOrNull(input.correlationId ?? meta.correlationId, 'correlationId') ?? randomUUID(),
      action: input.action,
      outcome,
      entityType: clip(input.entityType, 40) ?? 'unknown',
      entityId: this.uuidOrNull(input.entityId ?? null, 'entityId'),
      reason,
      before: jsonOrNull(input.before),
      after: jsonOrNull(input.after),
      ip,
      userAgent: clip(input.userAgent !== undefined ? input.userAgent : meta.userAgent, 255),
      requestId: clip(input.requestId !== undefined ? input.requestId : meta.requestId, 64),
    };
  }

  private checkReason(action: string, reason: string | null | undefined, outcome: AuditOutcome): string | null {
    const text = reason == null ? null : cleanText(reason);
    if (text !== null && text.length > REASON_MAX) {
      throw ApiError.validation([{ field: 'reason', message: `reason must be at most ${REASON_MAX} characters` }]);
    }
    if (outcome === 'SUCCESS' && reasonRequired(action)) {
      if (text === null || text.trim().length < REASON_MIN) {
        throw ApiError.validation([{ field: 'reason', message: `A reason is required. Use ${REASON_MIN} to ${REASON_MAX} characters.` }]);
      }
    }
    return text;
  }

  private uuidOrNull(v: string | null | undefined, name: string): string | null {
    if (v == null) return null;
    if (!UUID_RE.test(v)) throw new Error(`audit ${name} is not a UUID: ${v}`);
    return v.toLowerCase();
  }

  /** The exact text PostgreSQL stores for an inet value, so the hash survives the round trip (IPv6 forms). */
  private async normaliseIp(raw: string | null | undefined): Promise<string | null> {
    if (!raw) return null;
    let ip = raw.trim();
    if (ip.startsWith('[') && ip.includes(']')) ip = ip.slice(1, ip.indexOf(']'));
    ip = ip.split('%')[0];
    if (isIP(ip) === 0) return null;
    const rows = await this.prisma.client.$queryRaw<{ ip: string }[]>`SELECT abbrev(${ip}::inet) AS ip`;
    return rows[0].ip;
  }
}

export { ZERO_HASH };
