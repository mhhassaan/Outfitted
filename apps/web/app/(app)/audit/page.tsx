'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Download, Layers, Search, ShieldAlert } from 'lucide-react';
import { Suspense, useEffect, useState } from 'react';
import { AuditList } from '@/components/domain/audit/entries';
import { karachiDate, karachiStart } from '@/components/domain/audit/format';
import { ChainBanner } from '@/components/domain/audit/chain-banner';
import { AuditNav } from '@/components/domain/audit/nav';
import { readPaging, UrlPager } from '@/components/domain/audit/pager';
import { RequireAccess } from '@/components/domain/require-access';
import { PersonPicker } from '@/components/domain/people/shared';
import { Button, Checkbox, EmptyState, ErrorState, Field, Input, PageHeader, ReasonDialog, Select, Skeleton, type ComboboxOption } from '@/components/ui';
import { notify } from '@/components/ui/toaster';
import { auditApi, downloadAuditCsv } from '@/lib/api/audit';
import { useUrlState } from '@/lib/hooks/use-url-state';
import { Can } from '@/lib/session';
import { plural } from '@/lib/utils';

const ENTITY_TYPES = [
  'asset',
  'user',
  'employee_event',
  'assignment',
  'loan',
  'license_seat',
  'software_license',
  'stock_movement',
  'purchase_request',
  'purchase_order',
  'goods_receipt',
  'vendor',
  'disposal',
  'setting',
  'role',
  'audit_log',
  'export',
];
const ACTION_HINTS = [
  'asset.',
  'assignment.',
  'loan.',
  'employee.',
  'clearance.',
  'user.',
  'auth.',
  'license.',
  'stock.',
  'purchase.',
  'approval.',
  'admin.change.',
  'export.',
  'audit.',
  'access.denied',
];
const KEYS = ['actorId', 'entityType', 'entityId', 'action', 'outcome', 'correlationId', 'sessionId', 'from', 'to', 'order'] as const;

