'use client';

import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { z } from 'zod';
import { DialogForm } from '@/components/assets/dialog-form';
import { ClearFilters, DataTable, type Column } from '@/components/data-table';
import { SelectFilter } from '@/components/domain/people/shared';
import { SelectField, TextField } from '@/components/forms/form';
import { ScreenSkeleton, useStockLocations } from '@/components/workflow/shared';
import { Button, Card, ConfirmDialog, DateText, ErrorState, Input, PageHeader, StatusBadge, notify } from '@/components/ui';
import { listQuery } from '@/lib/api';
import { COUNT_STATUSES, stockApi, type StockCount } from '@/lib/api/stock';
import { useListParams } from '@/lib/hooks/use-url-state';
import { Can } from '@/lib/session';
import { sentenceCase } from '@/lib/utils';
import { StockNav } from './stock-nav';

const monthLabel = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-GB', { timeZone: 'Asia/Karachi', month: 'long', year: 'numeric' }) : '-');
const thisMonth = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Karachi' }).slice(0, 7);

const createSchema = z.object({ stockLocationId: z.string().min(1, 'Choose the location'), month: z.string().regex(/^\d{4}-\d{2}$/, 'Choose a month') });

function Screen() {
  const router = useRouter();
  const list = useListParams();
  const stores = useStockLocations();
  const [creating, setCreating] = useState(false);
  const query = useQuery({
    queryKey: ['stock', 'counts', list.params],
    queryFn: () => stockApi.counts(listQuery(list.params)),
    placeholderData: keepPreviousData,
  });
  const columns: Column<StockCount>[] = [
    { key: 'month', header: 'Month', primary: true, cell: (r) => monthLabel(r.periodMonth) },
    { key: 'location', header: 'Location', cell: (r) => r.stockLocation.name },
    { key: 'status', header: 'Status', cell: (r) => <StatusBadge value={r.status} /> },
    { key: 'lines', header: 'Items', align: 'right', cell: (r) => <span className="tnum">{r.lineCount || '-'}</span> },
    { key: 'by', header: 'Counted by', cell: (r) => r.countedBy?.name ?? '-' },
    { key: 'started', header: 'Started', cell: (r) => <DateText value={r.startedAt} /> },
  ];
  return (
    <>
      <PageHeader
        title="Stock counts"
        description="Monthly counts per location. Differences become adjustments when you submit."
        actions={
          <Can perm="stock.count">
            <Button variant="primary" leftIcon={<Plus className="size-3.5" aria-hidden />} onClick={() => setCreating(true)}>
              Start a count
            </Button>
          </Can>
        }
      />
      <StockNav />
      <DataTable
        caption="Stock counts"
        columns={columns}
        query={query}
        list={list}
        rowKey={(r) => r.id}
        onRowClick={(r) => router.push(`/stock/counts/${r.id}`)}
        rowActions={(r) => [{ key: 'open', label: r.status === 'OPEN' ? 'Continue count' : 'View count', href: `/stock/counts/${r.id}` }]}
        empty={{ title: 'No counts yet', description: 'Start this month\u2019s count for a store or pantry.' }}
        toolbar={
          <>
            <SelectFilter list={list} name="stockLocationId" label="Location" options={stores.options} />
            <SelectFilter list={list} name="status" label="Status" options={COUNT_STATUSES.map((s) => ({ value: s, label: sentenceCase(s) }))} />
            <ClearFilters list={list} />
          </>
        }
      />
      <DialogForm
        open={creating}
        onOpenChange={setCreating}
        title="Start a stock count"
        description="Expected quantities are filled in from the ledger. Only one count can be open per location."
        schema={createSchema}
        defaultValues={{ stockLocationId: '', month: thisMonth() }}
        submitLabel="Start count"
        onSubmit={async (v) => {
          const c = await stockApi.createCount(v);
          if (c.id) router.push(`/stock/counts/${c.id}`);
        }}
      >
        <SelectField name="stockLocationId" label="Location" required placeholder="Choose a location" options={stores.options} />
        <TextField name="month" label="Month" type="month" required className="max-w-48" />
      </DialogForm>
    </>
  );
}

export function StockCountsScreen() {
  return (
    <Suspense>
      <Screen />
    </Suspense>
  );
}

// ---- detail (SCR-41) ----------------------------------------------------------------------------------------------

