'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { Card, CardBody, CardHeader, CardTitle, EmptyState, ErrorState, PageHeader, Badge } from '@/components/ui';
import { ScreenSkeleton } from '@/components/workflow/shared';
import { waitingApi } from '@/lib/api/requests';
import { plural } from '@/lib/utils';

/** SCR-97: what needs the signed-in user's action (GET /me/waiting). */
export function WaitingScreen() {
  const q = useQuery({ queryKey: ['waiting'], queryFn: waitingApi.get, refetchOnWindowFocus: true });
  const groups = (q.data ?? []).filter((g) => g.items.length);
  return (
    <>
      <PageHeader title="Waiting for me" description="Approvals to decide, requests to fulfil and other things that need you." />
      {q.isLoading ? (
        <ScreenSkeleton />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : groups.length === 0 ? (
        <EmptyState title="Nothing is waiting for you" description="You are all caught up." />
      ) : (
        <div className="grid max-w-3xl gap-4">
          {groups.map((g) => (
            <Card key={g.key}>
              <CardHeader>
                <CardTitle>{g.title}</CardTitle>
                <Badge>{plural(g.items.length, 'item')}</Badge>
              </CardHeader>
              <CardBody className="p-0">
                <ul className="divide-y divide-border">
                  {g.items.map((i) => (
                    <li key={`${g.key}-${i.id}-${i.label}`} className="flex items-center gap-3 px-4 py-2.5 text-[13px]">
                      <div className="min-w-0 flex-1">
                        {i.href ? (
                          <Link href={i.href} className="font-medium text-accent hover:underline">
                            {i.label}
                          </Link>
                        ) : (
                          <span className="font-medium">{i.label}</span>
                        )}
                        {i.detail && <p className="truncate text-xs text-fg-muted">{i.detail}</p>}
                      </div>
                      {i.overdue && <Badge tone="warning">Overdue</Badge>}
                      {i.ageDays !== null && <span className="text-xs text-fg-muted tnum">{i.ageDays === 0 ? 'Today' : plural(i.ageDays, 'day')}</span>}
                    </li>
                  ))}
                </ul>
              </CardBody>
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
