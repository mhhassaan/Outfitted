'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { Suspense, useState } from 'react';
import { z } from 'zod';
import { DialogForm, optionsOf } from '@/components/assets/dialog-form';
import { reason } from '@/components/assets/schema-parts';
import { ClearFilters, DataTable, SearchFilter, type Column } from '@/components/data-table';
import { SelectFilter } from '@/components/domain/people/shared';
import { SelectField, TextareaField } from '@/components/forms/form';
import { useStockLocations } from '@/components/workflow/shared';
import { Badge, Button, DateText, Input, PageHeader, StatusBadge, notify } from '@/components/ui';
import { listQuery } from '@/lib/api';
import { MOVEMENT_TYPES, REVERSAL_REASONS, stockApi, type StockMovement } from '@/lib/api/stock';
import { saveBlob } from '@/lib/save-blob';
import { useListParams } from '@/lib/hooks/use-url-state';
import { useCan } from '@/lib/session';
import { sentenceCase } from '@/lib/utils';
import { useQueryClient } from '@tanstack/react-query';
import { StockNav } from './stock-nav';

const typeOptions = MOVEMENT_TYPES.map((t) => ({ value: t, label: sentenceCase(t) }));

const reverseSchema = z.object({ reasonCode: z.enum(REVERSAL_REASONS), note: reason() });

export function ReverseMovementDialog({ movement, open, onOpenChange }: { movement: StockMovement | null; open: boolean; onOpenChange: (o: boolean) => void }) {
  const qc = useQueryClient();
  return (
    <DialogForm
      open={open}
      onOpenChange={onOpenChange}
      title="Reverse stock movement"
      description={
        movement
          ? `${sentenceCase(movement.type)} of ${movement.quantity.toLocaleString('en-US')} x ${movement.itemModel.name} at ${movement.stockLocation.name}. An opposite movement is written; the original stays in the ledger. Large reversals go to approval.`
          : undefined
      }
      schema={reverseSchema}
      defaultValues={{ reasonCode: movement?.type === 'ISSUE' ? 'ISSUE_ERROR' : 'RECEIPT_ERROR', note: '' }}
      submitLabel="Reverse movement"
      destructive
      successMessage="Reversal recorded"
      onSubmit={async (v) => {
        if (!movement) return;
        await stockApi.reverse(movement.id, v);
        await qc.invalidateQueries({ queryKey: ['stock'] });
      }}
    >
      <SelectField name="reasonCode" label="Reason code" required options={optionsOf(REVERSAL_REASONS)} />
      <TextareaField name="note" label="Note" required rows={3} maxLength={1000} hint="At least 10 characters." />
    </DialogForm>
  );
}

const csvCell = (v: string | number | null): string => {
  let s = v === null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s) && Number.isNaN(Number(s))) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

