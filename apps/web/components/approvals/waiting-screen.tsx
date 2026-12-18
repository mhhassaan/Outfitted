'use client';

import { Badge, EmptyState, ErrorState, PageHeader } from '@/components/ui';
import { ScreenSkeleton } from '@/components/workflow/shared';
import { plural } from '@/lib/utils';
import { WaitingGroupCard, useWaiting } from './waiting-block';

/** SCR-97: what needs the signed-in user's action (GET /me/waiting). */
export function WaitingScreen() {
  const q = useWaiting();
  const groups = (q.data?.groups ?? []).filter((g) => g.count > 0);
  return (
    <>
      <PageHeader
        title="Waiting for me"
        description="Approvals to decide, requests to fulfil and other things that need you."
        actions={q.data && q.data.overdueCount > 0 ? <Badge tone="warning">{plural(q.data.overdueCount, 'item')} overdue</Badge> : undefined}
      />
      {q.isLoading ? (
        <ScreenSkeleton />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : groups.length === 0 ? (
        <EmptyState title="Nothing is waiting for you" description="You are all caught up." />
      ) : (
        <div className="grid max-w-3xl gap-4">
          {groups.map((g) => (
            <WaitingGroupCard key={g.key} group={g} />
          ))}
        </div>
      )}
    </>
  );
}
