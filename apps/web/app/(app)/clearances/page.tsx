'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { Suspense } from 'react';
import { ClearFilters, DataTable, type Column } from '@/components/data-table';
import { PersonLink, SelectFilter } from '@/components/domain/people/shared';
import { Badge, DateText, PageHeader, StatusBadge } from '@/components/ui';
import { eventsApi, type ClearanceRow } from '@/lib/api/people';
import { useListParams } from '@/lib/hooks/use-url-state';
import { plural } from '@/lib/utils';
import { Check, Minus } from 'lucide-react';

function Sign({ done, label }: { done: boolean; label: string }) {
  return done ? (
    <Badge tone="success" icon={<Check className="size-3" aria-hidden />}>
      {label} signed
    </Badge>
  ) : (
    <Badge icon={<Minus className="size-3" aria-hidden />}>{label} waiting</Badge>
  );
}

function Screen() {
  const router = useRouter();
  const list = useListParams();
  const state = list.params.filters.state?.[0] ?? 'open';
  const query = useQuery({
    queryKey: ['clearances', 'list', list.params.page, list.params.pageSize, state],
    queryFn: () => eventsApi.clearances({ page: list.params.page, pageSize: list.params.pageSize, state }),
    placeholderData: keepPreviousData,
  });
  const columns: Column<ClearanceRow>[] = [
    { key: 'user', header: 'Leaver', primary: true, cell: (r) => <PersonLink id={r.user.id} name={r.user.name} code={r.user.employeeCode} /> },
    { key: 'last', header: 'Last working day', cell: (r) => <DateText value={r.lastWorkingDay} /> },
    {
      key: 'due',
      header: 'Due',
      cell: (r) =>
        r.status === 'COMPLETED' ? (
          <StatusBadge value="COMPLETED" label="Cleared" />
        ) : r.overdue ? (
          <Badge tone="danger">{plural(Math.abs(r.daysLeft), 'day')} overdue</Badge>
        ) : r.daysLeft === 0 ? (
          <Badge tone="warning">Today</Badge>
        ) : (
          <span className="tnum">in {plural(r.daysLeft, 'day')}</span>
        ),
    },
    {
      key: 'lines',
      header: 'Lines open',
      cell: (r) => (
        <span className="tnum">
          {r.linesOpen} of {r.linesTotal}
        </span>
      ),
    },
    { key: 'it', header: 'IT', cell: (r) => <Sign done={r.itSigned} label="IT" /> },
    { key: 'admin', header: 'Admin', cell: (r) => <Sign done={r.adminSigned} label="Admin" /> },
  ];
  return (
    <>
      <PageHeader title="Clearances" description="Offboardings in progress: every return line closed, IT and Admin signed, then Clear." />
      <DataTable
        caption="Clearances"
        columns={columns}
        query={query}
        list={list}
        rowKey={(r) => r.eventId}
        onRowClick={(r) => router.push(`/clearances/${r.eventId}`)}
        rowActions={(r) => [{ key: 'open', label: 'Open checklist', href: `/clearances/${r.eventId}` }]}
        empty={{ title: 'No open clearances', description: 'When someone is set to leave, their checklist shows up here.' }}
        toolbar={
          <>
            <SelectFilter
              list={list}
              name="state"
              label="State"
              options={[
                { value: 'open', label: 'Open' },
                { value: 'cleared', label: 'Cleared' },
                { value: 'all', label: 'All' },
              ]}
            />
            <ClearFilters list={list} />
          </>
        }
      />
    </>
  );
}

export default function ClearancesPage() {
  return (
    <Suspense>
      <Screen />
    </Suspense>
  );
}
