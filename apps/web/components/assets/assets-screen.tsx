'use client';

import { useQuery } from '@tanstack/react-query';
import { Columns3, Download, Plus, Printer, ArrowRightLeft, ListChecks, Tag } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { ClearFilters, DataTable, MultiFilter, SearchFilter, type Column } from '@/components/data-table';
import { DisposalPendingBadge } from '@/components/disposals/disposal-pending-badge';
import { Button, Checkbox, DateText, Money, PageHeader, Popover, StatusBadge, notify } from '@/components/ui';
import type { MenuEntryDef } from '@/components/ui';
import { ASSET_CONDITIONS, ASSET_STATUSES, MAX_BULK, assetsApi, lookupsApi, saveBlob, type Asset } from '@/lib/api/assets';
import { listOptions } from '@/lib/api/lists';
import { useListParams, useUrlState } from '@/lib/hooks/use-url-state';
import { Can, useCan } from '@/lib/session';
import { cn, plural, sentenceCase } from '@/lib/utils';
import { AssignDialog, ReturnDialog, ReturnReceiptDialog, TransferDialog } from './assignment-dialogs';
import { HolderFilter, LocationFilter, WarrantyFilter } from './filters';
import { MoveDialog, StatusDialog } from './move-status-dialogs';
import type { Assignment } from '@/lib/api/assets';

const COLS_KEY = 'ims.assets.columns';
const OPTIONAL = [
  { key: 'category', label: 'Category', on: true },
  { key: 'serial', label: 'Serial', on: true },
  { key: 'condition', label: 'Condition', on: true },
  { key: 'location', label: 'Location', on: true },
  { key: 'holder', label: 'Holder', on: true },
  { key: 'warrantyEnd', label: 'Warranty end', on: true },
  { key: 'purchaseDate', label: 'Purchase date', on: false },
  { key: 'purchaseCost', label: 'Purchase cost', on: true, cost: true },
  { key: 'bookValue', label: 'Book value', on: false, cost: true },
  { key: 'labels', label: 'Labels printed', on: false },
] as const;

type Dialog = { kind: 'assign' | 'transfer' | 'return' | 'move' | 'status'; assets: Asset[] } | null;

