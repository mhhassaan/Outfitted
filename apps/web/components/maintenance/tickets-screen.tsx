'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Plus, ShieldCheck } from 'lucide-react';
import Link from 'next/link';
import { Suspense } from 'react';
import { DisposalPendingBadge } from '@/components/disposals/disposal-pending-badge';
import { ClearFilters, DataTable, MultiFilter, SearchFilter, type Column } from '@/components/data-table';
import { Badge, Button, DateText, Money, PageHeader, StatusBadge } from '@/components/ui';
import { listQuery } from '@/lib/api';
import { PRIORITIES, TICKET_STATUSES, TICKET_TYPES, ticketsApi, type Ticket } from '@/lib/api/tickets';
import { useListParams } from '@/lib/hooks/use-url-state';
import { Can } from '@/lib/session';
import { sentenceCase } from '@/lib/utils';
import { MaintenanceNav } from './maintenance-nav';

const opts = (v: readonly string[]) => v.map((x) => ({ value: x, label: sentenceCase(x) }));

export function TicketNumber({ id, number, className }: { id: string; number: string; className?: string }) {
  return (
    <Link href={`/tickets/${id}`} className={className ?? 'font-mono text-[12.5px] text-accent hover:underline'}>
      {number}
    </Link>
  );
}

/** SCR-43: the maintenance queue. Employees see their own tickets, managers their team's, IT everything (FR-MNT-015). */
function Screen() {
  const list = useListParams({ sort: { field: 'openedAt', direction: 'desc' } });
  const query = useQuery({ queryKey: ['tickets', 'list', list.params], queryFn: () => ticketsApi.list(listQuery(list.params)), placeholderData: keepPreviousData });
  const columns: Column<Ticket>[] = [
    { key: 'number', header: 'Ticket', sortable: true, primary: true, cell: (r) => <TicketNumber id={r.id} number={r.displayNumber} /> },
    {
      key: 'asset',
      header: 'Asset',
      cell: (r) => (
        <span className="flex min-w-0 flex-col">
          <Link href={`/assets/${r.asset.id}`} className="font-mono text-[12.5px] hover:underline">
            {r.asset.tag}
          </Link>
          <span className="truncate text-xs text-fg-muted">{r.asset.model}</span>
          {r.asset.disposalPending && (
            <span>
              <DisposalPendingBadge />
            </span>
          )}
        </span>
      ),
    },
    { key: 'title', header: 'Issue', cell: (r) => <span className="line-clamp-2 max-w-[38ch] break-words">{r.title}</span> },
    { key: 'priority', header: 'Priority', sortable: true, cell: (r) => <StatusBadge value={r.priority} /> },
    {
      key: 'status',
      header: 'Status',
      sortable: true,
      cell: (r) => (
        <span className="flex flex-wrap items-center gap-1">
          <StatusBadge value={r.status} />
          {r.recommendRetire && <Badge tone="warning">Retire advised</Badge>}
        </span>
      ),
    },
    { key: 'type', header: 'Type', hideOnCard: true, cell: (r) => sentenceCase(r.type) },
    { key: 'assignee', header: 'Assignee', cell: (r) => r.assignee?.name ?? <span className="text-fg-subtle">Unassigned</span> },
    {
      key: 'warranty',
      header: 'Warranty',
      hideOnCard: true,
      cell: (r) =>
        r.warrantyClaim ? (
          <Badge tone="info" icon={<ShieldCheck className="size-3" aria-hidden />}>
            Claim
          </Badge>
        ) : r.warrantyActive ? (
          <span className="text-xs text-fg-muted">In warranty</span>
        ) : (
          <span className="text-fg-subtle">-</span>
        ),
    },
    { key: 'cost', header: 'Cost', align: 'right', hideOnCard: true, cell: (r) => (r.costMasked ? <Money restricted /> : <Money value={r.totalCost} currency={r.currency} />) },
    { key: 'openedAt', header: 'Opened', sortable: true, cell: (r) => <DateText value={r.openedAt} /> },
  ];
  return (
    <>
      <PageHeader
        title="Tickets"
        description="Faults, repairs and preventive work. A fault puts the asset in repair until it is fixed or the ticket is cancelled."
        actions={
          <Can perm="tickets.create">
            <Link href="/tickets/new" className="contents">
              <Button variant="primary" leftIcon={<Plus className="size-3.5" aria-hidden />}>
                Report a fault
              </Button>
            </Link>
          </Can>
        }
      />
      <MaintenanceNav />
      <DataTable
        caption="Maintenance tickets"
        columns={columns}
        query={query}
        list={list}
        rowKey={(r) => r.id}
        rowActions={(r) => [{ key: 'open', label: 'Open ticket', href: `/tickets/${r.id}` }]}
        empty={{ title: 'No tickets', description: 'Nothing matches. A reported fault shows up here.' }}
        toolbar={
          <>
            <SearchFilter list={list} placeholder="Search number, tag or title" />
            <MultiFilter list={list} name="status" label="Status" options={opts(TICKET_STATUSES)} />
            <MultiFilter list={list} name="priority" label="Priority" options={opts(PRIORITIES)} />
            <MultiFilter list={list} name="type" label="Type" options={opts(TICKET_TYPES)} />
            <MultiFilter list={list} name="recommendRetire" label="Retire advice" options={[{ value: 'true', label: 'Retire advised' }]} />
            <ClearFilters list={list} />
          </>
        }
      />
    </>
  );
}

export function TicketsScreen() {
  return (
    <Suspense>
      <Screen />
    </Suspense>
  );
}
