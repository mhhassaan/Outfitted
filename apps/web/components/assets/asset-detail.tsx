'use client';

import { ReportLostDialog } from '@/components/disposals/report-lost-dialog';
import { DisposalPendingBadge } from '@/components/disposals/disposal-pending-badge';
import { AssetTicketsTab } from '@/components/maintenance/asset-tickets-tab';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, ArrowRightLeft, Ban, FileWarning, KeyRound, ListChecks, MoreHorizontal, Pencil, Printer, RotateCcw, Trash2, UserRoundPlus, Wrench } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  CardTitle,
  DateText,
  DropdownMenu,
  EmptyState,
  ErrorState,
  Money,
  PageHeader,
  Skeleton,
  StatusBadge,
  Tabs,
  type MenuEntryDef,
} from '@/components/ui';
import { assetsApi, type Asset, type Assignment } from '@/lib/api/assets';
import { ApiError } from '@/lib/api/errors';
import { useCan, useSession } from '@/lib/session';
import { cn, sentenceCase } from '@/lib/utils';
import { AssetAttachments } from './attachments';
import { AssignDialog, ReturnDialog, ReturnReceiptDialog, TransferDialog, VoidDialog, WipeDialog } from './assignment-dialogs';
import { CustomFieldsView, useCustomFieldDefs } from './custom-fields';
import { MoveDialog, StatusDialog } from './move-status-dialogs';
import { AssetTimeline } from './timeline';

type Open = 'assign' | 'transfer' | 'return' | 'void' | 'move' | 'status' | 'report-lost' | 'wipe' | null;

function Item({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-fg-muted">{label}</dt>
      <dd className="break-words text-[13px]">{children ?? '—'}</dd>
    </div>
  );
}