function Screen() {
  const list = useListParams();
  const locations = useStockLocations();
  const canReverse = useCan('stock.adjust');
  const [reversing, setReversing] = useState<StockMovement | null>(null);
  const [exporting, setExporting] = useState(false);
  const from = list.params.filters.from?.[0] ?? '';
  const to = list.params.filters.to?.[0] ?? '';
  const query = useQuery({
    queryKey: ['stock', 'movements', list.params],
    queryFn: () => stockApi.movements(listQuery(list.params)),
    placeholderData: keepPreviousData,
  });

  // The ledger is exported from the same filtered query, page by page, so the file always matches the screen.
  async function exportCsv() {
    setExporting(true);
    try {
      const rows: StockMovement[] = [];
      for (let page = 1; page <= 100; page++) {
        const res = await stockApi.movements({ ...listQuery({ ...list.params, page, pageSize: 100 }) });
        rows.push(...res.items);
        if (rows.length >= res.total || res.items.length === 0) break;
      }
      const head = ['Date', 'Type', 'Item', 'Location', 'Quantity', 'Balance after', 'Reference', 'Recipient', 'By'];
      const lines = rows.map((m) =>
        [m.occurredAt, m.type, m.itemModel.name, m.stockLocation.name, m.quantity, m.balanceAfter, m.reference, m.recipient, m.performedBy?.name ?? null].map(csvCell).join(','),
      );
      saveBlob(new Blob(['\uFEFF' + [head.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' }), 'stock-movements.csv');
    } catch (e) {
      notify.error(e, 'Export failed');
    } finally {
      setExporting(false);
    }
  }

  const columns: Column<StockMovement>[] = [
    { key: 'occurredAt', header: 'When', primary: true, cell: (r) => <DateText value={r.occurredAt} withTime /> },
    { key: 'type', header: 'Type', cell: (r) => <Badge>{sentenceCase(r.type)}</Badge> },
    { key: 'item', header: 'Item', cell: (r) => r.itemModel.name },
    { key: 'location', header: 'Location', cell: (r) => r.stockLocation.name },
    {
      key: 'quantity',
      header: 'Quantity',
      align: 'right',
      cell: (r) => {
        const out = ['ISSUE', 'BULK_ISSUE', 'TRANSFER_OUT'].includes(r.type);
        return <span className="tnum">{`${out ? '-' : r.type === 'ADJUST' && r.quantity > 0 ? '+' : ''}${r.quantity.toLocaleString('en-US')}`}</span>;
      },
    },
    { key: 'balance', header: 'Balance', align: 'right', hideOnCard: true, cell: (r) => <span className="tnum">{r.balanceAfter === null ? '-' : r.balanceAfter.toLocaleString('en-US')}</span> },
    {
      key: 'reference',
      header: 'Reference',
      cell: (r) => (
        <span className="flex flex-wrap items-center gap-1">
          <span className="max-w-[24ch] truncate">{r.reference ?? r.recipient ?? '-'}</span>
          {r.reversesMovementId && <StatusBadge value="REVERSED" label="Reversal" />}
          {r.reversed && <StatusBadge value="REVERSED" />}
        </span>
      ),
    },
    { key: 'by', header: 'By', cell: (r) => r.performedBy?.name ?? '-' },
  ];

  return (
    <>
      <PageHeader title="Stock movements" description="The ledger. Rows are never edited; a mistake is undone by a reversal." />
      <StockNav />
      <DataTable
        caption="Stock movements"
        columns={columns}
        query={query}
        list={list}
        rowKey={(r) => r.id}
        rowActions={(r) =>
          canReverse && (r.type === 'RECEIVE' || r.type === 'ISSUE') && !r.reversed && !r.reversesMovementId
            ? [{ key: 'reverse', label: 'Reverse', danger: true, onSelect: () => setReversing(r) }]
            : []
        }
        empty={{ title: 'No movements', description: 'Receipts, issues, transfers and adjustments appear here.' }}
        toolbar={
          <>
            <SearchFilter list={list} placeholder="Search reference" />
            <SelectFilter list={list} name="type" label="Type" options={typeOptions} />
            <SelectFilter list={list} name="stockLocationId" label="Location" options={locations.options} />
            <label className="flex items-center gap-1.5 text-[13px] text-fg-muted">
              From
              <Input type="date" className="w-36" value={from} onChange={(e) => list.setFilter('from', e.target.value || null)} />
            </label>
            <label className="flex items-center gap-1.5 text-[13px] text-fg-muted">
              To
              <Input type="date" className="w-36" value={to} onChange={(e) => list.setFilter('to', e.target.value || null)} />
            </label>
            <ClearFilters list={list} />
            <Button onClick={() => void exportCsv()} loading={exporting} leftIcon={<Download className="size-3.5" aria-hidden />}>
              Export CSV
            </Button>
          </>
        }
      />
      <ReverseMovementDialog movement={reversing} open={!!reversing} onOpenChange={(o) => !o && setReversing(null)} />
    </>
  );
}

export function StockMovementsScreen() {
  return (
    <Suspense>
      <Screen />
    </Suspense>
  );
}
