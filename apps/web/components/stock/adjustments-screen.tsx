'use client';

import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { Suspense, useState } from 'react';
import { z } from 'zod';
import { DialogForm, optionsOf } from '@/components/assets/dialog-form';
import { reason } from '@/components/assets/schema-parts';
import { ClearFilters, DataTable, type Column } from '@/components/data-table';
import { SelectFilter } from '@/components/domain/people/shared';
import { SelectField, TextField, TextareaField } from '@/components/forms/form';
import { ConsumableField, useStockLocations } from '@/components/workflow/shared';
import { Badge, Button, DateText, PageHeader, StatusBadge } from '@/components/ui';
import { listQuery } from '@/lib/api';
import { ADJUSTMENT_REASONS, ADJUSTMENT_STATUSES, stockApi, type StockAdjustment } from '@/lib/api/stock';
import { useListParams } from '@/lib/hooks/use-url-state';
import { Can, useCan, useSession } from '@/lib/session';
import { sentenceCase } from '@/lib/utils';
import { StockNav } from './stock-nav';

const createSchema = z.object({
  stockLocationId: z.string().min(1, 'Choose the location'),
  itemModelId: z.string().min(1, 'Choose an item'),
  delta: z.coerce
    .number({ message: 'Enter a quantity' })
    .int('Use a whole number')
    .refine((n) => n !== 0, 'Cannot be zero'),
  reasonCode: z.enum(ADJUSTMENT_REASONS),
  note: reason(),
});

function CreateDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const qc = useQueryClient();
  const stores = useStockLocations();
  return (
    <DialogForm
      open={open}
      onOpenChange={onOpenChange}
      title="New stock adjustment"
      description="Small corrections apply at once. Larger ones wait for approval. Use a negative quantity to take stock off."
      schema={createSchema}
      defaultValues={{ stockLocationId: '', itemModelId: '', delta: 0, reasonCode: 'COUNT_CORRECTION', note: '' }}
      submitLabel="Create adjustment"
      successMessage="Adjustment created"
      onSubmit={async (v) => {
        await stockApi.createAdjustment(v);
        await qc.invalidateQueries({ queryKey: ['stock'] });
        await qc.invalidateQueries({ queryKey: ['approvals'] });
      }}
    >
      <SelectField name="stockLocationId" label="Location" required placeholder="Choose a location" options={stores.options} />
      <ConsumableField name="itemModelId" label="Item" required />
      <TextField name="delta" label="Change in quantity" type="number" inputMode="numeric" required className="max-w-40" hint="For example -3 for three missing." />
      <SelectField name="reasonCode" label="Reason code" required options={optionsOf(ADJUSTMENT_REASONS)} />
      <TextareaField name="note" label="Note" required rows={3} maxLength={1000} hint="At least 10 characters. Damaged or expired write-offs over the limit also need proof attached." />
    </DialogForm>
  );
}

const decisionSchema = z.object({ comment: z.string().trim().max(1000).optional() });
const rejectSchema = z.object({ comment: reason() });