export function StockCountDetailScreen({ id }: { id: string }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['stock', 'counts', id], queryFn: () => stockApi.count(id) });
  const [counted, setCounted] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [confirm, setConfirm] = useState(false);

  useEffect(() => {
    if (!q.data) return;
    setCounted(Object.fromEntries(q.data.lines.map((l) => [l.id, l.countedQty === null ? '' : String(l.countedQty)])));
    setNotes(Object.fromEntries(q.data.lines.map((l) => [l.id, l.note ?? ''])));
  }, [q.data]);

  if (q.isLoading)
    return (
      <>
        <PageHeader title="Stock count" />
        <ScreenSkeleton rows={6} />
      </>
    );
  if (q.isError || !q.data) return <ErrorState error={q.error} onRetry={() => void q.refetch()} title="Could not load this count" />;
  const c = q.data;
  const editable = c.status === 'OPEN';
  const invalid = (v: string) => v !== '' && !/^\d{1,9}$/.test(v);
  const entered = c.lines.filter((l) => counted[l.id] !== undefined && counted[l.id] !== '').length;
  const anyInvalid = c.lines.some((l) => invalid(counted[l.id] ?? ''));

  const payload = () =>
    c.lines
      .filter((l) => counted[l.id] !== undefined && counted[l.id] !== '')
      .map((l) => ({ lineId: l.id, countedQty: Number(counted[l.id]), ...(notes[l.id]?.trim() ? { note: notes[l.id].trim() } : {}) }));

  async function save(): Promise<boolean> {
    setSaving(true);
    try {
      await stockApi.saveCountLines(c.id, payload());
      await qc.invalidateQueries({ queryKey: ['stock', 'counts'] });
      return true;
    } catch (e) {
      notify.error(e);
      return false;
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <PageHeader
        title={`Count: ${c.stockLocation.name}, ${monthLabel(c.periodMonth)}`}
        breadcrumbs={[{ label: 'Stock', href: '/stock' }, { label: 'Counts', href: '/stock/counts' }, { label: monthLabel(c.periodMonth) }]}
        description={editable ? 'Enter what you counted on the shelf. Leave a line empty if you did not count it.' : 'This count is closed. Differences went to adjustments.'}
        actions={
          editable && (
            <>
              <Button onClick={() => void save().then((ok) => ok && notify.success('Count saved'))} loading={saving} disabled={anyInvalid}>
                Save
              </Button>
              <Button variant="primary" onClick={() => setConfirm(true)} disabled={anyInvalid || entered === 0}>
                Submit count
              </Button>
            </>
          )
        }
      />
      <StockNav />
      <div className="mb-3 flex items-center gap-2 text-[13px]">
        <StatusBadge value={c.status} />
        <span className="text-fg-muted tnum">
          {entered} of {c.lines.length} counted
        </span>
      </div>
      <Card className="overflow-x-auto">
        <table className="w-full min-w-[34rem] text-[13px]">
          <caption className="sr-only">Count lines</caption>
          <thead>
            <tr className="border-b border-border text-left text-xs text-fg-muted">
              <th scope="col" className="px-3 py-2 font-medium">
                Item
              </th>
              <th scope="col" className="px-3 py-2 text-right font-medium">
                Expected
              </th>
              <th scope="col" className="px-3 py-2 text-right font-medium">
                Counted
              </th>
              <th scope="col" className="px-3 py-2 text-right font-medium">
                Difference
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                Note
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {c.lines.map((l) => {
              const v = counted[l.id] ?? '';
              const diff = editable ? (v === '' || invalid(v) ? null : Number(v) - l.expectedQty) : l.variance;
              return (
                <tr key={l.id}>
                  <td className="px-3 py-1.5">{l.itemModel.name}</td>
                  <td className="px-3 py-1.5 text-right tnum">{l.expectedQty.toLocaleString('en-US')}</td>
                  <td className="px-3 py-1.5 text-right">
                    {editable ? (
                      <Input
                        aria-label={`Counted quantity for ${l.itemModel.name}`}
                        aria-invalid={invalid(v) || undefined}
                        inputMode="numeric"
                        className="ml-auto w-24 text-right tnum"
                        value={v}
                        onChange={(e) => setCounted((s) => ({ ...s, [l.id]: e.target.value.trim() }))}
                      />
                    ) : (
                      <span className="tnum">{l.countedQty === null ? '-' : l.countedQty.toLocaleString('en-US')}</span>
                    )}
                  </td>
                  <td className={`px-3 py-1.5 text-right tnum ${diff ? 'font-medium text-warning-fg' : ''}`}>{diff === null ? '-' : `${diff > 0 ? '+' : ''}${diff.toLocaleString('en-US')}`}</td>
                  <td className="px-3 py-1.5">
                    {editable ? (
                      <Input aria-label={`Note for ${l.itemModel.name}`} maxLength={200} value={notes[l.id] ?? ''} onChange={(e) => setNotes((s) => ({ ...s, [l.id]: e.target.value }))} />
                    ) : (
                      (l.note ?? '-')
                    )}
                  </td>
                </tr>
              );
            })}
            {c.lines.length === 0 && (
              <tr>
                <td colSpan={5} className="px-3 py-6 text-center text-fg-muted">
                  This count has no items. Stock must be received into this location first.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </Card>
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title="Submit this count?"
        description="Every difference becomes a stock adjustment. Larger ones wait for approval. You cannot edit the count after this."
        confirmLabel="Submit count"
        loading={saving}
        onConfirm={async () => {
          if (!(await save())) return;
          setSaving(true);
          try {
            await stockApi.submitCount(c.id);
            await qc.invalidateQueries({ queryKey: ['stock'] });
            await qc.invalidateQueries({ queryKey: ['approvals'] });
            notify.success('Count submitted');
            setConfirm(false);
          } catch (e) {
            notify.error(e);
          } finally {
            setSaving(false);
          }
        }}
      />
    </>
  );
}
