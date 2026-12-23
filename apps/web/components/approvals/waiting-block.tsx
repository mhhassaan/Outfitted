'use client';

import { useQuery } from '@tanstack/react-query';
import { CalendarClock, Check, ClipboardCheck, FileClock, Inbox, KeyRound, Package, PenLine, Undo2, type LucideIcon } from 'lucide-react';
import { useState } from 'react';
import Link from 'next/link';
import { Badge, Card, CardBody, CardHeader, CardTitle, ErrorState, LinkButton, Skeleton } from '@/components/ui';
import { waitingApi, type WaitingGroup, type WaitingItem } from '@/lib/api/requests';
import { cn, plural } from '@/lib/utils';

export function useWaiting() {
  // Live: refetch on focus and every minute while the tab is open (FR-NTF-021).
  return useQuery({ queryKey: ['waiting'], queryFn: waitingApi.get, refetchOnWindowFocus: true, refetchInterval: 60_000 });
}

function ageText(i: WaitingItem): string | null {
  if (i.ageDays === null) return null;
  return i.ageDays === 0 ? 'Today' : plural(i.ageDays, 'day');
}

function Row({ item }: { item: WaitingItem }) {
  const age = ageText(item);
  return (
    <li className={cn('flex items-center gap-3 px-4 py-2.5 text-[13px]', item.overdue && 'bg-warning-bg/40')} data-overdue={item.overdue || undefined}>
      <div className="min-w-0 flex-1">
        {item.href ? (
          <Link href={item.href} className="font-medium text-accent hover:underline">
            {item.label}
          </Link>
        ) : (
          <span className="font-medium">{item.label}</span>
        )}
        {item.detail && <p className="truncate text-xs text-fg-muted">{item.detail}</p>}
      </div>
      {item.escalated ? <Badge tone="warning">Escalated</Badge> : item.overdue ? <Badge tone="warning">{item.ageDays === null ? 'Due soon' : 'Overdue'}</Badge> : null}
      {age && <span className="w-14 shrink-0 text-right text-xs text-fg-muted tnum">{age}</span>}
    </li>
  );
}

export function WaitingGroupCard({ group, limit }: { group: WaitingGroup; limit?: number }) {
  const shown = limit ? group.items.slice(0, limit) : group.items;
  return (
    <Card>
      <CardHeader>
        <CardTitle>{group.title}</CardTitle>
        <Badge>{plural(group.count, 'item')}</Badge>
      </CardHeader>
      <CardBody className="p-0">
        <ul className="divide-y divide-border">
          {shown.map((i) => (
            <Row key={`${group.key}-${i.id}`} item={i} />
          ))}
        </ul>
        {group.count > shown.length && (
          <p className="border-t border-border px-4 py-2 text-xs text-fg-muted">
            {group.count - shown.length} more.{' '}
            <Link href="/waiting" className="text-accent hover:underline">
              Open the full list
            </Link>
          </p>
        )}
      </CardBody>
    </Card>
  );
}

const GROUP_LOOK: Record<string, { icon: LucideIcon; open: string }> = {
  approvals: { icon: ClipboardCheck, open: 'Open approval' },
  fulfilments: { icon: Package, open: 'Open request' },
  acknowledgements: { icon: Check, open: 'Open item' },
  clearances: { icon: PenLine, open: 'Open clearance' },
  reservationOffers: { icon: CalendarClock, open: 'Open offer' },
  reclaimNotices: { icon: KeyRound, open: 'Open notice' },
  vendorReturns: { icon: Undo2, open: 'Open return' },
  contractsEnding: { icon: FileClock, open: 'Open contract' },
};
const FALLBACK_LOOK = { icon: Inbox, open: 'Open item' };

/** Every list shows this many slots, filled or not, so the panel never changes height (UI rule: stable layout). */
const SLOTS = 4;
const ROW_H = 52;

function WaitingRow({ item, openLabel, Icon }: { item: WaitingItem; openLabel: string; Icon: LucideIcon }) {
  const age = ageText(item);
  const flagged = item.overdue || item.escalated;
  return (
    <li className="flex items-center gap-3 border-b border-border px-4 text-[13px]" style={{ height: ROW_H }} data-overdue={item.overdue || undefined}>
      <span
        className={cn(
          'flex size-7 shrink-0 items-center justify-center rounded-control border',
          flagged ? 'border-warning-border bg-warning-bg text-warning-fg' : 'border-border bg-surface-2 text-fg-muted',
        )}
      >
        <Icon className="size-4" aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">{item.label}</p>
        {item.detail && <p className="truncate text-xs text-fg-muted">{item.detail}</p>}
      </div>
      {item.escalated ? <Badge tone="warning">Escalated</Badge> : item.overdue ? <Badge tone="warning">{item.ageDays === null ? 'Due soon' : 'Overdue'}</Badge> : null}
      <span className="w-14 shrink-0 text-right text-xs text-fg-muted tnum">{age}</span>
      <span className="flex w-28 shrink-0 justify-end">
        {item.href && (
          <LinkButton href={item.href} size="sm" className="whitespace-nowrap">
            {openLabel}
          </LinkButton>
        )}
      </span>
    </li>
  );
}