function DecisionDialog({ adjustment, mode, onClose }: { adjustment: StockAdjustment | null; mode: 'APPROVE' | 'REJECT'; onClose: () => void }) {
  const qc = useQueryClient();
  const reject = mode === 'REJECT';
  return (
    <DialogForm
      open={!!adjustment}
      onOpenChange={(o) => !o && onClose()}
      title={`${reject ? 'Reject' : 'Approve'} adjustment ${adjustment ? `#${adjustment.number}` : ''}`}
      description={adjustment ? `${adjustment.delta > 0 ? '+' : ''}${adjustment.delta.toLocaleString('en-US')} x ${adjustment.itemModel.name} at ${adjustment.stockLocation.name}` : undefined}
      schema={reject ? rejectSchema : decisionSchema}
      defaultValues={{ comment: '' }}
      submitLabel={reject ? 'Reject' : 'Approve'}
      destructive={reject}
      successMessage={reject ? 'Adjustment rejected' : 'Adjustment approved'}
      onSubmit={async (v) => {
        if (!adjustment) return;
        await stockApi.decideAdjustment(adjustment.id, { decision: mode, comment: (v as { comment?: string }).comment?.trim() ?? '' });
        await qc.invalidateQueries({ queryKey: ['stock'] });
        await qc.invalidateQueries({ queryKey: ['approvals'] });
      }}
    >
      <TextareaField name="comment" label={reject ? 'Reason' : 'Comment'} required={reject} rows={3} maxLength={1000} hint={reject ? 'At least 10 characters.' : 'Optional.'} />
    </DialogForm>
  );
}

function Screen() {
  const { me } = useSession();
  const list = useListParams();
  const stores = useStockLocations();
  const canApprove = useCan('stock.approve');
  const [deciding, setDeciding] = useState<{ row: StockAdjustment; mode: 'APPROVE' | 'REJECT' } | null>(null);
  const [creating, setCreating] = useState(false);
  const query = useQuery({
    queryKey: ['stock', 'adjustments', list.params],
    queryFn: () => stockApi.adjustments(listQuery(list.params)),
    placeholderData: keepPreviousData,
  });
  const columns: Column<StockAdjustment>[] = [
    { key: 'number', header: 'No.', primary: true, cell: (r) => <span className="font-mono text-[12.5px]">#{r.number}</span> },
    { key: 'item', header: 'Item', cell: (r) => r.itemModel.name },
    { key: 'location', header: 'Location', cell: (r) => r.stockLocation.name },
    { key: 'delta', header: 'Change', align: 'right', cell: (r) => <span className="tnum">{`${r.delta > 0 ? '+' : ''}${r.delta.toLocaleString('en-US')}`}</span> },
    { key: 'reason', header: 'Reason', cell: (r) => <Badge>{sentenceCase(r.reasonCode)}</Badge> },
    { key: 'status', header: 'Status', cell: (r) => <StatusBadge value={r.status} /> },
    { key: 'by', header: 'Requested by', cell: (r) => r.requestedBy?.name ?? '-' },
    { key: 'createdAt', header: 'Created', cell: (r) => <DateText value={r.createdAt} /> },
  ];
  return (
    <>
      <PageHeader
        title="Stock adjustments"
        description="Corrections to what is on hand, with a reason on every one."
        actions={
          <Can perm="stock.adjust">
            <Button variant="primary" leftIcon={<Plus className="size-3.5" aria-hidden />} onClick={() => setCreating(true)}>
              New adjustment
            </Button>
          </Can>
        }
      />
      <StockNav />
      <DataTable
        caption="Stock adjustments"
        columns={columns}
        query={query}
        list={list}
        rowKey={(r) => r.id}
        rowActions={(r) => {
          if (!canApprove || r.status !== 'PENDING_APPROVAL') return [];
          const own = r.requestedBy?.id === me?.user.id;
          return [
            { key: 'approve', label: own ? 'Approve (not your own)' : 'Approve', disabled: own, onSelect: () => setDeciding({ row: r, mode: 'APPROVE' }) },
            { key: 'reject', label: 'Reject', disabled: own, danger: true, onSelect: () => setDeciding({ row: r, mode: 'REJECT' }) },
          ];
        }}
        empty={{ title: 'No adjustments', description: 'Corrections, write-offs and reversals show up here.' }}
        toolbar={
          <>
            <SelectFilter list={list} name="status" label="Status" options={ADJUSTMENT_STATUSES.map((s) => ({ value: s, label: sentenceCase(s) }))} />
            <SelectFilter list={list} name="stockLocationId" label="Location" options={stores.options} />
            <ClearFilters list={list} />
          </>
        }
      />
      <CreateDialog open={creating} onOpenChange={setCreating} />
      <DecisionDialog adjustment={deciding?.row ?? null} mode={deciding?.mode ?? 'APPROVE'} onClose={() => setDeciding(null)} />
    </>
  );
}

export function AdjustmentsScreen() {
  return (
    <Suspense>
      <Screen />
    </Suspense>
  );
}