export function AssetDetail({ id }: { id: string }) {
  const router = useRouter();
  const { me } = useSession();
  const params = useSearchParams();
  const canCost = useCan(['assets.cost.read', 'reports.finance']);
  const canAssign = useCan('assets.assign');
  const canUpdate = useCan('assets.update');
  const canLabel = useCan('assets.label');
  const canTickets = useCan('tickets.read');
  const canFault = useCan(['tickets.create']);
  const canDispose = useCan('disposals.propose');
  const canReadDisposal = useCan('disposals.read');
  const query = useQuery({ queryKey: ['assets', 'detail', id], queryFn: () => assetsApi.get(id) });
  const a = query.data;
  const assignments = useQuery({ queryKey: ['assets', 'assignments', id], queryFn: () => assetsApi.assignments(id, { pageSize: 50 }), enabled: !!a });
  const open = assignments.data?.items.find((x) => x.state === 'OPEN') ?? null;
  const qr = useQuery({ queryKey: ['assets', 'label', id], queryFn: () => assetsApi.label(id), enabled: !!a && canLabel, staleTime: 5 * 60_000 });
  const defs = useCustomFieldDefs(a?.itemModel.categoryId);

  const [dialog, setDialog] = useState<Open>(null);
  const [wipeFor, setWipeFor] = useState<Assignment | null>(null);
  const [receipt, setReceipt] = useState<Assignment | null>(null);
  const close = (o: boolean) => !o && setDialog(null);

  if (query.isPending) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-28 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }
  if (query.isError || !a) {
    const notFound = query.error instanceof ApiError && query.error.status === 404;
    return notFound ? (
      <EmptyState
        title="Asset not found"
        description="It may have been removed, or it is outside what you may see."
        action={
          <Link href="/assets" className="text-accent hover:underline">
            Back to assets
          </Link>
        }
      />
    ) : (
      <ErrorState error={query.error} onRetry={() => void query.refetch()} />
    );
  }

  const tab = params.get('tab') ?? 'overview';
  const setTab = (t: string) => {
    const sp = new URLSearchParams(params.toString());
    if (t === 'overview') sp.delete('tab');
    else sp.set('tab', t);
    router.replace(sp.size ? `/assets/${id}?${sp}` : `/assets/${id}`, { scroll: false });
  };

  const pending = a.disposalPending;
  const menu: MenuEntryDef[] = [];
  if (canAssign && a.status === 'ASSIGNED' && !pending) menu.push({ key: 'transfer', label: 'Transfer…', icon: <ArrowRightLeft />, onSelect: () => setDialog('transfer') });
  if (canAssign && !a.currentHolder) menu.push({ key: 'move', label: 'Move…', icon: <ArrowRightLeft />, onSelect: () => setDialog('move') });
  if (canAssign && open) menu.push({ key: 'void', label: 'Void assignment…', icon: <Ban />, danger: true, onSelect: () => setDialog('void') });
  if (canUpdate && !pending && !a.lossReviewPending) menu.push({ key: 'status', label: 'Change status…', icon: <ListChecks />, onSelect: () => setDialog('status') });
  if ((canUpdate || a.currentHolder?.id === me?.user.id) && ['IN_STOCK', 'ASSIGNED'].includes(a.status) && !a.lossReviewPending && !pending) {
    menu.push({ key: 'lost', label: 'Report lost…', icon: <FileWarning />, onSelect: () => setDialog('report-lost') });
  }
  if (menu.length && (canFault || canLabel || canDispose || (canReadDisposal && a.pendingDisposalId))) menu.push('separator');
  if (canFault) menu.push({ key: 'fault', label: 'Report fault', icon: <Wrench />, onSelect: () => router.push(`/tickets/new?assetId=${a.id}`) });
  if (canLabel) menu.push({ key: 'label', label: 'Print label', icon: <Printer />, onSelect: () => router.push(`/assets/labels?ids=${a.id}`) });
  if (canDispose && ['IN_STOCK', 'IN_REPAIR'].includes(a.status))
    menu.push({ key: 'dispose', label: 'Propose disposal', icon: <Trash2 />, disabled: pending || a.lossReviewPending, onSelect: () => router.push(`/disposals/new?assetId=${a.id}`) });
  if (canReadDisposal && a.pendingDisposalId) menu.push({ key: 'open-disposal', label: 'View disposal', onSelect: () => router.push(`/disposals/${a.pendingDisposalId}`) });

  const tabs = [
    { value: 'overview', label: 'Overview', content: <Overview a={a} canCost={canCost} /> },
    {
      value: 'fields',
      label: 'Custom fields',
      content: (
        <Card>
          <CardHeader>
            <CardTitle>Custom fields</CardTitle>
            {canUpdate && (
              <Link href={`/assets/${a.id}/edit`} className="text-[13px] text-accent hover:underline">
                Edit
              </Link>
            )}
          </CardHeader>
          <CardBody>
            {defs.isPending ? (
              <Skeleton className="h-16 w-full" />
            ) : defs.data?.length || Object.keys(a.customFields).length ? (
              <CustomFieldsView defs={defs.data ?? []} values={a.customFields} />
            ) : (
              <p className="text-[13px] text-fg-muted">This category has no custom fields.</p>
            )}
          </CardBody>
        </Card>
      ),
    },
    { value: 'history', label: 'History', content: <AssetTimeline assetId={a.id} /> },
    {
      value: 'assignments',
      label: 'Assignments',
      content: <AssignmentsTab asset={a} query={assignments} canAssign={canAssign} onVoid={() => setDialog('void')} onWipe={(x) => setWipeFor(x)} />,
    },
    ...(canTickets ? [{ value: 'tickets', label: 'Tickets', content: <AssetTicketsTab assetId={a.id} /> }] : []),
    { value: 'attachments', label: 'Attachments', content: <AssetAttachments assetId={a.id} canWrite={canUpdate} /> },
    ...(canCost ? [{ value: 'depreciation', label: 'Depreciation', content: <DepreciationTab asset={a} /> }] : []),
  ];

  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: 'Assets', href: '/assets' }, { label: a.tag }]}
        title={
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-mono">{a.tag}</span>
            <StatusBadge value={a.status} />
            {pending && <DisposalPendingBadge />}
            {a.lossReviewPending && (
              <Badge tone="warning" icon={<AlertTriangle className="size-3" aria-hidden />}>
                Loss under review
              </Badge>
            )}
          </span>
        }
        description={<span className="break-words">{[a.itemModel.manufacturer, a.itemModel.name].filter(Boolean).join(' ')}</span>}
        actions={
          <>
            {canAssign && a.status === 'IN_STOCK' && (
              <Button variant="primary" leftIcon={<UserRoundPlus className="size-3.5" aria-hidden />} disabled={pending || a.lossReviewPending} onClick={() => setDialog('assign')}>
                Assign
              </Button>
            )}
            {canAssign && a.status === 'ASSIGNED' && (
              <Button variant="primary" leftIcon={<RotateCcw className="size-3.5" aria-hidden />} disabled={pending || a.lossReviewPending} onClick={() => setDialog('return')}>
                Return
              </Button>
            )}
            {canUpdate && (
              <Link
                href={`/assets/${a.id}/edit`}
                className="press inline-flex h-8 items-center gap-1.5 rounded-control border border-border-strong bg-surface px-3 text-[13px] font-medium hover:bg-surface-2"
              >
                <Pencil className="size-3.5" aria-hidden /> Edit
              </Link>
            )}
            {menu.length > 0 && (
              <DropdownMenu
                trigger={
                  <Button aria-label="More actions" leftIcon={<MoreHorizontal className="size-4" aria-hidden />}>
                    More
                  </Button>
                }
                entries={menu}
              />
            )}
          </>
        }
      />

      <Card className="mb-4">
        <CardBody className="flex items-center gap-4">
          {qr.data ? (
            <img src={qr.data.qrDataUrl} alt={`QR code of ${a.tag}`} width={88} height={88} className="size-[88px] shrink-0 rounded-control border border-border bg-white p-1" />
          ) : canLabel ? (
            <Skeleton className="size-[88px] shrink-0" />
          ) : null}
          <dl className="grid min-w-0 flex-1 grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-4">
            <Item label="Holder">{a.currentHolder ? `${a.currentHolder.name} (${a.currentHolder.employeeCode})` : '—'}</Item>
            <Item label="Location">{a.location?.name ?? '—'}</Item>
            <Item label="Condition">
              <StatusBadge value={a.condition} />
            </Item>
            <Item label="Serial">
              <span className="font-mono text-xs">{a.serial ?? '—'}</span>
            </Item>
          </dl>
        </CardBody>
      </Card>

      <Tabs items={tabs} value={tabs.some((t) => t.value === tab) ? tab : 'overview'} onValueChange={setTab} />

      <AssignDialog asset={a} open={dialog === 'assign'} onOpenChange={close} />
      <TransferDialog asset={a} open={dialog === 'transfer'} onOpenChange={close} />
      <ReturnDialog asset={a} open={dialog === 'return'} onOpenChange={close} onDone={setReceipt} />
      <VoidDialog asset={a} assignment={open} open={dialog === 'void'} onOpenChange={close} />
      <MoveDialog assets={[a]} open={dialog === 'move'} onOpenChange={close} />
      <StatusDialog assets={[a]} open={dialog === 'status'} onOpenChange={close} />
      {dialog === 'report-lost' && <ReportLostDialog asset={a} onClose={() => setDialog(null)} />}
      <WipeDialog assignmentId={wipeFor?.id ?? null} tag={a.tag} onOpenChange={(o) => !o && setWipeFor(null)} />
      <ReturnReceiptDialog asset={a} assignment={receipt} onOpenChange={() => setReceipt(null)} />
    </>
  );
}

