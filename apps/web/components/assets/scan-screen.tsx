'use client';

import { useQuery } from '@tanstack/react-query';
import { ArrowRightLeft, Eye, KeyRound, Move, RotateCcw, ScanLine, Wrench, X, ClipboardCheck } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { DisposalPendingBadge } from '@/components/disposals/disposal-pending-badge';
import { Button, Card, CardBody, CardHeader, CardTitle, EmptyState, IconButton, Input, PageHeader, Select, StatusBadge, Tabs, notify, type ComboboxOption } from '@/components/ui';
import { Textarea } from '@/components/ui/input';
import { Field } from '@/components/ui/field';
import { ApiError } from '@/lib/api/errors';
import { assetsApi, auditsApi, type Asset, type Assignment } from '@/lib/api/assets';
import { useCan } from '@/lib/session';
import { cn, plural } from '@/lib/utils';
import { AssignDialog, ReturnDialog, ReturnReceiptDialog, useRefreshAssets } from './assignment-dialogs';
import { MoveDialog } from './move-status-dialogs';
import { LocationPicker } from './pickers';
import { QrScanner } from './qr-scanner';

const TAG_RE = /OFT-[A-Z0-9]{2,8}-\d{3,8}/i;

/** A label holds `https://host/scan?tag=OFT-LAP-00012`; a typed value is the bare tag. */
export function tagFrom(text: string): string | null {
  const m = TAG_RE.exec(decodeURIComponent(text));
  return m ? m[0].toUpperCase() : null;
}

type Mode = 'look' | 'move' | 'audit';
interface Scanned {
  tag: string;
  asset?: Asset;
  error?: string;
  /** Why this asset will be skipped in Move mode. */
  skip?: string;
}

function skipReason(a: Asset): string | undefined {
  if (a.currentHolder) return `Held by ${a.currentHolder.name}; use a transfer`;
  if (a.disposalPending) return 'Disposal is pending';
  if (!['IN_STOCK', 'ORDERED', 'IN_REPAIR', 'LOST'].includes(a.status) && a.status !== 'RETIRED') return `A ${a.status.toLowerCase().replace('_', ' ')} asset cannot move`;
  return undefined;
}

