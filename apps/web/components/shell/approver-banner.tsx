'use client';

import Link from 'next/link';
import { AlertTriangle } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { waitingApi } from '@/lib/api/requests';
import { useCan } from '@/lib/session';
import { plural } from '@/lib/utils';

/**
 * FR-NTF-022: while an approver holds a step older than the escalation threshold, every page shows a banner, unless the
 * Setting ntf.showBanner is off. The count comes from GET /me/waiting/banner, so it never shows to people who decide nothing.
 */
export function ApproverBanner() {
  const canApprove = useCan('requests.approve');
  // Light call, and only for people who can approve. The full list is fetched by the screens that show it.
  const q = useQuery({ queryKey: ['waiting', 'banner'], queryFn: waitingApi.banner, enabled: canApprove, staleTime: 60_000, refetchInterval: 120_000 });
  if (!canApprove || !q.data || !q.data.showBanner || q.data.overdueApprovals < 1) return null;
  return (
    <div role="status" data-testid="approver-banner" className="flex items-center gap-2 border-b border-warning-border bg-warning-bg px-4 py-2 text-[13px] text-warning-fg">
      <AlertTriangle className="size-4 shrink-0" aria-hidden />
      <span>
        {plural(q.data.overdueApprovals, 'approval')} waiting for you longer than {plural(q.data.escalationDays, 'working day')}. They escalate soon.
      </span>
      <Link href="/waiting" className="ml-auto font-medium underline">
        Review now
      </Link>
    </div>
  );
}
