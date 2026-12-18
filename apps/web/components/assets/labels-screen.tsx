'use client';

import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Printer, Tag, X } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { useMemo, useState } from 'react';
import { Button, Card, CardBody, CardHeader, CardTitle, DateText, EmptyState, ErrorState, IconButton, PageHeader, Skeleton, notify } from '@/components/ui';
import { Textarea } from '@/components/ui/input';
import { Field } from '@/components/ui/field';
import { MAX_BULK, assetsApi, saveBlob, type Asset, type LabelLayout } from '@/lib/api/assets';
import { useCan } from '@/lib/session';
import { cn, plural } from '@/lib/utils';

const LAYOUTS: { value: LabelLayout; title: string; text: string; cols: number }[] = [
  { value: 'A4-3x8', title: 'A4 sheet, 3 by 8', text: '24 labels on one A4 page', cols: 3 },
  { value: 'ROLL-50x25', title: 'Roll, 50 by 25 mm', text: 'One label per page for a label printer', cols: 1 },
];

/** SCR-18: choose assets and a layout, preview, print or download the PDF. A reprint needs a reason. */
export function LabelsScreen() {
  const sp = useSearchParams();
  const canLabel = useCan('assets.label');
  const initial = useMemo(
    () =>
      (sp.get('ids') ?? '')
        .split(',')
        .filter((x) => /^[0-9a-f-]{36}$/i.test(x))
        .slice(0, MAX_BULK),
    [sp],
  );
  const [ids, setIds] = useState<string[]>(initial);
  const [layout, setLayout] = useState<LabelLayout>('A4-3x8');
  const [reprintReason, setReason] = useState('');
  const [busy, setBusy] = useState<'print' | 'download' | null>(null);
  const qc = useQueryClient();

  const rows = useQueries({ queries: ids.map((id) => ({ queryKey: ['assets', 'detail', id], queryFn: () => assetsApi.get(id), staleTime: 30_000 })) });
  const assets = rows.map((r) => r.data).filter((a): a is Asset => !!a);
  const loading = rows.some((r) => r.isPending);
  const failed = rows.find((r) => r.isError);
  const reprints = assets.filter((a) => a.labelPrintCount > 0);
  const needReason = reprints.length > 0;
  const reasonOk = !needReason || reprintReason.trim().length >= 10;

  const shortcut = useQuery({ queryKey: ['assets', 'needs-label-ids'], queryFn: () => assetsApi.list({ 'filter[needsLabel]': 'true', pageSize: 100, sort: 'tag:asc' }), enabled: canLabel });
  const addNeeds = () => setIds((cur) => [...new Set([...cur, ...(shortcut.data?.items ?? []).map((a) => a.id)])].slice(0, MAX_BULK));

  const run = async (mode: 'print' | 'download') => {
    setBusy(mode);
    try {
      const blob = await assetsApi.labelsPdf({ ids, layout, ...(needReason ? { reprintReason: reprintReason.trim() } : {}) });
      if (mode === 'download') saveBlob(blob, 'asset-labels.pdf');
      else {
        const url = URL.createObjectURL(blob);
        const w = window.open(url, '_blank');
        if (!w) saveBlob(blob, 'asset-labels.pdf');
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
      }
      setReason('');
      void qc.invalidateQueries({ queryKey: ['assets'] });
      notify.success(`${plural(ids.length, 'label')} ${mode === 'print' ? 'ready to print' : 'downloaded'}`);
    } catch (e) {
      notify.error(e, 'Could not make the labels');
    } finally {
      setBusy(null);
    }
  };

  if (!canLabel) return <EmptyState title="No access" description="You do not have permission to print labels." />;
  const cols = LAYOUTS.find((l) => l.value === layout)?.cols ?? 3;

  return (
    <>
      <PageHeader title="Print labels" breadcrumbs={[{ label: 'Assets', href: '/assets' }, { label: 'Labels' }]} description="QR labels open the asset when scanned. Each print is counted." />
      <div className="grid gap-4 lg:grid-cols-[1fr_22rem]">
        <div className="flex min-w-0 flex-col gap-4">
          <Card>
            <CardHeader>
              <CardTitle>Selected assets ({ids.length})</CardTitle>
              <Button size="sm" leftIcon={<Tag className="size-3.5" aria-hidden />} onClick={addNeeds} disabled={!shortcut.data?.items.length}>
                Add all that need a label{shortcut.data ? ` (${shortcut.data.total})` : ''}
              </Button>
            </CardHeader>
            <CardBody className="p-0">
              {ids.length === 0 ? (
                <EmptyState title="No assets selected" description="Select assets in the list and choose Print labels, or add the ones that never had a label." />
              ) : failed ? (
                <ErrorState error={failed.error} />
              ) : (
                <ul className="max-h-96 divide-y divide-border overflow-y-auto">
                  {ids.map((id, i) => {
                    const a = rows[i]?.data;
                    return (
                      <li key={id} className="flex items-center gap-3 px-4 py-2 text-[13px]">
                        {a ? (
                          <>
                            <span className="w-32 shrink-0 font-mono">{a.tag}</span>
                            <span className="min-w-0 flex-1 truncate">{a.itemModel.name}</span>
                            <span className="shrink-0 text-xs text-fg-muted tnum">
                              {a.labelPrintCount === 0 ? (
                                'Never printed'
                              ) : (
                                <>
                                  Printed {a.labelPrintCount}× · <DateText value={a.labelPrintedAt} />
                                </>
                              )}
                            </span>
                          </>
                        ) : (
                          <Skeleton className="h-4 flex-1" />
                        )}
                        <IconButton label={`Remove ${a?.tag ?? 'asset'}`} size="sm" onClick={() => setIds(ids.filter((x) => x !== id))}>
                          <X className="size-4" aria-hidden />
                        </IconButton>
                      </li>
                    );
                  })}
                </ul>
              )}
            </CardBody>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Preview</CardTitle>
            </CardHeader>
            <CardBody>
              {assets.length === 0 ? (
                <p className="text-[13px] text-fg-muted">The labels appear here.</p>
              ) : (
                <Preview assets={assets.slice(0, layout === 'A4-3x8' ? 24 : 3)} cols={cols} roll={layout === 'ROLL-50x25'} more={assets.length - (layout === 'A4-3x8' ? 24 : 3)} />
              )}
            </CardBody>
          </Card>
        </div>
        <Card className="h-fit lg:sticky lg:top-4">
          <CardHeader>
            <CardTitle>Layout</CardTitle>
          </CardHeader>
          <CardBody className="flex flex-col gap-3">
            <div role="radiogroup" aria-label="Label layout" className="flex flex-col gap-2">
              {LAYOUTS.map((l) => (
                <label
                  key={l.value}
                  className={cn(
                    'flex cursor-pointer items-start gap-2 rounded-control border p-3 text-[13px]',
                    layout === l.value ? 'border-accent bg-accent-soft' : 'border-border hover:bg-surface-2',
                  )}
                >
                  <input type="radio" name="layout" className="mt-0.5 accent-[var(--accent)]" checked={layout === l.value} onChange={() => setLayout(l.value)} />
                  <span>
                    <span className="block font-medium">{l.title}</span>
                    <span className="text-xs text-fg-muted">{l.text}</span>
                  </span>
                </label>
              ))}
            </div>
            {needReason && (
              <Field label="Reason for reprinting" required hint={`${plural(reprints.length, 'asset')} had a label printed before. At least 10 characters.`}>
                {({ id, describedBy }) => <Textarea id={id} aria-describedby={describedBy} rows={2} maxLength={1000} value={reprintReason} onChange={(e) => setReason(e.target.value)} />}
              </Field>
            )}
            <div className="flex flex-wrap gap-2">
              <Button
                variant="primary"
                className="flex-1"
                leftIcon={<Printer className="size-3.5" aria-hidden />}
                loading={busy === 'print'}
                disabled={ids.length === 0 || loading || !reasonOk || busy !== null}
                onClick={() => void run('print')}
              >
                Print
              </Button>
              <Button
                className="flex-1"
                leftIcon={<Download className="size-3.5" aria-hidden />}
                loading={busy === 'download'}
                disabled={ids.length === 0 || loading || !reasonOk || busy !== null}
                onClick={() => void run('download')}
              >
                Download PDF
              </Button>
            </div>
          </CardBody>
        </Card>
      </div>
    </>
  );
}

function Preview({ assets, cols, roll, more }: { assets: Asset[]; cols: number; roll: boolean; more: number }) {
  const qrs = useQueries({ queries: assets.map((a) => ({ queryKey: ['assets', 'label', a.id], queryFn: () => assetsApi.label(a.id), staleTime: 5 * 60_000 })) });
  return (
    <>
      <div className={cn('grid gap-2', roll ? 'max-w-xs' : 'max-w-2xl')} style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
        {assets.map((a, i) => (
          <div key={a.id} className="flex items-center gap-2 rounded-[4px] border border-dashed border-border-strong bg-white p-1.5 text-black" style={{ aspectRatio: '2 / 1' }}>
            {qrs[i].data ? <img src={qrs[i].data.qrDataUrl} alt="" className="h-full shrink-0" /> : <Skeleton className="size-full max-w-[40%]" />}
            <div className="min-w-0 text-[10px] leading-tight">
              <p className="truncate font-mono font-semibold">{a.tag}</p>
              <p className="line-clamp-2 break-words">{a.itemModel.name}</p>
            </div>
          </div>
        ))}
      </div>
      {more > 0 && <p className="mt-2 text-xs text-fg-muted">and {plural(more, 'more label')} in the PDF</p>}
    </>
  );
}
