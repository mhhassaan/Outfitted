'use client';

import { useQuery } from '@tanstack/react-query';
import { ArrowRightLeft, CalendarDays, Plus } from 'lucide-react';
import Link from 'next/link';
import { Suspense, useState } from 'react';
import { ClearFilters, DataTable, MultiFilter, SearchFilter, type Column } from '@/components/data-table';
import { DisposalPendingBadge } from '@/components/disposals/disposal-pending-badge';
import { PersonLink } from '@/components/domain/people/shared';
import { Badge, Button, Card, CardBody, DateText, EmptyState, ErrorState, PageHeader, Skeleton, StatusBadge } from '@/components/ui';
import { listOptions } from '@/lib/api';
import type { Loan, PoolModel } from '@/lib/api/loans';
import { useListParams } from '@/lib/hooks/use-url-state';
import { Can, useCan } from '@/lib/session';
import { plural } from '@/lib/utils';
import { CheckoutDialog, ExtendDialog, MarkLostDialog, ReserveDialog, ReturnLoanDialog, WipeDialog, usePool } from './loan-dialogs';
import { LoansNav } from './loans-nav';

const LIVE = 'RESERVED,ACTIVE,EXTENDED,OVERDUE,LOST';

export function StageBadge({ loan }: { loan: Pick<Loan, 'stage' | 'status'> }) {
  return (
    <StatusBadge
      value={loan.stage === 'ON_LOAN' ? 'ACTIVE' : loan.stage === 'LOST_REVIEW' ? 'LOST_REVIEW' : loan.stage}
      label={loan.stage === 'LOST_REVIEW' ? 'Lost review' : loan.stage === 'ON_LOAN' && loan.status === 'EXTENDED' ? 'Extended' : undefined}
    />
  );
}

function ModelCard({ m, onCheckout, onReserve, canManage }: { m: PoolModel; onCheckout: () => void; onReserve: () => void; canManage: boolean }) {
  const tone = m.available > 0 ? 'success' : 'warning';
  return (
    <Card className="h-full">
      <CardBody className="flex h-full flex-col gap-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-sm font-semibold break-words">{[m.manufacturer, m.name].filter(Boolean).join(' ')}</p>
            <p className="text-xs text-fg-muted">{m.category}</p>
          </div>
          <Badge tone={tone}>{m.available > 0 ? `${m.available} free` : 'None free'}</Badge>
        </div>
        <dl className="grid grid-cols-4 gap-2 text-[13px]">
          {[
            ['In pool', m.total],
            ['On loan', m.onLoan],
            ['Held', m.held],
            ['Waiting', m.waiting],
          ].map(([label, n]) => (
            <div key={label as string}>
              <dt className="text-xs text-fg-muted">{label}</dt>
              <dd className="tnum text-base font-semibold">{n}</dd>
            </div>
          ))}
        </dl>
        <div className="mt-auto flex flex-wrap gap-2">
          {canManage && (
            <Button variant="primary" size="md" disabled={m.available === 0} onClick={onCheckout}>
              Check out
            </Button>
          )}
          <Button size="md" onClick={onReserve} disabled={m.available > 0 && m.waiting === 0}>
            Reserve
          </Button>
          <Link
            href={`/loans/calendar?itemModelId=${m.itemModelId}`}
            className="press inline-flex h-8 items-center gap-1.5 rounded-control px-2 text-[13px] font-medium text-fg-muted hover:bg-surface-2 hover:text-fg"
          >
            <CalendarDays className="size-3.5" aria-hidden /> Calendar
          </Link>
        </div>
      </CardBody>
    </Card>
  );
}