function Screen() {
  const { search, get, set } = useUrlState();
  const { page, pageSize } = readPaging(get);
  const applied = Object.fromEntries(KEYS.map((k) => [k, get(k) ?? ''])) as Record<(typeof KEYS)[number], string>;
  const grouped = get('group') === '1';
  const [draft, setDraft] = useState({ ...applied, fromDate: karachiDate(applied.from), toDate: karachiDate(applied.to, 1) });
  const [actor, setActor] = useState<ComboboxOption | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const [exporting, setExporting] = useState(false);
  const qs = search.toString();
  useEffect(() => {
    setDraft({ ...applied, fromDate: karachiDate(applied.from), toDate: karachiDate(applied.to, 1) });
    if (!applied.actorId) setActor(null);
  }, [qs]);

  const filters = Object.fromEntries(Object.entries(applied).filter(([, v]) => v));
  const query = useQuery({
    queryKey: ['audit', 'logs', qs],
    queryFn: ({ signal }) => auditApi.logs({ ...filters, page, pageSize }, signal),
    placeholderData: keepPreviousData,
    refetchOnWindowFocus: false,
    staleTime: 30_000,
  });
  const d = query.data;

  const apply = (e?: React.FormEvent) => {
    e?.preventDefault();
    set({
      actorId: draft.actorId,
      entityType: draft.entityType.trim(),
      entityId: draft.entityId.trim(),
      action: draft.action.trim(),
      outcome: draft.outcome,
      correlationId: draft.correlationId.trim(),
      sessionId: draft.sessionId.trim(),
      from: draft.fromDate ? karachiStart(draft.fromDate) : null,
      to: draft.toDate ? karachiStart(draft.toDate, 1) : null,
      page: null,
    });
  };
  const reset = () => {
    const patch: Record<string, null> = { page: null };
    for (const k of KEYS) patch[k] = null;
    set(patch);
  };
  const activeCount = Object.keys(filters).filter((k) => k !== 'order').length;
  const upd = (k: keyof typeof draft) => (e: React.ChangeEvent<HTMLInputElement>) => setDraft((x) => ({ ...x, [k]: e.target.value }));

  const doExport = async (reason: string) => {
    setExporting(true);
    try {
      await downloadAuditCsv({ ...filters, reason });
      notify.success('Export downloaded. It is recorded in the audit log with your reason.');
      setExportOpen(false);
    } catch (e) {
      notify.error(e, 'Export failed');
    } finally {
      setExporting(false);
    }
  };

  return (
    <>
      <PageHeader
        title="Audit log"

        actions={
          <Can perm="audit.export">
            <Button onClick={() => setExportOpen(true)} leftIcon={<Download className="size-3.5" aria-hidden />}>
              Export CSV
            </Button>
          </Can>
        }
      />
      <ChainBanner />
      <AuditNav />
      <form onSubmit={apply} className="mb-4 rounded-card border border-border bg-surface p-3" aria-label="Audit filters">
        <div className={`grid gap-3 sm:grid-cols-2 lg:grid-cols-4 ${showFilters ? '' : 'max-sm:hidden'}`}>
          <Field label="Actor">
            {({ id }) => (
              <PersonPicker
                id={id}
                extra={{}}
                value={actor ?? (draft.actorId ? { value: draft.actorId, label: `User ${draft.actorId.slice(0, 8)}…` } : null)}
                onChange={(o) => {
                  setActor(o);
                  setDraft((x) => ({ ...x, actorId: o?.value ?? '' }));
                }}
              />
            )}
          </Field>
          <Field label="Entity type">
            {({ id }) => (
              <>
                <Input id={id} list="audit-entity-types" value={draft.entityType} onChange={upd('entityType')} placeholder="asset, user…" autoComplete="off" />
                <datalist id="audit-entity-types">
                  {ENTITY_TYPES.map((t) => (
                    <option key={t} value={t} />
                  ))}
                </datalist>
              </>
            )}
          </Field>
          <Field label="Entity id">{({ id }) => <Input id={id} value={draft.entityId} onChange={upd('entityId')} placeholder="UUID" className="font-mono text-xs" autoComplete="off" />}</Field>
          <Field label="Action" hint="Exact, or a prefix ending in a dot.">
            {({ id }) => (
              <>
                <Input id={id} list="audit-actions" value={draft.action} onChange={upd('action')} placeholder="asset.create or asset." autoComplete="off" />
                <datalist id="audit-actions">
                  {ACTION_HINTS.map((t) => (
                    <option key={t} value={t} />
                  ))}
                </datalist>
              </>
            )}
          </Field>
          <Field label="Outcome">
            {({ id }) => (
              <Select
                id={id}
                value={draft.outcome}
                onValueChange={(v) => setDraft((x) => ({ ...x, outcome: v ?? '' }))}
                options={[
                  { value: '', label: 'Any' },
                  { value: 'SUCCESS', label: 'Success' },
                  { value: 'DENIED', label: 'Denied' },
                ]}
              />
            )}
          </Field>
          <Field label="Correlation id">
            {({ id }) => <Input id={id} value={draft.correlationId} onChange={upd('correlationId')} placeholder="UUID" className="font-mono text-xs" autoComplete="off" />}
          </Field>
          <Field label="Session id">{({ id }) => <Input id={id} value={draft.sessionId} onChange={upd('sessionId')} className="font-mono text-xs" autoComplete="off" />}</Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="From">{({ id }) => <Input id={id} type="date" value={draft.fromDate} onChange={upd('fromDate')} />}</Field>
            <Field label="To (inclusive)">{({ id }) => <Input id={id} type="date" value={draft.toDate} onChange={upd('toDate')} />}</Field>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button className="sm:hidden" aria-expanded={showFilters} onClick={() => setShowFilters((v) => !v)}>
            {showFilters ? 'Hide filters' : `Filters${activeCount ? ` (${activeCount})` : ''}`}
          </Button>
          <Button type="submit" variant="primary" leftIcon={<Search className="size-3.5" aria-hidden />}>
            Search
          </Button>
          <Button onClick={reset} disabled={activeCount === 0 && !draft.actorId}>
            Reset
          </Button>
          <Button variant="ghost" leftIcon={<ShieldAlert className="size-3.5" aria-hidden />} onClick={() => set({ outcome: 'DENIED', page: null })}>
            Denied only
          </Button>
          <span className="ml-auto flex flex-wrap items-center gap-3">
            <Checkbox label="Group by correlation id" checked={grouped} onCheckedChange={(on) => set({ group: on ? '1' : null })} />
            <div className="w-36">
              <Select
                aria-label="Order"
                value={applied.order || 'desc'}
                onValueChange={(v) => set({ order: v === 'asc' ? 'asc' : null, page: null })}
                options={[
                  { value: 'desc', label: 'Newest first' },
                  { value: 'asc', label: 'Oldest first' },
                ]}
              />
            </div>
          </span>
        </div>
      </form>
      {query.isError && !d ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : !d ? (
        <div className="flex flex-col gap-2" aria-busy>
          {Array.from({ length: 8 }, (_, i) => (
            <Skeleton key={i} className="h-14 w-full" />
          ))}
        </div>
      ) : d.items.length === 0 ? (
        <div className="rounded-card border border-border bg-surface">
          <EmptyState
            title={activeCount ? 'No rows match' : 'The audit log is empty'}
            description={activeCount ? 'Widen the dates or remove a filter.' : 'Rows appear as soon as anyone changes something.'}
            icon={<Layers aria-hidden />}
          />
        </div>
      ) : (
        <div className={query.isPlaceholderData ? 'opacity-60' : undefined}>
          <p className="mb-2 text-xs text-fg-muted tnum" aria-live="polite">
            {plural(d.total, 'row')} found{grouped && ' (rows of one action grouped on this page)'}
          </p>
          <AuditList rows={d.items} grouped={grouped} label="Audit rows" />
        </div>
      )}
      {d && d.total > 0 && (
        <div className="mt-3">
          <UrlPager total={d.total} page={d.page} pageSize={d.pageSize} />
        </div>
      )}
      <ReasonDialog
        open={exportOpen}
        onOpenChange={setExportOpen}
        title="Export the audit log to CSV"
        description={`The ${activeCount ? 'filtered view' : 'whole log'} is exported (up to 50,000 rows). Your reason is saved on an audit row.`}
        confirmLabel="Export CSV"
        destructive={false}
        loading={exporting}
        onConfirm={doExport}
      />
    </>
  );
}

export default function AuditPage() {
  return (
    <RequireAccess perm={['audit.read', 'audit.read.financial']} title="Audit log">
      <Suspense>
        <Screen />
      </Suspense>
    </RequireAccess>
  );
}
