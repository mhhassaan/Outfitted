'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { Suspense } from 'react';
import { ClearFilters, DataTable, type Column } from '@/components/data-table';
import { PersonLink, SelectFilter } from '@/components/domain/people/shared';
import { Badge, DateText, PageHeader } from '@/components/ui';
import { employeesApi, type ContractRow } from '@/lib/api/people';
import { useListParams } from '@/lib/hooks/use-url-state';
import { plural, sentenceCase } from '@/lib/utils';

function Screen() {
  const router = useRouter();
  const list = useListParams();
  const days = list.params.filters.days?.[0] ?? '30';
  const type = list.params.filters.employmentType?.[0];
  const query = useQuery({
    queryKey: ['employees', 'contracts', list.params.page, list.params.pageSize, days, type],
    queryFn: () => employeesApi.contractsEnding({ page: list.params.page, pageSize: list.params.pageSize, days, employmentType: type }),
    placeholderData: keepPreviousData,
  });
  const columns: Column<ContractRow>[] = [
    { key: 'name', header: 'Name', primary: true, cell: (r) => <PersonLink id={r.id} name={r.name} code={r.employeeCode} /> },
    { key: 'type', header: 'Type', cell: (r) => <Badge tone="warning">{sentenceCase(r.employmentType)}</Badge> },
    { key: 'dept', header: 'Department', cell: (r) => r.department?.name ?? '—' },
    { key: 'ends', header: 'Contract ends', cell: (r) => <DateText value={r.contractEndsAt} /> },
    {
      key: 'left',
      header: 'Days left',
      cell: (r) => (r.daysLeft < 0 ? <Badge tone="danger">{plural(-r.daysLeft, 'day')} ago</Badge> : <Badge tone={r.daysLeft <= 14 ? 'warning' : 'neutral'}>{plural(r.daysLeft, 'day')}</Badge>),
    },
    { key: 'holds', header: 'Holdings', cell: (r) => <span className="tnum">{r.holdingsCount}</span> },
    {
      key: 'leaver',
      header: 'Leaver',
      cell: (r) =>
        r.leaverEvent ? (
          <a className="text-accent hover:underline" href={`/clearances/${r.leaverEvent.id}`}>
            In clearance
          </a>
        ) : (
          <span className="text-fg-subtle">Not started</span>
        ),
    },
  ];
  return (
    <>
      <PageHeader
        title="Contracts ending"
        breadcrumbs={[{ label: 'Employees', href: '/employees' }, { label: 'Contracts ending' }]}
        description="Interns, contractors and consultants whose contract ends soon. Start the leaver before the last day so everything comes back."
      />
      <DataTable
        caption="Contracts ending"
        columns={columns}
        query={query}
        list={list}
        rowKey={(r) => r.id}
        onRowClick={(r) => router.push(`/employees/${r.id}`)}
        rowActions={(r) => [
          { key: 'open', label: 'Open', href: `/employees/${r.id}` },
          ...(r.leaverEvent
            ? [{ key: 'clear', label: 'Open clearance', href: `/clearances/${r.leaverEvent.id}` }]
            : [{ key: 'leaver', label: 'Start leaver', href: `/employees/${r.id}/leaver`, danger: true }]),
        ]}
        empty={{ title: 'No contracts ending', description: `Nobody's contract ends within ${days} days.` }}
        toolbar={
          <>
            <SelectFilter list={list} name="days" label="Window" options={[14, 30, 60].map((d) => ({ value: String(d), label: `Next ${d} days` }))} />
            <SelectFilter list={list} name="employmentType" label="Type" options={['INTERN', 'CONTRACTOR', 'CONSULTANT'].map((v) => ({ value: v, label: sentenceCase(v) }))} />
            <ClearFilters list={list} />
          </>
        }
      />
    </>
  );
}

export default function ContractsPage() {
  return (
    <Suspense>
      <Screen />
    </Suspense>
  );
}
