'use client';

import { EmptyState, ErrorState, PageHeader } from '@/components/ui';
import { ScreenSkeleton } from '@/components/workflow/shared';
import { WaitingBlock, useWaiting } from './waiting-block';

/** SCR-97: what needs the signed-in user's action (GET /me/waiting). */
export function WaitingScreen() {
  const q = useWaiting();
  const groups = (q.data?.groups ?? []).filter((g) => g.count > 0);
  return (
    <>
      <PageHeader title="Waiting for me" />
      {q.isLoading ? (
        <ScreenSkeleton />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : groups.length === 0 ? (
        <EmptyState title="Nothing is waiting for you" description="You are all caught up." />
      ) : (
        <WaitingBlock slots={8} standalone />
      )}
    </>
  );
}