/**
 * "Waiting for me" (FR-NTF-021, UI-022): the first block of every dashboard. What needs the signed-in user's action,
 * computed live by GET /me/waiting, oldest first, with a highlight once an item passed the escalation threshold.
 * One tile per source with its count. The tiles pick which list shows below; the panel keeps one fixed height.
 */
export function WaitingBlock({ className }: { limit?: number; className?: string }) {
  const q = useWaiting();
  const groups = (q.data?.groups ?? []).filter((g) => g.count > 0);
  const [picked, setPicked] = useState<string | null>(null);
  const active = groups.find((g) => g.key === picked) ?? groups.find((g) => g.items.some((i) => i.overdue)) ?? groups[0];
  const look = (active && GROUP_LOOK[active.key]) || FALLBACK_LOOK;
  const shown = active ? active.items.slice(0, SLOTS) : [];
  return (
    <section aria-label="Waiting for me" className={cn('mb-4', className)} data-testid="waiting-block">
      <Card className="flex h-[420px] flex-col overflow-hidden">
        <CardHeader className="h-14 shrink-0">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex size-7 shrink-0 items-center justify-center rounded-control bg-accent-soft text-accent">
              <Inbox className="size-4" aria-hidden />
            </span>
            <CardTitle className="truncate">Waiting for me</CardTitle>
          </div>
          <div className="flex items-center gap-2">
            {q.data && q.data.total > 0 && <Badge tone="info">{plural(q.data.total, 'item')}</Badge>}
            {q.data && q.data.overdueCount > 0 && <Badge tone="warning">{q.data.overdueCount} overdue</Badge>}
            <LinkButton href="/waiting" size="sm">
              Open waiting list
            </LinkButton>
          </div>
        </CardHeader>
        {q.isLoading ? (
          <div className="p-4">
            <Skeleton className="h-16 w-full" />
          </div>
        ) : q.isError ? (
          <div className="p-4">
            <ErrorState error={q.error} onRetry={() => void q.refetch()} />
          </div>
        ) : !active ? (
          <p className="flex flex-1 items-center justify-center p-4 text-[13px] text-fg-muted">Nothing is waiting for you. You are all caught up.</p>
        ) : (
          <>
            <div role="tablist" aria-label="Waiting sources" className="flex h-24 shrink-0 gap-2 overflow-x-auto px-4 py-3">
              {groups.map((g) => {
                const on = g.key === active.key;
                const overdue = g.items.filter((i) => i.overdue).length;
                return (
                  <button
                    key={g.key}
                    type="button"
                    role="tab"
                    aria-selected={on}
                    onClick={() => setPicked(g.key)}
                    className={cn(
                      'flex h-full w-[calc((100%-1rem)/3)] min-w-44 shrink-0 flex-col justify-between rounded-lg border px-3 py-2 text-left transition-[background-color,border-color,transform] duration-150 ease-out active:scale-[0.97]',
                      on ? 'border-accent bg-accent-soft ring-1 ring-inset ring-accent' : 'border-border bg-surface hover:bg-surface-2',
                    )}
                  >
                    <span className="flex h-5 items-center justify-between gap-2 text-xs text-fg-muted">
                      <span className="truncate">{g.title}</span>
                      {overdue > 0 && <Badge tone="warning">{overdue} overdue</Badge>}
                    </span>
                    <span className="text-[22px] font-semibold leading-none tracking-tight tnum">{g.count}</span>
                  </button>
                );
              })}
            </div>
            <ul role="tabpanel" className="shrink-0 border-t border-border" style={{ height: SLOTS * ROW_H + 1 }}>
              {shown.map((i) => (
                <WaitingRow key={`${active.key}-${i.id}`} item={i} openLabel={look.open} Icon={look.icon} />
              ))}
            </ul>
            <div className="mt-auto flex h-10 shrink-0 items-center justify-between border-t border-border bg-surface-2 px-4 text-xs text-fg-muted">
              <span className="truncate">
                Showing {shown.length} of {active.count} {active.title.toLowerCase()}. Oldest first.
              </span>
            </div>
          </>
        )}
      </Card>
    </section>
  );
}
