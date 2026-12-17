import { Inject, Injectable } from '@nestjs/common';
import { APP_CONFIG, AppConfig } from '../config';
import { PrismaService } from '../prisma/prisma.service';
import { HashedAuditFields, ZERO_HASH, computeRowHash } from './audit-hash';

export type ChainBreakKind =
  /** A sequence number is missing: a row was deleted (reported at the missing sequence). */
  | 'MISSING'
  /** prev_hash does not equal the row_hash of the previous row (or of the anchor / 64 zeros at the start). */
  | 'PREV_HASH'
  /** The stored row_hash differs from the recomputed one: the row was edited or forged. */
  | 'ROW_HASH'
  /** The head table does not match the last row (forged or removed tail, or a stale head). */
  | 'HEAD'
  /** The stored chain no longer contains the head exported earlier (rewind), FR-AUD-037. */
  | 'EXPORTED_HEAD';

export interface ChainBreak {
  sequence: string;
  kind: ChainBreakKind;
  message: string;
}

export interface ChainVerification {
  ok: boolean;
  /** `AUDIT_CHAIN_BROKEN` when ok is false (FR-AUD-021). */
  code: 'AUDIT_CHAIN_BROKEN' | null;
  checked: number;
  firstSequence: string | null;
  lastSequence: string | null;
  anchorSequence: string | null;
  headSequence: string;
  headHash: string;
  /** Sequence of the first break, the one an operator investigates first. */
  firstBreakSequence: string | null;
  breaks: ChainBreak[];
  /** True when the report stopped collecting after `maxBreaks`. */
  truncated: boolean;
  startedAt: string;
  finishedAt: string;
}

export interface VerifyOptions {
  /** Rows per batch (SRS: 10,000). */
  batchSize?: number;
  /** Stop collecting after this many breaks. */
  maxBreaks?: number;
  /** Head exported to a place the DBA cannot write; the stored chain must still contain it (FR-AUD-037). */
  expectedHead?: { sequence: string | bigint; rowHash: string };
}

interface RawRow {
  sequence: bigint;
  created_at: string;
  actor_type: string;
  actor_id: string | null;
  job_name: string | null;
  on_behalf_of_id: string | null;
  session_id: string | null;
  correlation_id: string;
  action: string;
  outcome: string;
  entity_type: string;
  entity_id: string | null;
  reason: string | null;
  before: unknown;
  after: unknown;
  ip: string | null;
  user_agent: string | null;
  request_id: string | null;
  prev_hash: string;
  row_hash: string;
}

/**
 * Recomputes the audit chain (SRS 4.6.11 Verification, FR-AUD-021). Streams rows in sequence order in
 * batches (keyset pagination, so no cursor or long transaction is held), recomputes every row_hash with the
 * same canonical function and key, and checks links, gaps, the purge anchor and the head.
 */
@Injectable()
export class AuditVerifier {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async verifyChain(opts: VerifyOptions = {}): Promise<ChainVerification> {
    const batchSize = opts.batchSize ?? 10_000;
    const maxBreaks = opts.maxBreaks ?? 100;
    const startedAt = new Date().toISOString();
    const db = this.prisma.client;
    const breaks: ChainBreak[] = [];
    let truncated = false;
    const addBreak = (sequence: bigint, kind: ChainBreakKind, message: string) => {
      if (breaks.length >= maxBreaks) {
        truncated = true;
        return;
      }
      breaks.push({ sequence: sequence.toString(), kind, message });
    };

    const anchors = await db.$queryRaw<{ sequence: bigint; row_hash: string }[]>`
      SELECT sequence, row_hash FROM audit_chain_anchor ORDER BY sequence DESC LIMIT 1`;
    const anchor = anchors[0] ?? null;

    let expectedSeq = anchor ? anchor.sequence + 1n : 1n;
    let expectedPrev = anchor ? anchor.row_hash : ZERO_HASH;
    let cursor = anchor ? anchor.sequence : 0n;
    let checked = 0;
    let first: bigint | null = null;
    let last: bigint | null = null;
    let lastHash: string | null = null;

    const readHead = async () => {
      const h = await db.$queryRaw<{ last_sequence: bigint; last_hash: string }[]>`
        SELECT last_sequence, last_hash FROM audit_chain_head WHERE id`;
      return h[0];
    };