function Overview({ a, canCost }: { a: Asset; canCost: boolean }) {
  const r = a.repairOrReplace;
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle>Core data</CardTitle>
        </CardHeader>
        <CardBody>
          <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
            <Item label="Model">{[a.itemModel.manufacturer, a.itemModel.name, a.itemModel.modelNumber].filter(Boolean).join(' ')}</Item>
            <Item label="Category">{a.itemModel.categoryName}</Item>
            <Item label="Status">
              <StatusBadge value={a.status} /> <span className="text-xs text-fg-subtle">since </span>
              <DateText value={a.statusChangedAt} className="text-xs text-fg-subtle" />
            </Item>
            <Item label="Condition">
              <StatusBadge value={a.condition} />
            </Item>
            <Item label="Location">{a.location ? <span title={a.location.path}>{a.location.path.split('/').filter(Boolean).join(' / ')}</span> : '—'}</Item>
            <Item label="Holder">{a.currentHolder?.name ?? '—'}</Item>
            <Item label="Loan pool">{a.isLoanPool ? 'Yes, shared pool asset' : 'No'}</Item>
            <Item label="Labels printed">
              <span className="tnum">{a.labelPrintCount}</span>
              {a.labelPrintedAt && (
                <>
                  {' '}
                  <span className="text-fg-subtle">(last </span>
                  <DateText value={a.labelPrintedAt} className="text-fg-subtle" />
                  <span className="text-fg-subtle">)</span>
                </>
              )}
            </Item>
            {a.notes && (
              <div className="sm:col-span-2">
                <Item label="Notes">
                  <span className="whitespace-pre-wrap">{a.notes}</span>
                </Item>
              </div>
            )}
          </dl>
        </CardBody>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Purchase and value</CardTitle>
        </CardHeader>
        <CardBody>
          <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
            <Item label="Purchase date">
              <DateText value={a.purchaseDate} />
            </Item>
            <Item label="Vendor">{a.vendor?.name}</Item>
            <Item label="Warranty end">
              <DateText value={a.warrantyEnd} />
            </Item>
            <Item label="In service since">
              <DateText value={a.inServiceDate} />
            </Item>
            <Item label="Invoice">{canCost ? a.invoiceRef : <Money restricted />}</Item>
            <Item label="Purchase cost">
              <Money value={a.purchaseCost} currency={a.currency} restricted={a.costMasked} />
            </Item>
            <Item label="Tax">
              <Money value={a.taxAmount} currency={a.currency} restricted={a.costMasked} />
            </Item>
            <Item label="Salvage value">
              <Money value={a.salvageValue} currency={a.currency} restricted={a.costMasked} />
            </Item>
            <Item label="Book value today">
              <Money value={a.bookValue} currency={a.currency} restricted={a.costMasked} />
            </Item>
            <Item label="Useful life">{a.usefulLifeMonths ? `${a.usefulLifeMonths} months${a.usefulLifeMonthsOverride ? ' (set for this asset)' : ''}` : '—'}</Item>
          </dl>
        </CardBody>
      </Card>
      {r?.recommend && (
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Repair or replace</CardTitle>
            <Badge tone="warning">Consider replacing</Badge>
          </CardHeader>
          <CardBody>
            <ul className="list-disc pl-5 text-[13px]">
              {r.reasons.map((x) => (
                <li key={x}>{sentenceCase(x)}</li>
              ))}
              {r.reasons.length === 0 && <li className="list-none text-fg-muted">No repair history yet.</li>}
            </ul>
            {r.totalRepairCost !== undefined && (
              <p className="mt-2 text-[13px] text-fg-muted">
                Repairs so far <Money value={r.totalRepairCost} currency={a.currency} />
              </p>
            )}
          </CardBody>
        </Card>
      )}
    </div>
  );
}

