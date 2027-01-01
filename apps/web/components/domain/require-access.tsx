'use client';

import type { ReactNode } from 'react';
import { NoAccess, PageHeader } from '@/components/ui';
import { ScreenSkeleton } from '@/components/workflow/shared';
import { can, useSession } from '@/lib/session';

/**
 * Checks the permission before the screen mounts, so a user without it sees the plain denied message
 * and the screen never sends the request that would answer 403. The API still decides (UI-004).
 */
export function RequireAccess({ perm, title, children }: { perm: string | string[]; title: string; children: ReactNode }) {
  const { me, isLoading } = useSession();
  if (isLoading) return <ScreenSkeleton />;
  if (!can(me, perm)) {
    return (
      <>
        <PageHeader title={title} />
        <NoAccess />
      </>
    );
  }
  return <>{children}</>;
}