/** SCR-19: phone-first scan page with three modes: look up, move many, and scan into a physical audit. */
export function ScanScreen() {
  const sp = useSearchParams();
  const canAssign = useCan('assets.assign');
  const canAudit = useCan('assets.audit');
  const [mode, setMode] = useState<Mode>('look');
  const [manual, setManual] = useState('');

  // look
  const [result, setResult] = useState<Scanned | null>(null);
  const [dialog, setDialog] = useState<'move' | 'assign' | 'return' | null>(null);
  const [receipt, setReceipt] = useState<Assignment | null>(null);
  // move
  const [dest, setDest] = useState<ComboboxOption | null>(null);
  const [reason, setReason] = useState('');
  const [items, setItems] = useState<Scanned[]>([]);
  const [moving, setMoving] = useState(false);
  const correlation = useRef(crypto.randomUUID());
  // audit
  const audits = useQuery({ queryKey: ['assets', 'audits', 'open'], queryFn: () => auditsApi.list({ 'filter[status]': 'OPEN', pageSize: 50 }), enabled: canAudit });
  const [auditId, setAuditId] = useState<string | null>(null);
  const [auditLog, setAuditLog] = useState<{ tag: string; outcome: string; ok: boolean }[]>([]);
  const refresh = useRefreshAssets();

  const lookup = useCallback(
    async (raw: string, m: Mode = mode) => {
      const tag = tagFrom(raw);
      if (!tag) return void notify.error(new Error(`"${raw.slice(0, 40)}" is not an Outfitted asset label.`));
      if (m === 'audit') {
        if (!auditId) return void notify.info('Choose the audit session first');
        try {
          const r = (await auditsApi.scan(auditId, { tag, clientScanId: crypto.randomUUID() })) as { result?: string; outcome?: string; status?: string };
          const outcome = String(r.result ?? r.outcome ?? r.status ?? 'FOUND_OK');
          setAuditLog((l) => [{ tag, outcome, ok: outcome === 'FOUND_OK' }, ...l].slice(0, 30));
        } catch (e) {
          setAuditLog((l) => [{ tag, outcome: e instanceof Error ? e.message : 'Failed', ok: false }, ...l].slice(0, 30));
        }
        return;
      }
      try {
        const asset = await assetsApi.byTag(tag);
        if (m === 'look') setResult({ tag, asset });
        else setItems((cur) => (cur.some((x) => x.tag === tag) ? cur : [{ tag, asset, skip: skipReason(asset) }, ...cur]));
      } catch (e) {
        const msg = e instanceof ApiError && e.status === 404 ? `No asset ${tag} in the register, or it is outside your access.` : e instanceof Error ? e.message : 'Lookup failed';
        if (m === 'look') setResult({ tag, error: msg });
        else setItems((cur) => (cur.some((x) => x.tag === tag) ? cur : [{ tag, error: msg, skip: msg }, ...cur]));
      }
    },
    [mode, auditId],
  );

  const fromUrl = sp.get('tag');
  useEffect(() => {
    if (fromUrl) void lookup(fromUrl, 'look');
  }, [fromUrl]);

  const movable = items.filter((i) => i.asset && !i.skip);
  const doMove = async () => {
    if (!dest || reason.trim().length < 10 || movable.length === 0) return;
    setMoving(true);
    try {
      const r = await assetsApi.bulkMove({ ids: movable.map((m) => (m.asset as Asset).id), locationId: dest.value, reason: reason.trim(), correlationId: correlation.current });
      notify.success(`${plural(r.count, 'asset')} moved to ${dest.label}`);
      setItems([]);
      correlation.current = crypto.randomUUID();
      await refresh();
    } catch (e) {
      const f = e instanceof ApiError && Array.isArray(e.details.failures) ? (e.details.failures as { id: string; message: string }[]) : [];
      if (f.length) {
        setItems((cur) => cur.map((i) => (i.asset && f.some((x) => x.id === i.asset?.id) ? { ...i, skip: f.find((x) => x.id === i.asset?.id)?.message } : i)));
        notify.error(new Error(`${plural(f.length, 'asset')} cannot move. Nothing was changed; they are marked below.`));
      } else notify.error(e);
    } finally {
      setMoving(false);
    }
  };

  const a = result?.asset;
  const submitManual = (e: React.FormEvent) => {
    e.preventDefault();
    if (manual.trim()) void lookup(manual.trim());
    setManual('');
  };

  const scanPanel = (
    <div className="flex flex-col gap-3">
      <QrScanner onResult={(t) => void lookup(t)} />
      <form onSubmit={submitManual} className="flex gap-2" aria-label="Enter a tag by hand">
        <Input
          aria-label="Asset tag"
          placeholder="OFT-LAP-00012"
          value={manual}
          onChange={(e) => setManual(e.target.value)}
          className="h-10 flex-1 font-mono text-sm"
          autoCapitalize="characters"
          autoComplete="off"
        />
        <Button type="submit" variant="primary" size="lg" leftIcon={<ScanLine className="size-4" aria-hidden />}>
          Find
        </Button>
      </form>
    </div>
  );

  return (
    <div className="mx-auto max-w-xl">
      <PageHeader title="Scan" />
      <Tabs
        value={mode}
        onValueChange={(v) => setMode(v as Mode)}
        items={[
          {
            value: 'look',
            label: 'Look up',
            content: (
              <div className="flex flex-col gap-3">
                {scanPanel}
                {result && (
                  <Card aria-live="polite">
                    <CardBody className="flex flex-col gap-3">
                      {result.error || !a ? (
                        <p role="alert" className="text-[13px] text-danger-fg">
                          {result.error}
                        </p>
                      ) : (
                        <>
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="font-mono text-base font-semibold">{a.tag}</p>
                              <p className="break-words text-[13px]">{[a.itemModel.manufacturer, a.itemModel.name].filter(Boolean).join(' ')}</p>
                            </div>
                            <StatusBadge value={a.status} />
                          </div>
                          <dl className="grid grid-cols-2 gap-2 text-[13px]">
                            <div>
                              <dt className="text-xs text-fg-muted">Location</dt>
                              <dd className="break-words">{a.location?.name ?? '—'}</dd>
                            </div>
                            <div>
                              <dt className="text-xs text-fg-muted">Holder</dt>
                              <dd className="break-words">{a.currentHolder?.name ?? '—'}</dd>
                            </div>
                          </dl>
                          {a.disposalPending && <DisposalPendingBadge />}
                          <div className="grid grid-cols-2 gap-2">
                            <Link
                              href={`/assets/${a.id}`}
                              className="press hit-slop inline-flex h-10 items-center justify-center gap-1.5 rounded-control bg-accent px-3 text-sm font-medium text-accent-fg"
                            >
                              <Eye className="size-4" aria-hidden /> View
                            </Link>
                            <Link
                              href={`/tickets/new?assetId=${a.id}`}
                              className="press hit-slop inline-flex h-10 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-control border border-border-strong bg-surface px-3 text-sm font-medium"
                            >
                              <Wrench className="size-4" aria-hidden /> Report fault
                            </Link>
                            {canAssign && !a.currentHolder && (
                              <Button size="lg" leftIcon={<ArrowRightLeft className="size-4" aria-hidden />} onClick={() => setDialog('move')}>
                                Move
                              </Button>
                            )}
                            {canAssign && a.status === 'IN_STOCK' && !a.disposalPending && (
                              <Button size="lg" leftIcon={<KeyRound className="size-4" aria-hidden />} onClick={() => setDialog('assign')}>
                                Assign
                              </Button>
                            )}
                            {canAssign && a.status === 'ASSIGNED' && !a.disposalPending && (
                              <Button size="lg" leftIcon={<RotateCcw className="size-4" aria-hidden />} onClick={() => setDialog('return')}>
                                Return
                              </Button>
                            )}
                          </div>
                        </>
                      )}
                    </CardBody>
                  </Card>
                )}
              </div>
            ),
          },
          ...(canAssign
            ? [
                {
                  value: 'move',
                  label: 'Move mode',
                  content: (
                    <div className="flex flex-col gap-3">
                      <Card>
                        <CardBody className="flex flex-col gap-3">
                          <Field label="Move to" required>
                            {({ id }) => <LocationPicker id={id} value={dest} onChange={setDest} types={['FLOOR', 'ROOM', 'DESK', 'AREA']} />}
                          </Field>
                          <Field label="Reason for all of them" required hint="At least 10 characters. Shared by every asset in this move.">
                            {({ id, describedBy }) => <Textarea id={id} aria-describedby={describedBy} rows={2} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} />}
                          </Field>
                        </CardBody>
                      </Card>
                      {dest ? scanPanel : <p className="rounded-control border border-border bg-surface-2 px-3 py-2 text-[13px] text-fg-muted">Pick the destination first, then scan tag after tag.</p>}
                      {items.length > 0 && (
                        <Card>
                          <CardHeader>
                            <CardTitle>
                              Scanned ({items.length}) · {movable.length} will move
                            </CardTitle>
                            <Button size="sm" variant="ghost" onClick={() => setItems([])}>
                              Clear
                            </Button>
                          </CardHeader>
                          <ul className="divide-y divide-border">
                            {items.map((i) => (
                              <li key={i.tag} className="flex items-start gap-2 px-4 py-2 text-[13px]">
                                <div className="min-w-0 flex-1">
                                  <p className={cn('font-mono', i.skip && 'text-fg-muted line-through')}>{i.tag}</p>
                                  <p className="break-words text-xs text-fg-muted">{i.asset ? i.asset.itemModel.name : ''}</p>
                                  {i.skip && <p className="text-xs text-danger-fg">Skipped: {i.skip}</p>}
                                </div>
                                <IconButton label={`Remove ${i.tag}`} size="sm" onClick={() => setItems(items.filter((x) => x.tag !== i.tag))}>
                                  <X className="size-4" aria-hidden />
                                </IconButton>
                              </li>
                            ))}
                          </ul>
                          <div className="border-t border-border p-3">
                            <Button
                              variant="primary"
                              size="lg"
                              className="w-full"
                              leftIcon={<Move className="size-4" aria-hidden />}
                              loading={moving}
                              disabled={!dest || reason.trim().length < 10 || movable.length === 0}
                              onClick={() => void doMove()}
                            >
                              Move {plural(movable.length, 'asset')}
                            </Button>
                          </div>
                        </Card>
                      )}
                    </div>
                  ),
                },
              ]
            : []),
          ...(canAudit
            ? [
                {
                  value: 'audit',
                  label: 'Audit',
                  content: (
                    <div className="flex flex-col gap-3">
                      <Field label="Audit session" required>
                        {({ id }) => (
                          <Select
                            id={id}
                            value={auditId}
                            onValueChange={setAuditId}
                            placeholder={audits.data?.items.length === 0 ? 'No open audit session' : 'Choose a session'}
                            options={(audits.data?.items ?? []).map((x) => ({ value: x.id, label: `Audit of ${x.expectedCount} assets, started ${x.startedAt.slice(0, 10)}` }))}
                          />
                        )}
                      </Field>
                      {auditId ? (
                        scanPanel
                      ) : (
                        <EmptyState
                          icon={<ClipboardCheck aria-hidden />}
                          title="Choose an audit session"
                          description="Each scan is sent at once and the result is shown here. There is no offline queue."
                        />
                      )}
                      {auditLog.length > 0 && (
                        <ul className="divide-y divide-border rounded-card border border-border bg-surface" aria-live="polite">
                          {auditLog.map((l, i) => (
                            <li key={`${l.tag}-${i}`} className="flex items-center justify-between gap-2 px-3 py-2 text-[13px]">
                              <span className="font-mono">{l.tag}</span>
                              <StatusBadge value={l.outcome} />
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  ),
                },
              ]
            : []),
        ]}
      />
      {a && (
        <>
          <MoveDialog assets={[a]} open={dialog === 'move'} onOpenChange={(o) => !o && setDialog(null)} onDone={() => void lookup(a.tag, 'look')} />
          <AssignDialog asset={a} open={dialog === 'assign'} onOpenChange={(o) => !o && setDialog(null)} onDone={() => void lookup(a.tag, 'look')} />
          <ReturnDialog asset={a} open={dialog === 'return'} onOpenChange={(o) => !o && setDialog(null)} onDone={(x) => (setReceipt(x), void lookup(a.tag, 'look'))} />
          <ReturnReceiptDialog asset={a} assignment={receipt} onOpenChange={() => setReceipt(null)} />
        </>
      )}
    </div>
  );
}
