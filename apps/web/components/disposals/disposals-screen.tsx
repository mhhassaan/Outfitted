'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import Link from 'next/link';
import { ClearFilters, DataTable, MultiFilter, SearchFilter, type Column } from '@/components/data-table';
import { buttonVariants, Card, CardBody, DateText, Input, Money, PageHeader, StatusBadge } from '@/components/ui';
import { listQuery } from '@/lib/api';
import { disposalsApi, DISPOSAL_METHODS, DISPOSAL_STATUSES, type Disposal } from '@/lib/api/disposals';
import { useListParams } from '@/lib/hooks/use-url-state';
import { Can } from '@/lib/session';
import { sentenceCase } from '@/lib/utils';

import { DisposalPendingBadge } from './disposal-pending-badge';

const columns: Column<Disposal>[] = [
  {
    key: 'asset',
    header: 'Asset',
    primary: true,
    cell: (row) => (
      <div className="space-y-0.5">
        <Link href={`/disposals/${row.id}`} className="font-mono text-accent hover:underline">
          {row.asset.tag}
        </Link>
        <p className="break-words text-xs text-fg-muted">{row.asset.displayName}</p>
        {row.asset.disposalPending && <DisposalPendingBadge />}
      </div>
    ),
  },
  { key: 'method', header: 'Method', cell: (row) => sentenceCase(row.method) },
  { key: 'status', header: 'Status', cell: (row) => <StatusBadge value={row.status} /> },
  { key: 'proposedAt', header: 'Proposed', cell: (row) => <DateText value={row.proposedAt} /> },
  { key: 'proceeds', header: 'Proceeds', align: 'right', cell: (row) => <Money value={row.proceeds} currency={row.currency ?? undefined} restricted={row.costMasked} /> },
];

export function DisposalsScreen() {
  const list = useListParams();
  const { filters } = list.params;
  const query = useQuery({
    queryKey: ['disposals', 'list', list.params],
    queryFn: () => disposalsApi.list(listQuery(list.params)),
    placeholderData: keepPreviousData,
  });
  const totals = query.data?.totals;

  return (
    <>
      <PageHeader
        title="Disposals"
        actions={
          <Can perm="disposals.propose">
            <Link href="/disposals/new" className={buttonVariants({ variant: 'primary' })}>
              <Plus className="size-3.5" aria-hidden /> Propose disposal
            </Link>
          </Can>
        }
      />
      {totals && (
        <Card className="mb-4">
          <CardBody>
            <dl className="flex flex-wrap gap-x-8 gap-y-2">
              <div>
                <dt className="text-xs text-fg-muted">Total proceeds</dt>
                <dd>
                  <Money value={totals.proceeds} />
                </dd>
              </div>
              <div>
                <dt className="text-xs text-fg-muted">Gain or loss</dt>
                <dd>
                  <Money value={totals.gainOrLoss} />
                </dd>
              </div>
            </dl>
          </CardBody>
        </Card>
      )}
      <DataTable
        caption="Disposals"
        columns={columns}
        query={query}
        list={list}
        rowKey={(row) => row.id}
        rowActions={(row) => [{ key: 'open', label: 'Open disposal', href: `/disposals/${row.id}` }]}
        empty={{ title: 'No disposals found' }}
        toolbar={
          <>
            <SearchFilter list={list} placeholder="Search asset tag or model" />
            <MultiFilter list={list} name="status" label="Status" options={DISPOSAL_STATUSES.map((value) => ({ value, label: sentenceCase(value) }))} />
            <MultiFilter list={list} name="method" label="Method" options={DISPOSAL_METHODS.map((value) => ({ value, label: sentenceCase(value) }))} />
            <label className="flex items-center gap-2 text-xs text-fg-muted">
              From
              <Input type="date" className="w-36" value={filters.from?.[0] ?? ''} onChange={(e) => list.setFilter('from', e.target.value || null)} />
            </label>
            <label className="flex items-center gap-2 text-xs text-fg-muted">
              To
              <Input type="date" className="w-36" value={filters.to?.[0] ?? ''} onChange={(e) => list.setFilter('to', e.target.value || null)} />
            </label>
            <ClearFilters list={list} />
          </>
        }
      />
    </>
  );
}