function AssignmentsTab({
  asset,
  query,
  canAssign,
  onVoid,
  onWipe,
}: {
  asset: Asset;
  query: ReturnType<typeof useQuery<{ items: Assignment[]; total: number }>>;
  canAssign: boolean;
  onVoid: () => void;
  onWipe: (a: Assignment) => void;
}) {
  if (query.isPending) return <Skeleton className="h-24 w-full" />;
  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  const rows = query.data.items;
  if (rows.length === 0) return <EmptyState title="Never assigned" description={`${asset.tag} has not been handed to anyone yet.`} icon={<KeyRound aria-hidden />} />;
  return (
    <div className="overflow-x-auto rounded-card border border-border bg-surface">
      <table className="w-full min-w-[40rem] border-separate border-spacing-0 text-[13px]">
        <caption className="sr-only">Assignments of {asset.tag}, newest first</caption>
        <thead>
          <tr className="text-left text-xs text-fg-muted">
            {['Holder', 'Assigned', 'Returned', 'State', 'Condition out', 'Condition in', 'Acknowledged', ''].map((h) => (
              <th key={h || 'x'} scope="col" className="h-9 border-b border-border bg-surface-2 px-3 font-medium whitespace-nowrap">
                {h || <span className="sr-only">Actions</span>}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td className="max-w-48 truncate border-b border-border px-3 py-2">{r.user?.name ?? r.location?.name ?? '—'}</td>
              <td className="border-b border-border px-3 py-2">
                <DateText value={r.assignedAt} />
              </td>
              <td className="border-b border-border px-3 py-2">
                <DateText value={r.returnedAt} />
              </td>
              <td className="border-b border-border px-3 py-2">
                <StatusBadge value={r.state} />
              </td>
              <td className="border-b border-border px-3 py-2">{sentenceCase(r.conditionOut)}</td>
              <td className="border-b border-border px-3 py-2">{r.conditionIn ? sentenceCase(r.conditionIn) : '—'}</td>
              <td className="border-b border-border px-3 py-2">
                <DateText value={r.acknowledgedAt} withTime />
              </td>
              <td className={cn('border-b border-border px-3 py-2 text-right')}>
                {canAssign && r.state === 'OPEN' && (
                  <Button size="sm" variant="danger-ghost" onClick={onVoid}>
                    Void
                  </Button>
                )}
                {canAssign && r.state === 'RETURNED' && !r.dataWipeMethod && (
                  <Button size="sm" variant="ghost" onClick={() => onWipe(r)}>
                    Record wipe
                  </Button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function DepreciationTab({ asset }: { asset: Asset }) {
  const q = useQuery({ queryKey: ['assets', 'depreciation', asset.id], queryFn: () => assetsApi.depreciation(asset.id, true) });
  if (q.isPending) return <Skeleton className="h-48 w-full" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const d = q.data;
  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardBody>
          <dl className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4">
            <Item label="Method">{sentenceCase(d.method)}</Item>
            <Item label="Useful life">{d.usefulLifeMonths ? `${d.usefulLifeMonths} months` : '—'}</Item>
            <Item label="In-service date">
              <DateText value={asset.inServiceDate} />
            </Item>
            <Item label="Months in service">
              <span className="tnum">{d.monthsInService}</span>
            </Item>
            <Item label="As of">
              <DateText value={d.asOf} />
            </Item>
            <Item label="Purchase cost">
              <Money value={d.purchaseCost} currency={asset.currency} />
            </Item>
            <Item label="Salvage value">
              <Money value={d.salvageValue} currency={asset.currency} />
            </Item>
            <Item label="Monthly charge">
              <Money value={d.monthlyCharge} currency={asset.currency} />
            </Item>
            <Item label="Accumulated depreciation">
              <Money value={d.accumulated} currency={asset.currency} />
            </Item>
            <Item label="Book value to date">
              <Money value={d.bookValue} currency={asset.currency} />
            </Item>
          </dl>
        </CardBody>
      </Card>
      {d.schedule && d.schedule.length > 0 && (
        <div className="max-h-96 overflow-auto rounded-card border border-border bg-surface">
          <table className="w-full border-separate border-spacing-0 text-[13px]">
            <caption className="sr-only">Month by month depreciation schedule</caption>
            <thead>
              <tr className="text-xs text-fg-muted">
                {['Month', 'Period', 'Charge', 'Accumulated', 'Book value'].map((h, i) => (
                  <th key={h} scope="col" className={cn('sticky top-0 h-9 border-b border-border bg-surface-2 px-3 font-medium', i > 1 ? 'text-right' : 'text-left')}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {d.schedule.map((r) => (
                <tr key={r.month} className={r.month === d.monthsInService ? 'bg-accent-soft' : undefined}>
                  <td className="border-b border-border px-3 py-1.5 tnum">{r.month}</td>
                  <td className="border-b border-border px-3 py-1.5 tnum">{r.period}</td>
                  <td className="border-b border-border px-3 py-1.5 text-right">
                    <Money value={r.charge} currency={asset.currency} />
                  </td>
                  <td className="border-b border-border px-3 py-1.5 text-right">
                    <Money value={r.accumulated} currency={asset.currency} />
                  </td>
                  <td className="border-b border-border px-3 py-1.5 text-right">
                    <Money value={r.bookValue} currency={asset.currency} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
