import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { ClsService } from 'nestjs-cls';

export type ActorType = 'USER' | 'SYSTEM_JOB' | 'IMPORT';

/** Who is acting. Always taken from the verified token or the job runner, never from a request body. */
export interface AuditActor {
  type: ActorType;
  /** Null for SYSTEM_JOB and IMPORT. */
  id: string | null;
  /** Snapshot shown in the audit screen (not hashed, so anonymisation does not break the chain). */
  name: string;
  /** Job key for SYSTEM_JOB, import source (`seed`, `csv-assets`) for IMPORT. */
  jobName?: string | null;
  /** Refresh token family id of the login (FR-AUD-019). */
  sessionId?: string | null;
  /** Delegator or walk-up beneficiary (FR-AUD-014). */
  onBehalfOfId?: string | null;
}

export const ANONYMOUS_ACTOR: AuditActor = { type: 'USER', id: null, name: 'anonymous' };

export interface RequestMeta {
  requestId: string | null;
  correlationId: string;
  ip: string | null;
  userAgent: string | null;
}

const K = { actor: 'ctx.actor', meta: 'ctx.meta' } as const;

/** Typed view of the CLS store: actor and request metadata of the current action. */
@Injectable()
export class RequestContext {
  constructor(private readonly cls: ClsService) {}

  setActor(actor: AuditActor): void {
    if (this.cls.isActive()) this.cls.set(K.actor, actor);
  }

  get actor(): AuditActor | undefined {
    return this.cls.isActive() ? this.cls.get<AuditActor | undefined>(K.actor) : undefined;
  }

  setMeta(meta: Partial<RequestMeta>): void {
    if (!this.cls.isActive()) return;
    this.cls.set(K.meta, { ...this.meta, ...meta });
  }

  get meta(): RequestMeta {
    const m = this.cls.isActive() ? this.cls.get<RequestMeta | undefined>(K.meta) : undefined;
    return m ?? { requestId: null, correlationId: randomUUID(), ip: null, userAgent: null };
  }

  /** Starts a new business action: rows written afterwards share a fresh correlation id (FR-AUD-016). */
  newCorrelation(): string {
    const correlationId = randomUUID();
    this.setMeta({ correlationId });
    return correlationId;
  }
}

const REQUEST_ID_RE = /^[A-Za-z0-9._-]{8,64}$/;

/** Builds the per request metadata. Used by the ClsModule middleware setup (see AppModule). */
export function requestMetaFromHttp(req: { headers: Record<string, unknown>; ip?: string }): RequestMeta {
  const incoming = req.headers['x-request-id'];
  const requestId = typeof incoming === 'string' && REQUEST_ID_RE.test(incoming) ? incoming : randomUUID();
  const ua = req.headers['user-agent'];
  return {
    requestId,
    correlationId: randomUUID(),
    ip: req.ip ?? null,
    userAgent: typeof ua === 'string' ? ua.slice(0, 255) : null,
  };
}
