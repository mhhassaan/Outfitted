'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ClipboardCheck, Plus, ScanLine } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { z } from 'zod';
import { DataTable, MultiFilter, type Column } from '@/components/data-table';
import { TextareaField } from '@/components/forms/form';
import { Button, Card, CardBody, CardHeader, CardTitle, ConfirmDialog, DateText, EmptyState, ErrorState, Input, PageHeader, Skeleton, StatusBadge, notify } from '@/components/ui';
import { api } from '@/lib/api/client';
import { auditsApi, type AssetAudit } from '@/lib/api/assets';
import { listOptions } from '@/lib/api/lists';
import { useListParams } from '@/lib/hooks/use-url-state';
import { useCan } from '@/lib/session';
import { plural } from '@/lib/utils';
import { DialogForm } from './dialog-form';
import { LocationField } from './pickers';
import { optionalText } from './schema-parts';

function LocationName({ id }: { id: string }) {
  const q = useQuery({ queryKey: ['lookup', 'location', id], queryFn: () => api.get<{ name: string; path: string }>(`/locations/${id}`), staleTime: 5 * 60_000 });
  return <span title={q.data?.path}>{q.data?.name ?? '…'}</span>;
}

const openSchema = z.object({ locationId: z.string().min(1, 'Choose a floor or room'), note: optionalText(1000) });

/** Physical audit sessions (SCR in 3.4): list and open. */
export function AuditsScreen() {
  const router = useRouter();
  const list = useListParams({ sort: { field: 'startedAt', direction: 'desc' } });
  const query = useQuery(listOptions<AssetAudit>(['assets', 'audits'], '/asset-audits', list.params));
  const canAudit = useCan('assets.audit');
  const [creating, setCreating] = useState(false);
  if (!canAudit) return <EmptyState title="No access" description="You do not have permission to run physical audits." />;

  const columns: Column<AssetAudit>[] = [
    { key: 'location', header: 'Floor or room', primary: true, cell: (a) => <LocationName id={a.locationId} /> },
    { key: 'status', header: 'Status', cell: (a) => <StatusBadge value={a.status} /> },
    { key: 'started', header: 'Started', cell: (a) => <DateText value={a.startedAt} withTime /> },
    { key: 'expected', header: 'Expected', align: 'right', cell: (a) => <span className="tnum">{a.expectedCount}</span> },
    { key: 'counted', header: 'Scanned', align: 'right', cell: (a) => <span className="tnum">{a.countedCount}</span> },
    { key: 'accuracy', header: 'Accuracy', align: 'right', cell: (a) => <span className="tnum">{a.accuracyPercent ? `${a.accuracyPercent}%` : '—'}</span> },
  ];
  return (
    <>
      <PageHeader
        title="Physical audits"
        breadcrumbs={[{ label: 'Assets', href: '/assets' }, { label: 'Audits' }]}
        actions={
          <Button variant="primary" leftIcon={<Plus className="size-3.5" aria-hidden />} onClick={() => setCreating(true)}>
            Open an audit
          </Button>
        }
      />
      <DataTable
        caption="Physical audits"
        columns={columns}
        query={query}
        list={list}
        rowKey={(a) => a.id}
        onRowClick={(a) => router.push(`/assets/audits/${a.id}`)}
        toolbar={
          <MultiFilter
            list={list}
            name="status"
            label="Status"
            options={[
              { value: 'OPEN', label: 'Open' },
              { value: 'CLOSED', label: 'Closed' },
            ]}
          />
        }
        empty={{
          title: 'No audits yet',
          description: 'Open one for a floor or room, then scan every label you find.',
          action: (
            <Button variant="primary" onClick={() => setCreating(true)}>
              Open an audit
            </Button>
          ),
        }}
      />
      <DialogForm
        open={creating}
        onOpenChange={setCreating}
        title="Open an audit"
        description="Counts the assets expected in the floor or room. Then scan what you find."
        schema={openSchema}
        defaultValues={{ locationId: '', note: '' }}
        submitLabel="Open audit"
        onSubmit={async (v) => {
          const a = await auditsApi.open({ locationId: v.locationId, ...(v.note ? { note: v.note } : {}) });
          router.push(`/assets/audits/${a.id}`);
        }}
      >
        <LocationField name="locationId" label="Floor or room" required types={['FLOOR', 'ROOM']} />
        <TextareaField name="note" label="Note" rows={2} maxLength={1000} />
      </DialogForm>
    </>
  );
}

type Row = Record<string, unknown>;

