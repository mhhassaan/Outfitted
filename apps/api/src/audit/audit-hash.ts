import { createHmac } from 'node:crypto';

/** The fields of a row that the hash covers, exactly as stored (SRS 4.6.11). `actorName` is left out on purpose. */
export interface HashedAuditFields {
  /** Decimal string. */
  sequence: string;
  /** ISO 8601 UTC with exactly 3 decimals. */
  createdAt: string;
  actorType: string;
  actorId: string | null;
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
  ip: string | null;
  userAgent: string | null;
  requestId: string | null;
}

export const ZERO_HASH = '0'.repeat(64);

/** JSON with keys sorted at every level; nulls are written as null, undefined as null. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(sortKeys(value));
}

function sortKeys(v: unknown): unknown {
  if (v === undefined) return null;
  if (v === null || typeof v !== 'object') return v;
  if (Array.isArray(v)) return v.map(sortKeys);
  const o = v as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(o).sort()) out[k] = sortKeys(o[k]);
  return out;
}

export function canonicalAuditContent(f: HashedAuditFields): string {
  return canonicalJson({
    sequence: f.sequence,
    createdAt: f.createdAt,
    actorType: f.actorType,
    actorId: f.actorId,
    jobName: f.jobName,
    onBehalfOfId: f.onBehalfOfId,
    sessionId: f.sessionId,
    correlationId: f.correlationId,
    action: f.action,
    outcome: f.outcome,
    entityType: f.entityType,
    entityId: f.entityId,
    reason: f.reason,
    before: f.before ?? null,
    after: f.after ?? null,
    ip: f.ip,
    userAgent: f.userAgent,
    requestId: f.requestId,
  });
}

/** rowHash = hex(HMAC-SHA-256(AUDIT_HMAC_KEY, prevHash || canonical)). */
export function computeRowHash(key: string, prevHash: string, fields: HashedAuditFields): string {
  return createHmac('sha256', key)
    .update(prevHash + canonicalAuditContent(fields))
    .digest('hex');
}
