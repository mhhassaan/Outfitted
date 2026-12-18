'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { Suspense } from 'react';
import { ClearFilters, DataTable, MultiFilter, SearchFilter, type Column } from '@/components/data-table';
import { PersonLink, SelectFilter } from '@/components/domain/people/shared';
import { LinkButton } from '@/components/domain/people/shared';
import { RequestLink, UrgentBadge } from '@/components/workflow/shared';
import { DateText, PageHeader, StatusBadge } from '@/components/ui';
import { listQuery } from '@/lib/api';
import { REQUEST_KINDS, REQUEST_STATUSES, requestsApi, type RequestRow } from '@/lib/api/requests';
import { useListParams } from '@/lib/hooks/use-url-state';
import { Can, useSession } from '@/lib/session';
import { sentenceCase } from '@/lib/utils';
import { Plus } from 'lucide-react';

const kindOptions = REQUEST_KINDS.map((k) => ({ value: k, label: sentenceCase(k) }));
const statusOptions = REQUEST_STATUSES.map((k) => ({ value: k, label: sentenceCase(k) }));

function baseColumns(showRequester: boolean): Column<RequestRow>[] {
  return [
    { key: 'number', header: 'Request', primary: true, cell: (r) => <RequestLink id={r.id} number={r.number} /> },
    {
      key: 'summary',
      header: 'What',
      cell: (r) => (
        <div className="min-w-0 max-w-[28ch]">
          <div className="truncate">{r.summary || r.typeName || sentenceCase(r.kind)}</div>
          {r.reason && <div className="truncate text-xs text-fg-subtle">{r.reason}</div>}
        </div>
      ),
    },
    ...(showRequester ? [{ key: 'requester', header: 'Requester', cell: (r: RequestRow) => (r.requester ? <PersonLink id={r.requester.id} name={r.requester.name} /> : '-') }] : []),
    { key: 'kind', header: 'Kind', cell: (r) => sentenceCase(r.kind) },
    {
      key: 'status',
      header: 'Status',
      cell: (r) => (
        <span className="flex flex-wrap items-center gap-1">
          <StatusBadge value={r.status} />
          {r.urgent && <UrgentBadge />}
        </span>
      ),
    },
    { key: 'approver', header: 'Waiting on', cell: (r) => (r.status === 'PENDING_APPROVAL' && r.currentApprover ? r.currentApprover.name : '-') },
    { key: 'createdAt', header: 'Created', sortable: true, sortField: 'createdAt', cell: (r) => <DateText value={r.createdAt} /> },
  ];
}

function MyRequests() {
  const router = useRouter();
  const { me } = useSession();
  const list = useListParams({ sort: { field: 'createdAt', direction: 'desc' } });
  const mine = me?.user.id;
  const query = useQuery({
    queryKey: ['requests', 'mine', mine, list.params],
    queryFn: () => requestsApi.list(listQuery(list.params, { 'filter[requesterId]': mine })),
    enabled: !!mine,
    placeholderData: keepPreviousData,
  });
  return (
    <>
      <PageHeader
        title="My requests"
        description="Everything you have asked for, and where it is waiting."
        actions={
          <Can perm="requests.create">
            <LinkButton href="/requests/new" variant="primary" leftIcon={<Plus className="size-3.5" aria-hidden />}>
              New request
            </LinkButton>
          </Can>
        }
      />
      <DataTable
        caption="My requests"
        columns={baseColumns(false)}
        query={query}
        list={list}
        rowKey={(r) => r.id}
        onRowClick={(r) => router.push(`/requests/${r.id}`)}
        rowActions={(r) => [{ key: 'open', label: 'Open request', href: `/requests/${r.id}` }]}
        empty={{
          title: 'No requests yet',
          description: 'Ask for a laptop, a software seat or office supplies. It takes under a minute.',
          action: (
            <Can perm="requests.create">
              <LinkButton href="/requests/new" variant="primary">
                New request
              </LinkButton>
            </Can>
          ),
        }}
        toolbar={
          <>
            <SearchFilter list={list} placeholder="Search my requests" />
            <MultiFilter list={list} name="status" label="Status" options={statusOptions} />
            <MultiFilter list={list} name="kind" label="Kind" options={kindOptions} />
            <ClearFilters list={list} />
          </>
        }
      />
    </>
  );
}

export function MyRequestsScreen() {
  return (
    <Suspense>
      <MyRequests />
    </Suspense>
  );
}

function Queue() {
  const router = useRouter();
  const list = useListParams({ sort: { field: 'createdAt', direction: 'asc' } });
  // Work that needs fulfilling: approved or in progress. Anything else is reachable with the filter.
  const params = list.params.filters.status ? list.params : { ...list.params, filters: { ...list.params.filters, status: ['APPROVED', 'IN_FULFILMENT'] } };
  const query = useQuery({
    queryKey: ['requests', 'queue', params],
    queryFn: () => requestsApi.list(listQuery(params)),
    placeholderData: keepPreviousData,
  });
  return (
    <>
      <PageHeader title="Request queue" description="Approved requests waiting for IT or Admin to fulfil. Urgent ones are flagged." />
      <DataTable
        caption="Request queue"
        columns={baseColumns(true)}
        query={query}
        list={list}
        rowKey={(r) => r.id}
        onRowClick={(r) => router.push(`/requests/${r.id}`)}
        rowActions={(r) => [{ key: 'open', label: 'Open and fulfil', href: `/requests/${r.id}` }]}
        empty={{ title: 'Nothing to fulfil', description: 'Approved requests appear here as soon as the last approver decides.' }}
        toolbar={
          <>
            <SearchFilter list={list} placeholder="Search requests" />
            <MultiFilter list={list} name="status" label="Status" options={statusOptions} />
            <MultiFilter list={list} name="kind" label="Kind" options={kindOptions} />
            <SelectFilter
              list={list}
              name="urgent"
              label="Urgency"
              options={[
                { value: 'true', label: 'Urgent only' },
                { value: 'false', label: 'Not urgent' },
              ]}
            />
            <ClearFilters list={list} />
          </>
        }
      />
    </>
  );
}

export function FulfilmentQueueScreen() {
  return (
    <Suspense>
      <Queue />
    </Suspense>
  );
}