function Section({ title, rows, empty, cols }: { title: string; rows: Row[]; empty: string; cols: { key: string; label: string; render?: (r: Row) => React.ReactNode }[] }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          {title} ({rows.length})
        </CardTitle>
      </CardHeader>
      {rows.length === 0 ? (
        <p className="p-4 text-[13px] text-fg-muted">{empty}</p>
      ) : (
        <div className="max-h-72 overflow-auto">
          <table className="w-full border-separate border-spacing-0 text-[13px]">
            <thead>
              <tr className="text-left text-xs text-fg-muted">
                {cols.map((c) => (
                  <th key={c.key} scope="col" className="sticky top-0 h-8 border-b border-border bg-surface-2 px-3 font-medium">
                    {c.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={String(r.id ?? r.assetId ?? i)}>
                  {cols.map((c) => (
                    <td key={c.key} className="border-b border-border px-3 py-1.5">
                      {c.render ? c.render(r) : String(r[c.key] ?? '—')}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

const tagCell = (r: Row) => <span className="font-mono">{String(r.tag)}</span>;

export function AuditDetailScreen({ id }: { id: string }) {
  const qc = useQueryClient();
  const canAudit = useCan('assets.audit');
  const q = useQuery({ queryKey: ['assets', 'audits', 'detail', id], queryFn: () => auditsApi.get(id), enabled: canAudit });
  const [tag, setTag] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [last, setLast] = useState<{ tag: string; result: string } | null>(null);
  const reload = () => qc.invalidateQueries({ queryKey: ['assets', 'audits'] });
  const scan = useMutation({
    mutationFn: (t: string) => auditsApi.scan(id, { tag: t, clientScanId: crypto.randomUUID() }),
    onSuccess: (r, t) => {
      setLast({ tag: t, result: String((r as { result?: string }).result ?? 'FOUND_OK') });
      setTag('');
      void reload();
    },
    onError: (e) => notify.error(e, 'Scan failed'),
  });
  const close = useMutation({
    mutationFn: () => auditsApi.close(id),
    onSuccess: () => {
      notify.success('Audit closed');
      setConfirm(false);
      void reload();
    },
    onError: (e) => notify.error(e, 'Could not close the audit'),
  });
  if (!canAudit) return <EmptyState title="No access" description="You do not have permission to run physical audits." />;
  if (q.isPending) return <Skeleton className="h-64 w-full" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const a = q.data;
  const open = a.status === 'OPEN';
  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: 'Assets', href: '/assets' }, { label: 'Audits', href: '/assets/audits' }, { label: 'Audit' }]}
        title={
          <span className="flex flex-wrap items-center gap-2">
            <LocationName id={a.locationId} /> <StatusBadge value={a.status} />
          </span>
        }
        description={a.note ?? undefined}
        actions={
          open && (
            <>
              <Link href="/scan" className="press inline-flex h-8 items-center gap-1.5 rounded-control border border-border-strong bg-surface px-3 text-[13px] font-medium">
                <ClipboardCheck className="size-3.5" aria-hidden /> Scan with camera
              </Link>
              <Button variant="primary" onClick={() => setConfirm(true)}>
                Close audit
              </Button>
            </>
          )
        }
      />
      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          ['Expected', a.expectedCount],
          ['Scanned', a.countedCount],
          ['Found in place', a.foundCount],
          ['Accuracy', a.accuracyPercent ? `${a.accuracyPercent}%` : '—'],
        ].map(([k, v]) => (
          <Card key={k}>
            <CardBody>
              <p className="text-xs text-fg-muted">{k}</p>
              <p className="text-xl font-semibold tnum">{v}</p>
            </CardBody>
          </Card>
        ))}
      </div>
      {open && (
        <form
          className="mb-4 flex max-w-lg gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (tag.trim()) scan.mutate(tag.trim().toUpperCase());
          }}
        >
          <Input
            aria-label="Asset tag"
            placeholder="Type or scan a tag, OFT-LAP-00012"
            className="h-10 flex-1 font-mono text-sm"
            value={tag}
            onChange={(e) => setTag(e.target.value)}
            autoComplete="off"
            autoCapitalize="characters"
          />
          <Button type="submit" variant="primary" size="lg" loading={scan.isPending} leftIcon={<ScanLine className="size-4" aria-hidden />}>
            Scan
          </Button>
        </form>
      )}
      {last && (
        <p role="status" className="mb-4 text-[13px]">
          <span className="font-mono">{last.tag}</span>: <StatusBadge value={last.result} />
        </p>
      )}
      <div className="grid gap-4 lg:grid-cols-2">
        <Section
          title="Missing"
          rows={(a.missing ?? []) as Row[]}
          empty={open ? 'Everything expected is scanned so far.' : 'Nothing is missing.'}
          cols={[
            { key: 'tag', label: 'Tag', render: tagCell },
            { key: 'model', label: 'Model' },
            { key: 'status', label: 'Status', render: (r) => <StatusBadge value={String(r.status)} /> },
          ]}
        />
        <Section
          title="Wrong place"
          rows={(a.wrongPlace ?? []) as Row[]}
          empty="No asset was found in the wrong place."
          cols={[
            { key: 'tag', label: 'Tag', render: tagCell },
            { key: 'model', label: 'Model' },
            { key: 'registeredLocation', label: 'Registered in' },
          ]}
        />
        <Section
          title="Not in the register"
          rows={(a.unregistered ?? []) as Row[]}
          empty="Every scanned tag is registered."
          cols={[
            { key: 'tag', label: 'Tag', render: tagCell },
            { key: 'scannedAt', label: 'Scanned', render: (r) => <DateText value={String(r.scannedAt)} withTime /> },
          ]}
        />
        <Section
          title="All scans"
          rows={[...((a.scans ?? []) as Row[])].reverse()}
          empty="Nothing scanned yet."
          cols={[
            { key: 'tag', label: 'Tag', render: tagCell },
            { key: 'result', label: 'Result', render: (r) => <StatusBadge value={String(r.result)} /> },
            { key: 'scannedAt', label: 'Time', render: (r) => <DateText value={String(r.scannedAt)} withTime /> },
          ]}
        />
      </div>
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title="Close this audit?"
        description={`${plural(a.expectedCount - a.foundCount, 'expected asset')} not found in place will be listed as missing. A closed audit cannot take more scans.`}
        confirmLabel="Close audit"
        loading={close.isPending}
        onConfirm={() => close.mutate()}
      />
    </>
  );
}
