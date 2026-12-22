'use client';

import { ChevronRight, Copy, Layers, ShieldAlert } from 'lucide-react';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { Badge, StatusBadge } from '@/components/ui';
import { notify } from '@/components/ui/toaster';
import type { AuditRow } from '@/lib/api/audit';
import { cn, plural, sentenceCase } from '@/lib/utils';
import { JsonDiff } from './diff';
import { actionLabel, formatAuditTime, recordHref, shortId } from './format';

function Meta({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-fg-muted">{label}</dt>
      <dd className="mt-0.5 font-mono text-xs break-all">{children}</dd>
    </div>
  );
}

function CopyId({ value }: { value: string }) {
  return (
    <button
      type="button"
      className="press inline-flex items-center gap-1 hover:text-accent"
      onClick={() => void navigator.clipboard.writeText(value).then(() => notify.info('Copied'))}
      aria-label={`Copy ${value}`}
    >
      {value} <Copy className="size-3 shrink-0" aria-hidden />
    </button>
  );
}

export function ActorText({ r }: { r: AuditRow }) {
  if (r.actorType === 'SYSTEM_JOB')
    return (
      <span>
        System job <span className="font-mono text-xs">{r.jobName}</span>
      </span>
    );
  if (r.actorType === 'IMPORT')
    return (
      <span>
        Import <span className="font-mono text-xs">{r.jobName}</span>
      </span>
    );
  return r.actorId ? (
    <Link href={`/audit/users/${r.actorId}`} className="font-medium hover:text-accent hover:underline">
      {r.actorName}
    </Link>
  ) : (
    <span className="font-medium">{r.actorName}</span>
  );
}

