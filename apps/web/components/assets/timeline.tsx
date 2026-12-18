'use client';

import { useQuery, keepPreviousData } from '@tanstack/react-query';
import { ArrowRightLeft, ClipboardCheck, History, KeyRound, ScrollText, Wrench, Handshake, ExternalLink, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Button, Checkbox, EmptyState, ErrorState, Pagination, Popover, Skeleton, DateText } from '@/components/ui';
import { assetsApi, type TimelineItem } from '@/lib/api/assets';
import { can, useSession } from '@/lib/session';
import { sentenceCase } from '@/lib/utils';

const TYPES: { value: TimelineItem['type']; label: string; icon: LucideIcon }[] = [
  { value: 'history', label: 'Status, holder and location', icon: History },
  { value: 'assignment', label: 'Assignments', icon: KeyRound },
  { value: 'transfer', label: 'Transfers', icon: ArrowRightLeft },
  { value: 'loan', label: 'Loans', icon: Handshake },
  { value: 'ticket', label: 'Tickets', icon: Wrench },
  { value: 'audit', label: 'Audit scans', icon: ClipboardCheck },
];

/** Enum words inside titles ("Status IN_STOCK to ASSIGNED") read as sentence case (UI-012). */
function prettyTitle(title: string): string {
  return title.replace(/\b[A-Z]{2,}(?:_[A-Z]+)+\b|\b(?:ASSIGNED|ORDERED|LOST|RETIRED|DISPOSED|NEW|GOOD|FAIR|DAMAGED|OPEN|RETURNED|VOIDED)\b/g, (m) => sentenceCase(m).toLowerCase());
}

/** The combined history of one asset, newest first (SCR-16c, UI-017), with a link to the audit entry for before and after. */
export function AssetTimeline({ assetId, lockedTypes }: { assetId: string; lockedTypes?: TimelineItem['type'][] }) {
  const { me } = useSession();
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [picked, setTypes] = useState<string[]>([]);
  const types = lockedTypes ?? picked;
  const q = useQuery({
    queryKey: ['assets', 'history', assetId, page, pageSize, types],
    queryFn: () => assetsApi.history(assetId, { page, pageSize, 'filter[type]': types }),
    placeholderData: keepPreviousData,
  });
  const canAudit = can(me, ['audit.read', 'audit.read.financial']);
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        {!lockedTypes && (
          <Popover
            className="w-64"
            trigger={
              <Button size="md">
                Event types
                {types.length > 0 && <span className="tnum rounded-full bg-accent px-1.5 text-[11px] text-accent-fg">{types.length}</span>}
              </Button>
            }
          >
            <fieldset className="flex flex-col gap-2">
              <legend className="sr-only">Event types</legend>
              {TYPES.map((t) => (
                <Checkbox
                  key={t.value}
                  label={t.label}
                  checked={types.includes(t.value)}
                  onCheckedChange={(on) => {
                    setPage(1);
                    setTypes(on ? [...types, t.value] : types.filter((x) => x !== t.value));
                  }}
                />
              ))}
            </fieldset>
          </Popover>
        )}
        {canAudit && (
          <Link href={`/audit/entities/ASSET/${assetId}`} className="inline-flex items-center gap-1 text-[13px] text-accent hover:underline">
            Full audit trail with before and after <ExternalLink className="size-3" aria-hidden />
          </Link>
        )}
      </div>
      {q.isPending ? (
        <div className="space-y-3">
          {Array.from({ length: 5 }, (_, i) => (
            <Skeleton key={i} className="h-12 w-full" />
          ))}
        </div>
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : q.data.items.length === 0 ? (
        <EmptyState
          title={lockedTypes ? 'No tickets' : 'No events'}
          description={lockedTypes ? 'No fault or repair tickets were opened for this asset.' : types.length ? 'Nothing of that type happened yet.' : 'Nothing has happened to this asset yet.'}
        />
      ) : (
        <ol className={q.isPlaceholderData ? 'opacity-60' : undefined} aria-label="History, newest first">
          {q.data.items.map((it, i) => {
            const Icon = TYPES.find((t) => t.value === it.type)?.icon ?? ScrollText;
            const isUpdate = it.type === 'history' && it.data.eventType !== 'CREATED';
            return (
              <li key={`${it.at}-${i}`} className="relative flex gap-3 pb-4 last:pb-0">
                <span className="absolute top-7 bottom-0 left-[13px] w-px bg-border last:hidden" aria-hidden />
                <span className="z-[1] flex size-7 shrink-0 items-center justify-center rounded-full border border-border bg-surface text-fg-muted">
                  <Icon className="size-3.5" aria-hidden />
                </span>
                <div className="min-w-0 flex-1 text-[13px]">
                  <p className="break-words font-medium">{prettyTitle(it.title)}</p>
                  <p className="text-xs text-fg-muted">
                    {it.actor ?? 'System'} · <DateText value={it.at} withTime />
                    {canAudit && isUpdate && (
                      <>
                        {' · '}
                        <Link href={`/audit/entities/ASSET/${assetId}`} className="text-accent hover:underline">
                          Before and after
                        </Link>
                      </>
                    )}
                  </p>
                  {it.reason && <p className="mt-0.5 max-w-[65ch] break-words text-fg-muted">{it.reason}</p>}
                </div>
              </li>
            );
          })}
        </ol>
      )}
      {q.data && q.data.total > 0 && <Pagination page={page} pageSize={pageSize} total={q.data.total} onPageChange={setPage} onPageSizeChange={(s) => (setPageSize(s), setPage(1))} />}
    </div>
  );
}
