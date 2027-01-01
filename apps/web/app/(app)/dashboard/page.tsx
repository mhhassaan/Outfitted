'use client';

import { useQuery } from '@tanstack/react-query';
import { Plus, ScanLine, Wrench } from 'lucide-react';
import Link from 'next/link';
import { WaitingBlock } from '@/components/approvals/waiting-block';
import { DashboardSkeleton } from '@/components/dashboard/dashboard-panels';
import { RoleDashboard } from '@/components/dashboard/role-dashboard';
import { ExecutiveDashboard } from '@/components/dashboard/executive-dashboard';
import { ErrorState } from '@/components/ui';
import { buttonVariants } from '@/components/ui/button';
import { dashboardApi } from '@/lib/api/dashboard';
import { useCan, useSession } from '@/lib/session';

export default function DashboardPage() {
  const { me } = useSession();
  const first = me?.user.name.trim().split(/\s+/)[0];
  const initials = (me?.user.name.trim().split(/\s+/) ?? [])
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join('');
  // The role shown is the most senior one. Everybody is also an Employee, so that role only shows when it is the only one.
  const roleNames = me?.roles.map((r) => r.name) ?? [];
  const mainRole = me?.roles.find((r) => r.code !== 'EMPLOYEE')?.name ?? roleNames[0];
  const tags = [mainRole, me?.user.departmentName, me?.user.floorName].filter((t): t is string => !!t);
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
      <header className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3.5">
          <span aria-hidden className="flex size-12 shrink-0 items-center justify-center rounded-full bg-accent-soft text-base font-semibold text-accent">
            {initials}
          </span>
          <div className="min-w-0">
            <h1 className="truncate text-xl font-semibold">{first ? `Welcome, ${first}` : 'Dashboard'}</h1>
            {tags.length > 0 && (
              <ul className="mt-1.5 flex flex-wrap gap-1.5" aria-label="Your role, department and floor">
                {tags.map((tag) => (
                  <li key={tag} className="inline-flex h-6 max-w-56 items-center truncate rounded-[6px] border border-border bg-surface-2 px-2 text-xs text-fg-muted">
                    {tag}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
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
        </div>
      </header>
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