    let head = await readHead();
    for (;;) {
      const rows = await db.$queryRaw<RawRow[]>`
        SELECT sequence,
               to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS created_at,
               actor_type::text AS actor_type, actor_id::text AS actor_id, job_name,
               on_behalf_of_id::text AS on_behalf_of_id, session_id, correlation_id::text AS correlation_id,
               action, outcome::text AS outcome, entity_type, entity_id::text AS entity_id, reason,
               "before", "after", abbrev(ip) AS ip, user_agent, request_id, prev_hash, row_hash
        FROM audit_logs WHERE sequence > ${cursor} ORDER BY sequence LIMIT ${batchSize}`;
      for (const r of rows) {
        const seq = r.sequence;
        first ??= seq;
        let gap = false;
        if (seq !== expectedSeq) {
          gap = true;
          if (seq > expectedSeq) {
            addBreak(expectedSeq, 'MISSING', `sequence ${expectedSeq} to ${seq - 1n} missing: a row was removed`);
          } else {
            addBreak(seq, 'MISSING', `sequence ${seq} is out of order (expected ${expectedSeq})`);
          }
        }
        if (!gap && r.prev_hash !== expectedPrev) {
          addBreak(seq, 'PREV_HASH', `prev_hash does not match the previous row_hash at sequence ${seq}`);
        }
        const fields: HashedAuditFields = {
          sequence: seq.toString(),
          createdAt: r.created_at,
          actorType: r.actor_type,
          actorId: r.actor_id,
          jobName: r.job_name,
          onBehalfOfId: r.on_behalf_of_id,
          sessionId: r.session_id,
          correlationId: r.correlation_id,
          action: r.action,
          outcome: r.outcome,
          entityType: r.entity_type,
          entityId: r.entity_id,
          reason: r.reason,
          before: r.before,
          after: r.after,
          ip: r.ip,
          userAgent: r.user_agent,
          requestId: r.request_id,
        };
        const recomputed = computeRowHash(this.config.auditHmacKey, r.prev_hash, fields);
        if (recomputed !== r.row_hash) {
          addBreak(seq, 'ROW_HASH', `row_hash at sequence ${seq} does not match its content: the row was edited or forged`);
        }
        expectedSeq = seq + 1n;
        expectedPrev = r.row_hash;
        cursor = seq;
        last = seq;
        lastHash = r.row_hash;
        checked++;
      }
      if (rows.length === batchSize) continue;
      // Reached the end: compare with the head. Rows committed meanwhile advance both, so loop until stable.
      head = await readHead();
      if (last === null ? head.last_sequence > cursor : head.last_sequence > last) {
        const more = await db.$queryRaw<{ n: bigint }[]>`SELECT count(*)::bigint AS n FROM audit_logs WHERE sequence > ${cursor}`;
        if (more[0].n > 0n) continue;
      }
      break;
    }

    // The head must equal the last row.
    if (last === null) {
      if (head.last_sequence !== (anchor?.sequence ?? 0n)) {
        addBreak(head.last_sequence, 'HEAD', `the chain head says sequence ${head.last_sequence} but audit_logs has no rows`);
      }
    } else if (head.last_sequence !== last) {
      addBreak(
        last > head.last_sequence ? last : head.last_sequence,
        'HEAD',
        `the chain head is at sequence ${head.last_sequence} but the last row is ${last}`,
      );
    } else if (head.last_hash !== lastHash) {
      addBreak(last, 'HEAD', `the chain head hash differs from row_hash of the last row (${last})`);
    }

    if (opts.expectedHead) {
      const seq = BigInt(opts.expectedHead.sequence);
      const row = await db.$queryRaw<{ row_hash: string }[]>`SELECT row_hash FROM audit_logs WHERE sequence = ${seq}`;
      const isAnchor = anchor && anchor.sequence === seq && anchor.row_hash === opts.expectedHead.rowHash;
      if (!isAnchor && (row.length === 0 || row[0].row_hash !== opts.expectedHead.rowHash)) {
        addBreak(seq, 'EXPORTED_HEAD', `the head exported at sequence ${seq} is missing or changed in the stored chain`);
      }
    }

    breaks.sort((a, b) => (BigInt(a.sequence) < BigInt(b.sequence) ? -1 : BigInt(a.sequence) > BigInt(b.sequence) ? 1 : 0));
    return {
      ok: breaks.length === 0,
      code: breaks.length === 0 ? null : 'AUDIT_CHAIN_BROKEN',
      checked,
      firstSequence: first?.toString() ?? null,
      lastSequence: last?.toString() ?? null,
      anchorSequence: anchor?.sequence.toString() ?? null,
      headSequence: head.last_sequence.toString(),
      headHash: head.last_hash,
      firstBreakSequence: breaks[0]?.sequence ?? null,
      breaks,
      truncated,
      startedAt,
      finishedAt: new Date().toISOString(),
    };
  }
}
