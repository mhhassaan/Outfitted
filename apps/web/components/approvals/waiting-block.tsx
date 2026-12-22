'use client';

import { useQuery } from '@tanstack/react-query';
import { Inbox } from 'lucide-react';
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

/**
 * "Waiting for me" (FR-NTF-021, UI-022): the first block of every dashboard. What needs the signed-in user's action,
 * computed live by GET /me/waiting, oldest first, with a highlight once an item passed the escalation threshold.
 */
export function WaitingBlock({ limit = 3, className }: { limit?: number; className?: string }) {
  const q = useWaiting();
  const groups = (q.data?.groups ?? []).filter((g) => g.count > 0);
  return (
    <section aria-label="Waiting for me" className={cn('mb-4', className)} data-testid="waiting-block">
      <Card className="flex h-full flex-col overflow-hidden">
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
        <CardBody className={cn('flex-1', groups.length ? 'p-0' : undefined)}>
          {q.isLoading ? (
            <Skeleton className="h-16 w-full" />
          ) : q.isError ? (
            <ErrorState error={q.error} onRetry={() => void q.refetch()} />
          ) : groups.length === 0 ? (
            <p className="text-[13px] text-fg-muted">Nothing is waiting for you. You are all caught up.</p>
          ) : (
            <div className="divide-y divide-border">
              {groups.map((g) => (
                <div key={g.key}>
                  <div className="flex items-center justify-between bg-surface-2 px-4 py-1.5 text-xs font-medium text-fg-muted">
                    <span>{g.title}</span>
                    <span className="tnum">{g.count}</span>
                  </div>
                  <ul className="divide-y divide-border">
                    {g.items.slice(0, limit).map((i) => (
                      <Row key={`${g.key}-${i.id}`} item={i} />
                    ))}
                  </ul>
                  {g.count > limit && (
                    <p className="px-4 py-1.5 text-xs text-fg-muted">
                      {g.count - limit} more in{' '}
                      <Link href="/waiting" className="text-accent hover:underline">
                        the full list
                      </Link>
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </CardBody>
      </Card>
    </section>
  );
}