export function AssetsScreen() {
  const router = useRouter();
  const url = useUrlState();
  const list = useListParams({ sort: { field: 'tag', direction: 'asc' } });
  const canCost = useCan(['assets.cost.read', 'reports.finance']);
  const canAssign = useCan('assets.assign');
  const canUpdate = useCan('assets.update');
  const canLabel = useCan('assets.label');
  const canCreate = useCan('assets.create');

  // custom field filters live in the URL as customFields[key]=value
  const cf = useMemo(() => {
    const out: Record<string, string> = {};
    url.search.forEach((v, k) => {
      const m = /^customFields\[([A-Za-z0-9_]+)\]$/.exec(k);
      if (m && v) out[`customFields[${m[1]}]`] = v;
    });
    return out;
  }, [url.search]);
  const query = useQuery(listOptions<Asset>(['assets'], '/assets', list.params, cf));

  const categories = useQuery({ queryKey: ['lookup', 'categories'], queryFn: lookupsApi.categories, staleTime: 5 * 60_000 });

  const [visible, setVisible] = useState<Record<string, boolean>>(() => Object.fromEntries(OPTIONAL.map((c) => [c.key, c.on])));
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(COLS_KEY) ?? 'null');
      if (saved) setVisible((v) => ({ ...v, ...saved }));
    } catch {
      /* ignore a broken saved value */
    }
  }, []);
  const toggleCol = (key: string, on: boolean) =>
    setVisible((v) => {
      const next = { ...v, [key]: on };
      localStorage.setItem(COLS_KEY, JSON.stringify(next));
      return next;
    });

  const [dialog, setDialog] = useState<Dialog>(null);
  const [receipt, setReceipt] = useState<{ asset: Asset; assignment: Assignment } | null>(null);
  const [exporting, setExporting] = useState(false);

  const all: Column<Asset>[] = [
    {
      key: 'tag',
      header: 'Tag',
      sortable: true,
      primary: true,
      cell: (a) => (
        <span className="flex flex-wrap items-center gap-1.5">
          <Link href={`/assets/${a.id}`} className="font-mono font-medium text-accent hover:underline">
            {a.tag}
          </Link>
          {a.disposalPending && <DisposalPendingBadge />}
        </span>
      ),
    },
    {
      key: 'model',
      header: 'Model',
      sortable: true,
      className: 'max-w-64',
      cell: (a) => (
        <span className="block truncate" title={`${a.itemModel.manufacturer ?? ''} ${a.itemModel.name}`}>
          {[a.itemModel.manufacturer, a.itemModel.name].filter(Boolean).join(' ')}
        </span>
      ),
    },
    { key: 'category', header: 'Category', cell: (a) => a.itemModel.categoryName },
    { key: 'serial', header: 'Serial', cell: (a) => <span className="font-mono text-xs">{a.serial ?? '—'}</span> },
    { key: 'status', header: 'Status', sortable: true, cell: (a) => <StatusBadge value={a.status} /> },
    { key: 'condition', header: 'Condition', sortable: true, cell: (a) => <StatusBadge value={a.condition} /> },
    {
      key: 'location',
      header: 'Location',
      sortable: true,
      className: 'max-w-56',
      cell: (a) => (
        <span className="block truncate" title={a.location?.path}>
          {a.location?.name ?? '—'}
        </span>
      ),
    },
    {
      key: 'holder',
      header: 'Holder',
      className: 'max-w-48',
      cell: (a) => (a.currentHolder ? <span className="block truncate">{a.currentHolder.name}</span> : <span className="text-fg-subtle">—</span>),
    },
    { key: 'warrantyEnd', header: 'Warranty end', sortable: true, cell: (a) => <DateText value={a.warrantyEnd} /> },
    { key: 'purchaseDate', header: 'Purchase date', sortable: true, cell: (a) => <DateText value={a.purchaseDate} /> },
    { key: 'purchaseCost', header: 'Purchase cost', sortable: true, align: 'right', cell: (a) => <Money value={a.purchaseCost} currency={a.currency} restricted={a.costMasked} /> },
    { key: 'bookValue', header: 'Book value', align: 'right', cell: (a) => <Money value={a.bookValue} currency={a.currency} restricted={a.costMasked} /> },
    { key: 'labels', header: 'Labels', align: 'right', cell: (a) => <span className="tnum">{a.labelPrintCount}</span> },
  ];
  const columns = all.filter((c) => {
    const opt = OPTIONAL.find((o) => o.key === c.key);
    if (!opt) return true;
    if ('cost' in opt && opt.cost && !canCost) return false;
    return visible[c.key];
  });

  const open = (kind: NonNullable<Dialog>['kind'], assets: Asset[]) => setDialog({ kind, assets });
  const rowActions = (a: Asset): MenuEntryDef[] => {
    const e: MenuEntryDef[] = [{ key: 'view', label: 'View', onSelect: () => router.push(`/assets/${a.id}`) }];
    if (canUpdate) e.push({ key: 'edit', label: 'Edit', onSelect: () => router.push(`/assets/${a.id}/edit`) });
    if (canAssign) {
      if (a.status === 'IN_STOCK' && !a.disposalPending) e.push({ key: 'assign', label: 'Assign…', onSelect: () => open('assign', [a]) });
      if (a.status === 'ASSIGNED' && !a.disposalPending) {
        e.push({ key: 'transfer', label: 'Transfer…', onSelect: () => open('transfer', [a]) });
        e.push({ key: 'return', label: 'Return…', onSelect: () => open('return', [a]) });
      }
      if (!a.currentHolder) e.push({ key: 'move', label: 'Move…', onSelect: () => open('move', [a]) });
    }
    if (canLabel) e.push({ key: 'label', label: 'Print label', onSelect: () => router.push(`/assets/labels?ids=${a.id}`) });
    return e;
  };

  const exportCsv = async () => {
    setExporting(true);
    try {
      const filter = Object.fromEntries(Object.entries(list.params.filters).map(([k, v]) => [k, v.join(',')]));
      const customFields = Object.fromEntries(Object.entries(cf).map(([k, v]) => [k.slice(13, -1), v]));
      const blob = await assetsApi.exportCsv({
        ...(list.params.q ? { q: list.params.q } : {}),
        ...(list.params.sort ? { sort: `${list.params.sort.field}:${list.params.sort.direction}` } : {}),
        filter,
        customFields,
      });
      saveBlob(blob, 'assets.csv');
    } catch (e) {
      notify.error(e, 'Export failed');
    } finally {
      setExporting(false);
    }
  };

  const needsLabel = list.params.filters.needsLabel?.[0] === 'true';
  const total = query.data?.total;

  return (
    <>
      <PageHeader
        title="Assets"
        description={total !== undefined ? `${plural(total, 'asset')} in your register.` : undefined}
        actions={
          <>
            {canLabel && (
              <Button
                variant={needsLabel ? 'primary' : 'secondary'}
                leftIcon={<Tag className="size-3.5" aria-hidden />}
                onClick={() => list.setFilter('needsLabel', needsLabel ? null : 'true')}
                aria-pressed={needsLabel}
              >
                Needs label
              </Button>
            )}
            <Can perm="assets.import">
              <Link href="/imports" className={cn('press inline-flex h-8 items-center rounded-control border border-border-strong bg-surface px-3 text-[13px] font-medium hover:bg-surface-2')}>
                Import CSV
              </Link>
            </Can>
            <Button leftIcon={<Download className="size-3.5" aria-hidden />} loading={exporting} onClick={() => void exportCsv()}>
              Export CSV
            </Button>
            {canCreate && (
              <Link href="/assets/new" className="press inline-flex h-8 items-center gap-1.5 rounded-control bg-accent px-3 text-[13px] font-medium text-accent-fg hover:bg-accent-hover">
                <Plus className="size-3.5" aria-hidden /> New asset
              </Link>
            )}
          </>
        }
      />
      <DataTable
        caption="Assets"
        columns={columns}
        query={query}
        list={list}
        rowKey={(a) => a.id}
        rowActions={rowActions}
        onRowClick={(a) => router.push(`/assets/${a.id}`)}
        empty={{
          title: 'No assets yet',
          description: 'Register the first asset, or import a CSV file.',
          action: canCreate ? (
            <Link href="/assets/new" className="press inline-flex h-8 items-center rounded-control bg-accent px-3 text-[13px] font-medium text-accent-fg">
              New asset
            </Link>
          ) : undefined,
        }}
        selectionActions={(rows) => {
          const over = rows.length > MAX_BULK;
          return (
            <>
              {over && <span className="text-xs text-danger-fg">At most {MAX_BULK} at a time</span>}
              {canAssign && (
                <Button size="sm" disabled={over} leftIcon={<ArrowRightLeft className="size-3.5" aria-hidden />} onClick={() => open('move', rows)}>
                  Move
                </Button>
              )}
              {canAssign && canUpdate && (
                <Button size="sm" disabled={over} leftIcon={<ListChecks className="size-3.5" aria-hidden />} onClick={() => open('status', rows)}>
                  Change status
                </Button>
              )}
              {canLabel && (
                <Button size="sm" disabled={over} leftIcon={<Printer className="size-3.5" aria-hidden />} onClick={() => router.push(`/assets/labels?ids=${rows.map((r) => r.id).join(',')}`)}>
                  Print labels
                </Button>
              )}
            </>
          );
        }}
        toolbar={
          <>
            <SearchFilter list={list} placeholder="Search tag, serial or model" />
            <MultiFilter list={list} name="status" label="Status" options={ASSET_STATUSES.map((s) => ({ value: s, label: sentenceCase(s) }))} />
            <MultiFilter list={list} name="condition" label="Condition" options={ASSET_CONDITIONS.map((s) => ({ value: s, label: sentenceCase(s) }))} />
            <MultiFilter list={list} name="categoryId" label="Category" options={(categories.data?.items ?? []).map((c) => ({ value: c.id, label: c.parentId ? `— ${c.name}` : c.name }))} />
            <LocationFilter list={list} />
            <HolderFilter list={list} />
            <WarrantyFilter list={list} />
            <ClearFilters list={list} />
            <Popover
              align="end"
              className="w-56"
              trigger={
                <Button className="ml-auto" leftIcon={<Columns3 className="size-3.5" aria-hidden />}>
                  Columns
                </Button>
              }
            >
              <fieldset className="flex flex-col gap-2">
                <legend className="sr-only">Columns</legend>
                {OPTIONAL.filter((o) => !('cost' in o && o.cost) || canCost).map((o) => (
                  <Checkbox key={o.key} label={o.label} checked={!!visible[o.key]} onCheckedChange={(on) => toggleCol(o.key, on)} />
                ))}
              </fieldset>
            </Popover>
          </>
        }
      />
      {dialog?.kind === 'assign' && <AssignDialog asset={dialog.assets[0]} open onOpenChange={(o) => !o && setDialog(null)} />}
      {dialog?.kind === 'transfer' && <TransferDialog asset={dialog.assets[0]} open onOpenChange={(o) => !o && setDialog(null)} />}
      {dialog?.kind === 'return' && (
        <ReturnDialog asset={dialog.assets[0]} open onOpenChange={(o) => !o && setDialog(null)} onDone={(assignment) => setReceipt({ asset: dialog.assets[0], assignment })} />
      )}
      {dialog?.kind === 'move' && <MoveDialog assets={dialog.assets} open onOpenChange={(o) => !o && setDialog(null)} />}
      {dialog?.kind === 'status' && <StatusDialog assets={dialog.assets} open onOpenChange={(o) => !o && setDialog(null)} />}
      {receipt && <ReturnReceiptDialog asset={receipt.asset} assignment={receipt.assignment} onOpenChange={() => setReceipt(null)} />}
    </>
  );
}
