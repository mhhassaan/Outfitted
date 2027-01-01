'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MetaLine } from '@/components/ui/meta-line';
import { CalendarClock, Check, ClipboardCheck, FileClock, Inbox, KeyRound, Package, PenLine, SearchCheck, Undo2, type LucideIcon } from 'lucide-react';
import { useState } from 'react';
import { Badge, Button, Card, CardHeader, CardTitle, ErrorState, LinkButton, Skeleton, notify } from '@/components/ui';
import { updateNotifications } from '@/lib/api/notifications';
import { waitingApi, type WaitingItem } from '@/lib/api/requests';
import { cn, plural } from '@/lib/utils';

export function useWaiting() {
  // Live: refetch on focus and every minute while the tab is open (FR-NTF-021).
  return useQuery({ queryKey: ['waiting'], queryFn: waitingApi.get, refetchOnWindowFocus: true, refetchInterval: 60_000 });
}

function ageText(i: WaitingItem): string | null {
  if (i.ageDays === null) return null;
  return i.ageDays === 0 ? 'Today' : plural(i.ageDays, 'day');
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
  lossReviews: { icon: SearchCheck, open: 'Open employee' },
};
const FALLBACK_LOOK = { icon: Inbox, open: 'Open item' };

/** Every list shows this many slots, filled or not, so the panel never changes height (UI rule: stable layout). */
const SLOTS = 4;
const ROW_H = 52;

/** HR marks a repeat-loss review as done. The API item id is the notice id, so reading the notice completes the item. */
function ReviewedButton({ id }: { id: string }) {
  const client = useQueryClient();
  const done = useMutation({
    mutationFn: () => updateNotifications({ id, action: 'read' }),
    onSuccess: async () => {
      notify.success('Loss review marked as done.');
      await Promise.all([client.invalidateQueries({ queryKey: ['waiting'] }), client.invalidateQueries({ queryKey: ['notifications'] })]);
    },
    onError: (error) => notify.error(error, 'Could not mark the review as done'),
  });
  return (
    <Button size="sm" variant="secondary" className="whitespace-nowrap" disabled={done.isPending} onClick={() => done.mutate()}>
      Mark reviewed
    </Button>
  );
}

function WaitingRow({ item, openLabel, Icon, reviewable = false }: { item: WaitingItem; openLabel: string; Icon: LucideIcon; reviewable?: boolean }) {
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
        {item.detail && <MetaLine text={item.detail} />}
      </div>
      {item.escalated ? <Badge tone="warning">Escalated</Badge> : item.overdue ? <Badge tone="warning">{item.ageDays === null ? 'Due soon' : 'Overdue'}</Badge> : null}
      <span className="w-16 shrink-0 whitespace-nowrap text-right text-xs text-fg-muted tnum">{age}</span>
      <span className={cn('ml-1 flex shrink-0 justify-end gap-2', reviewable ? 'w-64' : 'w-36')}>
        {reviewable && <ReviewedButton id={item.id} />}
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
export function WaitingBlock({ className, slots = SLOTS, standalone = false }: { limit?: number; className?: string; slots?: number; standalone?: boolean }) {
  const q = useWaiting();
  const groups = (q.data?.groups ?? []).filter((g) => g.count > 0);
  const [picked, setPicked] = useState<string | null>(null);
  const active = groups.find((g) => g.key === picked) ?? groups.find((g) => g.items.some((i) => i.overdue)) ?? groups[0];
  const look = (active && GROUP_LOOK[active.key]) || FALLBACK_LOOK;
  const shown = active ? active.items.slice(0, slots) : [];
  return (
    <section aria-label="Waiting for me" className={cn('mb-4 h-full', className)} data-testid="waiting-block">
      <Card className="flex h-full flex-col overflow-hidden" style={{ minHeight: 56 + 96 + slots * ROW_H + 1 + 40 + 2 }}>
        <CardHeader className="h-14 shrink-0">
          {!standalone && (
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="flex size-7 shrink-0 items-center justify-center rounded-control bg-accent-soft text-accent">
                <Inbox className="size-4" aria-hidden />
              </span>
              <CardTitle className="truncate">Waiting for me</CardTitle>
            </div>
          )}
          <div className={cn('flex items-center gap-2', standalone && 'flex-1')}>
            {q.data && q.data.total > 0 && <Badge tone="info">{plural(q.data.total, 'item')}</Badge>}
            {q.data && q.data.overdueCount > 0 && <Badge tone="warning">{q.data.overdueCount} overdue</Badge>}
            {!standalone && (
              <LinkButton href="/waiting" size="sm">
                Open waiting list
              </LinkButton>
            )}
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
            <ul role="tabpanel" className="flex-1 border-t border-border" style={{ minHeight: slots * ROW_H + 1 }}>
              {shown.map((i) => (
                <WaitingRow key={`${active.key}-${i.id}`} item={i} openLabel={look.open} Icon={look.icon} reviewable={active.key === 'lossReviews'} />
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
