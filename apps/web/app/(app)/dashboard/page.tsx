'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { WaitingBlock } from '@/components/approvals/waiting-block';
import { NAV_ICONS, FALLBACK_ICON } from '@/components/shell/nav-icons';
import { Badge, Card, CardBody, CardHeader, CardTitle, PageHeader, Skeleton } from '@/components/ui';
import { approvalsApi } from '@/lib/api/requests';
import { useCan, useSession } from '@/lib/session';
import { plural } from '@/lib/utils';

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

/** Honest and simple: who you are, what you can open. Figures and charts arrive with the screens that own the data. */
export default function DashboardPage() {
  const { me } = useSession();
  const first = me?.user.name.split(' ')[0];
  const canApprove = useCan('requests.approve');
  return (
    <div className="max-w-5xl">
      <PageHeader
        title={first ? `Welcome, ${first}` : 'Dashboard'}
        description={me ? `You can open ${plural(me.menu.length, 'screen')} with your ${me.roles.length === 1 ? 'role' : 'roles'}.` : undefined}
      />
      <WaitingBlock />
      <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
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
        <div className="flex flex-col gap-4">
          {canApprove && <PendingApprovals />}
          <Card>
            <CardHeader>
              <CardTitle>Your access</CardTitle>
            </CardHeader>
            <CardBody className="flex flex-col gap-3 text-[13px]">
              {me ? (
                <>
                  <div className="flex flex-wrap gap-1">
                    {me.roles.map((r) => (
                      <Badge key={r.id}>{r.name}</Badge>
                    ))}
                  </div>
                  <p className="text-fg-muted">
                    {plural(me.permissions.length, 'permission')}. Press <kbd className="rounded border border-border px-1 text-[11px]">Ctrl K</kbd> to jump to a screen.
                  </p>
                </>
              ) : (
                <Skeleton className="h-12 w-full" />
              )}
            </CardBody>
          </Card>
        </div>
      </div>
      <p className="mt-4 text-[13px] text-fg-muted">Counts, charts and work queues appear here as the asset, request and approval screens are built.</p>
    </div>
  );
}
