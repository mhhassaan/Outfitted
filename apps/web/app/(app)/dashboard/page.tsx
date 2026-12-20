'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { WaitingBlock } from '@/components/approvals/waiting-block';
import { NAV_ICONS, FALLBACK_ICON } from '@/components/shell/nav-icons';
import { Card, CardBody, CardHeader, CardTitle, PageHeader, Skeleton } from '@/components/ui';
import { approvalsApi } from '@/lib/api/requests';
import { useCan, useSession } from '@/lib/session';

function PendingApprovals() {
  const q = useQuery({
    queryKey: ['approvals', 'pending-count'],
    queryFn: () => approvalsApi.list({ page: 1, pageSize: 1, 'filter[status]': 'PENDING,ESCALATED', 'filter[mine]': 'true' }),
    staleTime: 30_000,
  });
  return (
    <Card>
      <CardHeader>
        <CardTitle>Pending approvals</CardTitle>
      </CardHeader>
      <CardBody>
        <Link href="/approvals" className="flex items-baseline gap-2 hover:underline">
          <span className="text-2xl font-semibold tnum">{q.isLoading ? '-' : (q.data?.total ?? 0)}</span>
          <span className="text-[13px] text-fg-muted">{q.isError ? 'Could not load, open the inbox' : 'waiting for your decision'}</span>
        </Link>
      </CardBody>
    </Card>
  );
}

export default function DashboardPage() {
  const { me } = useSession();
  const first = me?.user.name.split(' ')[0];
  const canApprove = useCan('requests.approve');
  return (
    <div className="max-w-5xl">
      <PageHeader title={first ? `Welcome, ${first}` : 'Dashboard'} />
      <WaitingBlock />
      <div className={canApprove ? 'grid gap-4 lg:grid-cols-[2fr_1fr]' : 'grid gap-4'}>
        <Card>
          <CardHeader>
            <CardTitle>Go to</CardTitle>
          </CardHeader>
          <CardBody>
            {!me ? (
              <Skeleton className="h-24 w-full" />
            ) : (
              <ul className="grid gap-1 sm:grid-cols-2">
                {me.menu
                  .filter((m) => m.key !== 'dashboard')
                  .map((m) => {
                    const Icon = NAV_ICONS[m.key] ?? FALLBACK_ICON;
                    return (
                      <li key={m.key}>
                        <Link href={m.path} className="group flex h-9 items-center gap-2.5 rounded-control px-2 text-[13px] hover:bg-surface-2">
                          <Icon className="size-4 text-fg-subtle" aria-hidden />
                          {m.label}
                          <ArrowRight className="ml-auto size-3.5 text-fg-subtle opacity-0 group-hover:opacity-100" aria-hidden />
                        </Link>
                      </li>
                    );
                  })}
              </ul>
            )}
          </CardBody>
        </Card>
        {canApprove && <PendingApprovals />}
      </div>
    </div>
  );
}
