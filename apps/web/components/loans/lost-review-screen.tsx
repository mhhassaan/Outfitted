'use client';

import { useQuery } from '@tanstack/react-query';
import { Suspense, useState } from 'react';
import { DisposalPendingBadge } from '@/components/disposals/disposal-pending-badge';
import { DataTable, type Column } from '@/components/data-table';
import { PersonLink } from '@/components/domain/people/shared';
import { Button, DateText, PageHeader } from '@/components/ui';
import { listOptions } from '@/lib/api';
import type { Loan } from '@/lib/api/loans';
import { useListParams } from '@/lib/hooks/use-url-state';
import { useCan } from '@/lib/session';
import { plural } from '@/lib/utils';
import { ResolveLostDialog } from './loan-dialogs';
import { LoansNav } from './loans-nav';

function Screen() {
  const canManage = useCan('loans.manage');
  const list = useListParams({ sort: { field: 'dueAt', direction: 'asc' } });
  const query = useQuery(listOptions<Loan>(['loans', 'lost'], '/loans', list.params, { 'filter[lossReviewPending]': 'true' }));
  const [found, setFound] = useState<Loan | null>(null);
  const [lost, setLost] = useState<Loan | null>(null);
  const columns: Column<Loan>[] = [
    {
      key: 'tag',
      header: 'Asset',
      primary: true,
      cell: (r) => (
        <span className="font-mono text-[12.5px] font-medium">
          {r.assetTag}
          {r.disposalPending && <DisposalPendingBadge />}
        </span>
      ),
    },
    { key: 'model', header: 'Model', cell: (r) => [r.itemModel.manufacturer, r.itemModel.name].filter(Boolean).join(' ') },
    { key: 'borrower', header: 'Borrower', cell: (r) => <PersonLink id={r.borrower.id} name={r.borrower.name} code={r.borrower.employeeCode} /> },
    { key: 'dueAt', header: 'Was due', sortable: true, cell: (r) => <DateText value={r.dueAt} /> },
    { key: 'days', header: 'Overdue', align: 'right', cell: (r) => <span className="tnum text-danger">{plural(r.daysOverdue, 'working day')}</span> },
    { key: 'note', header: 'Note', hideOnCard: true, cell: (r) => <span className="line-clamp-2 text-fg-muted">{r.note?.split('\n').pop() ?? '-'}</span> },
  ];
  return (
    <>
      <PageHeader title="Lost review" description="Loans that stayed out for 14 working days past the due date, or were reported lost. The asset stays on loan until you confirm the outcome." />
      <LoansNav />
      <DataTable
        caption="Loans waiting for a loss review"
        columns={columns}
        query={query}
        list={list}
        rowKey={(r) => r.id}
        rowActions={(r) =>
          canManage
            ? [
                { key: 'found', label: 'Mark found', onSelect: () => setFound(r) },
                { key: 'lost', label: 'Confirm lost', danger: true, onSelect: () => setLost(r) },
              ]
            : []
        }
        empty={{ title: 'Nothing to review', description: 'Loans flagged by the overdue ladder appear here.' }}
        toolbar={
          canManage && query.data?.items[0] ? (
            <div className="flex gap-2">
              <Button size="md" onClick={() => setFound(query.data?.items[0] ?? null)}>
                Review first
              </Button>
            </div>
          ) : undefined
        }
      />
      <ResolveLostDialog loan={found} outcome="FOUND" onClose={() => setFound(null)} />
      <ResolveLostDialog loan={lost} outcome="WRITE_OFF" onClose={() => setLost(null)} />
    </>
  );
}

/** SCR-110: confirm or clear loans flagged at 14 working days overdue. */
export function LostReviewScreen() {
  return (
    <Suspense>
      <Screen />
    </Suspense>
  );
}
