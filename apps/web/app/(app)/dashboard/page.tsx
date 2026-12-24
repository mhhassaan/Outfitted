'use client';

import { useQuery } from '@tanstack/react-query';
import { Plus, ScanLine, Wrench } from 'lucide-react';
import Link from 'next/link';
import { WaitingBlock } from '@/components/approvals/waiting-block';
import { DashboardSkeleton } from '@/components/dashboard/dashboard-panels';
import { RoleDashboard } from '@/components/dashboard/role-dashboard';
import { ExecutiveDashboard } from '@/components/dashboard/executive-dashboard';
import { ErrorState, PageHeader } from '@/components/ui';
import { buttonVariants } from '@/components/ui/button';
import { dashboardApi } from '@/lib/api/dashboard';
import { useCan, useSession } from '@/lib/session';

export default function DashboardPage() {
  const { me } = useSession();
  const first = me?.user.name.trim().split(/\s+/)[0];
  const executive = !!me?.roles.some((r) => r.code === 'SUPER_ADMIN');
  const canRequest = useCan('requests.create');
  const canReportFault = useCan('tickets.create');
  const query = useQuery({
    queryKey: ['dashboard', me?.user.id, me?.permissions],
    queryFn: ({ signal }) => dashboardApi.get(signal),
    enabled: !!me,
    staleTime: 60_000,
    refetchInterval: 60_000,
  });
  const content = executive ? (
    query.isError && !query.data ? (
      <ErrorState error={query.error} onRetry={() => void query.refetch()} />
    ) : (
      <ExecutiveDashboard panels={query.data?.panels ?? []} loading={query.isPending} onDecision={() => void query.refetch()} />
    )
  ) : query.isPending ? (
    <DashboardSkeleton />
  ) : query.isError && !query.data ? (
    <ErrorState error={query.error} onRetry={() => void query.refetch()} />
  ) : query.data ? (
    <RoleDashboard panels={query.data.panels} main={<WaitingBlock limit={4} className="mb-0" />} roleCodes={me?.roles.map((r) => r.code) ?? []} onDecision={() => void query.refetch()} />
  ) : null;
  return (
    <div className="mx-auto max-w-[115rem]">
      <PageHeader
        title={first ? `Welcome, ${first}` : 'Dashboard'}
        actions={
          <>
            <Link href="/scan" className={buttonVariants()}>
              <ScanLine className="size-4" aria-hidden /> Scan
            </Link>
            {canReportFault && (
              <Link href="/tickets/new" className={buttonVariants()}>
                <Wrench className="size-4" aria-hidden /> Report fault
              </Link>
            )}
            {canRequest && (
              <Link href="/requests/new" className={buttonVariants({ variant: 'primary' })}>
                <Plus className="size-4" aria-hidden /> New request
              </Link>
            )}
          </>
        }
      />
      {executive ? (
        <>
          <WaitingBlock />
          {content}
        </>
      ) : (
        content
      )}
    </div>
  );
}
