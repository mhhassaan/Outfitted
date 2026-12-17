'use client';

import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { Card, CardBody, CardHeader, CardTitle, EmptyState, ErrorState, PageHeader, Skeleton } from '@/components/ui';
import { employeesApi, type EmployeeDetail } from '@/lib/api/people';
import { StatusBadge } from '@/components/ui';

/** Loads the person and frames a joiner, leaver or mover flow (SCR-27 to SCR-29): breadcrumbs, a header and a narrow column. */
export function FlowShell({ id, title, description, children }: { id: string; title: string; description: string; children: (d: EmployeeDetail) => ReactNode }) {
  const q = useQuery({ queryKey: ['employees', 'detail', id], queryFn: () => employeesApi.detail(id) });
  return (
    <>
      <PageHeader
        title={q.data ? `${title}: ${q.data.name}` : title}
        description={description}
        breadcrumbs={[{ label: 'Employees', href: '/employees' }, { label: q.data?.name ?? '…', href: `/employees/${id}` }, { label: title }]}
      />
      {q.isError ? <ErrorState error={q.error} onRetry={() => void q.refetch()} /> : q.data ? children(q.data) : <Skeleton className="h-72 max-w-3xl" />}
    </>
  );
}

export function PersonSummary({ d }: { d: EmployeeDetail }) {
  return (
    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-fg-muted">
      <span className="font-mono text-xs">{d.employeeCode}</span>
      <span>{d.department?.name ?? 'No department'}</span>
      <span>Floor {d.floor.name}</span>
      <StatusBadge value={d.status} />
    </p>
  );
}

export function PreviewCard({ title, loading, error, children, empty }: { title: string; loading?: boolean; error?: unknown; children?: ReactNode; empty?: string }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardBody>
        {loading ? <Skeleton className="h-20 w-full" /> : error ? <ErrorState error={error} title="Could not load the preview" /> : children ?? <EmptyState title={empty ?? 'Nothing to show'} />}
      </CardBody>
    </Card>
  );
}