/** One audit row: who, what, when, why, outcome, with the before and after one click away (UI-017). */
export function AuditEntry({ r, showRecord = true, defaultOpen = false }: { r: AuditRow; showRecord?: boolean; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  const denied = r.outcome === 'DENIED';
  const href = recordHref(r.entityType, r.entityId);
  const hasData = r.before != null || r.after != null;
  const panel = `audit-${r.id}`;
  return (
    <li className={cn('border-b border-border last:border-b-0', denied && 'bg-danger-bg/40')}>
      <div className="grid gap-x-4 gap-y-1 px-3 py-2.5 md:grid-cols-[10.5rem_minmax(0,1fr)_auto] md:items-start">
        <time dateTime={r.createdAt} className="tnum text-xs whitespace-nowrap text-fg-muted md:pt-0.5">
          {formatAuditTime(r.createdAt)}
        </time>
        <div className="min-w-0 text-[13px]">
          <p className="break-words">
            <ActorText r={r} /> <span className="text-fg-muted">·</span> <span className="font-medium">{actionLabel(r.action)}</span>
            {showRecord && r.entityId && (
              <>
                {' '}
                <span className="text-fg-muted">on</span>{' '}
                <Link href={`/audit/entities/${r.entityType}/${r.entityId}`} className="font-mono text-xs text-accent hover:underline" title={`History of ${r.entityType} ${r.entityId}`}>
                  {r.entityType} {shortId(r.entityId)}
                </Link>
                {href && (
                  <>
                    {' '}
                    <Link href={href} className="text-xs text-fg-muted underline">
                      open
                    </Link>
                  </>
                )}
              </>
            )}
            {showRecord && !r.entityId && <span className="text-fg-muted"> on {r.entityType}</span>}
          </p>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-fg-muted">
            <code className="font-mono">{r.action}</code>
            {r.onBehalfOfId && (
              <span>
                on behalf of{' '}
                <Link className="underline" href={`/audit/users/${r.onBehalfOfId}`}>
                  {shortId(r.onBehalfOfId)}
                </Link>
              </span>
            )}
            {r.actorType !== 'USER' && <Badge>{sentenceCase(r.actorType)}</Badge>}
          </p>
          {r.reason && (
            <p className="mt-1.5 max-w-[70ch] rounded-control bg-surface-2 px-2.5 py-1.5 text-[13px]">
              <span className="text-xs text-fg-muted">Reason </span>
              {r.reason}
            </p>
          )}
        </div>
        <div className="flex items-center gap-2 md:justify-end">
          <StatusBadge value={r.outcome} label={denied ? 'Denied' : 'Success'} />
          <button
            type="button"
            aria-expanded={open}
            aria-controls={panel}
            onClick={() => setOpen((o) => !o)}
            className="press flex h-7 items-center gap-0.5 rounded-control px-1.5 text-xs text-fg-muted hover:bg-surface-2 hover:text-fg"
          >
            <ChevronRight className={cn('size-3.5 transition-transform duration-150', open && 'rotate-90')} aria-hidden />
            {hasData ? 'Changes' : 'Details'}
          </button>
        </div>
      </div>
      {open && (
        <div id={panel} className="flex flex-col gap-4 border-t border-border bg-surface-2/50 px-3 py-3 md:pl-[11.75rem]">
          {hasData && <JsonDiff before={r.before} after={r.after} />}
          <dl className="grid gap-x-4 gap-y-2 sm:grid-cols-2 xl:grid-cols-3">
            <Meta label="Sequence">{r.sequence}</Meta>
            <Meta label="Time (UTC)">{r.createdAt}</Meta>
            <Meta label="Correlation id (rows of one action)">
              <Link className="text-accent hover:underline" href={`/audit?correlationId=${r.correlationId}`}>
                {r.correlationId}
              </Link>
            </Meta>
            {r.sessionId && (
              <Meta label="Session">
                <Link className="text-accent hover:underline" href={`/audit?sessionId=${encodeURIComponent(r.sessionId)}`}>
                  {r.sessionId}
                </Link>
              </Meta>
            )}
            {r.requestId && (
              <Meta label="Request id">
                <CopyId value={r.requestId} />
              </Meta>
            )}
            {r.ip && <Meta label="IP address">{r.ip}</Meta>}
            {r.userAgent && <Meta label="User agent">{r.userAgent}</Meta>}
            {r.entityId && (
              <Meta label="Record id">
                <CopyId value={r.entityId} />
              </Meta>
            )}
            <Meta label="Row hash">
              <CopyId value={r.rowHash} />
            </Meta>
            <Meta label="Previous hash">{r.prevHash}</Meta>
          </dl>
        </div>
      )}
    </li>
  );
}

interface Group {
  key: string;
  correlationId: string;
  rows: AuditRow[];
}

/** Consecutive rows of one correlation id become one group (FR-AUD-016): one business action, several rows. */
export function groupRows(rows: AuditRow[]): Group[] {
  const out: Group[] = [];
  for (const r of rows) {
    const last = out[out.length - 1];
    if (last && last.correlationId === r.correlationId) last.rows.push(r);
    else out.push({ key: `${r.correlationId}-${r.id}`, correlationId: r.correlationId, rows: [r] });
  }
  return out;
}

export function AuditList({ rows, grouped = false, showRecord = true, label }: { rows: AuditRow[]; grouped?: boolean; showRecord?: boolean; label: string }) {
  if (!grouped) {
    return (
      <ol aria-label={label} className="rounded-card border border-border bg-surface">
        {rows.map((r) => (
          <AuditEntry key={r.id} r={r} showRecord={showRecord} />
        ))}
      </ol>
    );
  }
  return (
    <div aria-label={label} className="flex flex-col gap-3">
      {groupRows(rows).map((g) =>
        g.rows.length === 1 ? (
          <ol key={g.key} className="rounded-card border border-border bg-surface">
            <AuditEntry r={g.rows[0]} showRecord={showRecord} />
          </ol>
        ) : (
          <section key={g.key} className="overflow-hidden rounded-card border border-border bg-surface">
            <header className="flex flex-wrap items-center gap-2 border-b border-border bg-surface-2 px-3 py-1.5 text-xs text-fg-muted">
              <Layers className="size-3.5" aria-hidden />
              <span className="font-medium text-fg">One action, {plural(g.rows.length, 'row')}</span>
              <Link href={`/audit?correlationId=${g.correlationId}`} className="font-mono hover:underline">
                {g.correlationId}
              </Link>
              {g.rows.some((x) => x.outcome === 'DENIED') && (
                <Badge tone="danger" icon={<ShieldAlert className="size-3" aria-hidden />}>
                  Includes a denied attempt
                </Badge>
              )}
            </header>
            <ol>
              {g.rows.map((r) => (
                <AuditEntry key={r.id} r={r} showRecord={showRecord} />
              ))}
            </ol>
          </section>
        ),
      )}
    </div>
  );
}