function Screen() {
  const canManage = useCan('loans.manage');
  const canFault = useCan('tickets.create');
  const canReadDisposal = useCan('disposals.read');
  const pool = usePool();
  const list = useListParams({ sort: { field: 'dueAt', direction: 'asc' } });
  const query = useQuery(listOptions<Loan>(['loans'], '/loans', list.params, list.params.filters.status?.length ? {} : { 'filter[status]': LIVE }));
  const [checkout, setCheckout] = useState<{ itemModelId?: string } | null>(null);
  const [reserve, setReserve] = useState<{ itemModelId?: string } | null>(null);
  const [extend, setExtend] = useState<Loan | null>(null);
  const [ret, setRet] = useState<Loan | null>(null);
  const [lost, setLost] = useState<Loan | null>(null);
  const [wipe, setWipe] = useState<Loan | null>(null);
  const models = pool.data?.models ?? [];

  const columns: Column<Loan>[] = [
    { key: 'tag', header: 'Asset', primary: true, cell: (r) => <span className="font-mono text-[12.5px] font-medium">{r.assetTag}</span> },
    { key: 'model', header: 'Model', cell: (r) => [r.itemModel.manufacturer, r.itemModel.name].filter(Boolean).join(' ') },
    { key: 'borrower', header: 'Borrower', cell: (r) => <PersonLink id={r.borrower.id} name={r.borrower.name} code={r.borrower.employeeCode} /> },
    { key: 'loanedAt', header: 'Out', sortable: true, cell: (r) => <DateText value={r.loanedAt} /> },
    {
      key: 'dueAt',
      header: 'Due',
      sortable: true,
      cell: (r) =>
        r.status === 'RESERVED' ? (
          <span className="text-fg-muted">
            Hold until <DateText value={r.holdExpiresAt} />
          </span>
        ) : (
          <DateText value={r.dueAt} />
        ),
    },
    {
      key: 'status',
      header: 'Status',
      cell: (r) => (
        <span className="inline-flex flex-wrap items-center gap-1.5">
          <StageBadge loan={r} />
          {r.disposalPending && <DisposalPendingBadge />}
          {r.stage === 'OVERDUE' && r.daysOverdue > 0 && <span className="tnum text-xs text-danger">{plural(r.daysOverdue, 'working day')} late</span>}
        </span>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Loan pool"
        description="Shared assets available to borrow. Check them in with their condition and a data wipe where required."
        actions={
          <>
            <Button leftIcon={<ArrowRightLeft className="size-3.5" aria-hidden />} onClick={() => setReserve({})}>
              Reserve
            </Button>
            <Can perm="loans.manage">
              <Button variant="primary" leftIcon={<Plus className="size-3.5" aria-hidden />} onClick={() => setCheckout({})}>
                Check out
              </Button>
            </Can>
          </>
        }
      />
      <LoansNav />
      {pool.isPending ? (
        <div className="mb-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-36 w-full" />
          ))}
        </div>
      ) : pool.isError ? (
        <ErrorState error={pool.error} onRetry={() => void pool.refetch()} />
      ) : models.length === 0 ? (
        <EmptyState title="No pool assets" description="Mark eligible assets as shared pool assets on the asset page to lend them out." />
      ) : (
        <ul className="mb-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {models.map((m) => (
            <li key={m.itemModelId}>
              <ModelCard m={m} canManage={canManage} onCheckout={() => setCheckout({ itemModelId: m.itemModelId })} onReserve={() => setReserve({ itemModelId: m.itemModelId })} />
            </li>
          ))}
        </ul>
      )}
      <DataTable
        caption="Loans"
        columns={columns}
        query={query}
        list={list}
        rowKey={(r) => r.id}
        rowActions={(r) => {
          const out = ['ACTIVE', 'EXTENDED', 'OVERDUE'].includes(r.status) && !r.disposalPending && !r.lossReviewPending;
          const disposal = canReadDisposal && r.pendingDisposalId ? [{ key: 'writeoff', label: 'Open write-off', href: `/disposals/${r.pendingDisposalId}` }] : [];
          if (!canManage) return disposal;
          return [
            ...disposal,
            ...(out && canFault ? [{ key: 'repair', label: 'Send to repair', href: `/tickets/new?assetId=${r.assetId}` }] : []),
            ...(out ? [{ key: 'return', label: 'Check in', onSelect: () => setRet(r) }] : []),
            ...(out && ['ACTIVE', 'EXTENDED'].includes(r.status) && !r.overdue ? [{ key: 'extend', label: 'Extend', onSelect: () => setExtend(r) }] : []),
            ...(r.status === 'RETURNED' && !r.dataWipeMethod && r.requiresDataWipe ? [{ key: 'wipe', label: 'Record wipe', onSelect: () => setWipe(r) }] : []),
            ...(out ? [{ key: 'lost', label: 'Report lost', danger: true, onSelect: () => setLost(r) }] : []),
          ];
        }}
        empty={{ title: 'No loans', description: 'Loans that are out, held or overdue are listed here.' }}
        toolbar={
          <>
            <SearchFilter list={list} placeholder="Search asset or borrower" />
            <MultiFilter
              list={list}
              name="status"
              label="Status"
              options={['RESERVED', 'ACTIVE', 'EXTENDED', 'OVERDUE', 'LOST', 'RETURNED', 'CANCELLED'].map((v) => ({ value: v, label: v.charAt(0) + v.slice(1).toLowerCase() }))}
            />
            <ClearFilters list={list} />
          </>
        }
      />
      <CheckoutDialog open={!!checkout} onOpenChange={(o) => !o && setCheckout(null)} models={models} itemModelId={checkout?.itemModelId} />
      <ReserveDialog open={!!reserve} onOpenChange={(o) => !o && setReserve(null)} models={models} itemModelId={reserve?.itemModelId} manage={canManage} />
      <ExtendDialog loan={extend} onClose={() => setExtend(null)} />
      <ReturnLoanDialog loan={ret} onClose={() => setRet(null)} />
      <MarkLostDialog loan={lost} onClose={() => setLost(null)} />
      <WipeDialog loan={wipe} onClose={() => setWipe(null)} />
    </>
  );
}

/** SCR-22: the shared asset pool, its availability and every loan with its due date. */
export function PoolScreen() {
  return (
    <Suspense>
      <Screen />
    </Suspense>
  );
}
