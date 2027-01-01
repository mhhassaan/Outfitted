'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, MoreHorizontal, Pencil, RefreshCw, Upload, UserPlus } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { AttachmentsPanel } from '@/components/domain';
import { AuditList } from '@/components/domain/audit/entries';
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  CardTitle,
  Checkbox,
  DateText,
  DropdownMenu,
  EmptyState,
  ErrorState,
  Money,
  PageHeader,
  ReasonDialog,
  Skeleton,
  StatusBadge,
  Tabs,
  notify,
  type MenuEntryDef,
} from '@/components/ui';
import { licenseHistoryApi, licensesApi, type License, type Renewal, type Seat } from '@/lib/api/licenses';
import { ApiError } from '@/lib/api/errors';
import { useCan } from '@/lib/session';
import { sentenceCase } from '@/lib/utils';
import { AssignSeatDialog, CancelRenewalDialog, LastUsedDialog, RenewDialog, RevokeSeatDialog, UsageImportDialog } from './seat-dialogs';

function Item({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-fg-muted">{label}</dt>
      <dd className="break-words text-[13px]">{children ?? '—'}</dd>
    </div>
  );
}

type Open = 'assign' | 'renew' | 'import' | 'archive' | null;

/** SCR-33: one license with seats, renewals, history and documents. */
export function LicenseDetail({ id }: { id: string }) {
  const router = useRouter();
  const params = useSearchParams();
  const qc = useQueryClient();
  const canManage = useCan('licenses.manage');
  const canPurchase = useCan('purchases.create');
  const canAssign = useCan('licenses.assign');
  const canRenew = useCan('licenses.renew');
  const canAudit = useCan(['audit.read', 'licenses.manage']);
  const query = useQuery({ queryKey: ['licenses', 'detail', id], queryFn: () => licensesApi.get(id) });
  const l = query.data;
  const [dialog, setDialog] = useState<Open>(null);
  const [revoke, setRevoke] = useState<Seat | null>(null);
  const [used, setUsed] = useState<Seat | null>(null);
  const [cancel, setCancel] = useState<Renewal | null>(null);
  const [archiving, setArchiving] = useState(false);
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
  if (query.isError || !l) {
    return query.error instanceof ApiError && query.error.status === 404 ? (
      <EmptyState
        title="License not found"
        description="It may have been removed, or it is outside what you may see."
        action={
          <Link href="/licenses" className="text-accent hover:underline">
            Back to licenses
          </Link>
        }
      />
    ) : (
      <ErrorState error={query.error} onRetry={() => void query.refetch()} />
    );
  }

  const tab = params.get('tab') ?? 'seats';
  const setTab = (t: string) => {
    const sp = new URLSearchParams(params.toString());
    if (t === 'seats') sp.delete('tab');
    else sp.set('tab', t);
    router.replace(sp.size ? `/licenses/${id}?${sp}` : `/licenses/${id}`, { scroll: false });
  };
  const live = !l.archivedAt && l.status === 'ACTIVE';
  const menu: MenuEntryDef[] = [];
  if (canAssign) menu.push({ key: 'import', label: 'Import last-used dates…', icon: <Upload />, onSelect: () => setDialog('import') });
  if (canManage && !l.archivedAt) menu.push({ key: 'archive', label: 'Archive…', icon: <Archive />, danger: true, onSelect: () => setArchiving(true) });

  const tabs = [
    { value: 'seats', label: `Seats (${l.seatsAssigned})`, content: <SeatsTab license={l} canAssign={canAssign} onRevoke={setRevoke} onUsed={setUsed} /> },
    { value: 'overview', label: 'Details', content: <Overview l={l} /> },
    { value: 'renewals', label: 'Renewals', content: <RenewalsTab license={l} canRenew={canRenew} onCancel={setCancel} /> },
    ...(canAudit ? [{ value: 'history', label: 'History', content: <HistoryTab id={id} /> }] : []),
    {
      value: 'attachments',
      label: 'Attachments',
      content: <AttachmentsPanel ownerType="LICENSE" ownerId={id} kinds={['CONTRACT', 'INVOICE', 'QUOTE', 'OTHER']} defaultKind="CONTRACT" canUpload={canManage} />,
    },
  ];

  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: 'Licenses', href: '/licenses' }, { label: l.name }]}
        title={
          <span className="flex flex-wrap items-center gap-2">
            {l.name}
            <StatusBadge value={l.archivedAt ? 'ARCHIVED' : l.status} />
            {l.seatsBought > 0 && l.seatsFree === 0 && <Badge tone="warning">Full</Badge>}
            {l.pendingRenewal && <Badge tone="warning">Renewal pending approval</Badge>}
          </span>
        }
        description={[l.vendor?.name, sentenceCase(l.licenseType), l.category.name].filter(Boolean).join(' · ')}
        actions={
          <>
            {canPurchase && live && l.seatsFree === 0 && (
              <Link className="text-sm font-medium text-accent hover:underline" href={`/purchases/requests/new?sourceSoftwareLicenseId=${l.id}`}>
                Purchase seats
              </Link>
            )}
            {canAssign && live && (
              <Button variant="primary" leftIcon={<UserPlus className="size-3.5" aria-hidden />} disabled={l.seatsFree === 0} onClick={() => setDialog('assign')}>
                Assign seat
              </Button>
            )}
            {canRenew && !l.archivedAt && l.billingCycle !== 'ONE_TIME' && (
              <Button leftIcon={<RefreshCw className="size-3.5" aria-hidden />} disabled={!!l.pendingRenewal} onClick={() => setDialog('renew')}>
                Renew
              </Button>
            )}
            {canManage && !l.archivedAt && (
              <Link
                href={`/licenses/${l.id}/edit`}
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
        <CardBody>
          <dl className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-5">
            <Item label="Seats">
              <span className="tnum">
                {l.seatsAssigned} of {l.seatsBought} used
              </span>
            </Item>
            <Item label="Renews">
              <DateText value={l.renewalDate} />
              {l.daysToRenewal !== null && l.daysToRenewal >= 0 && <span className="ml-1 text-xs text-fg-muted tnum">({l.daysToRenewal} days)</span>}
            </Item>
            <Item label="Annual cost">
              <Money value={l.annualCostPkr} restricted={l.costMasked} />
            </Item>
            <Item label="Unused seat cost">
              <Money value={l.unusedSeatCostPkr} restricted={l.costMasked} />
              <span className="text-xs text-fg-muted"> per month</span>
            </Item>
            <Item label="Unused seats">
              {l.reclaimCandidates ? (
                <Link href={`/licenses/reclaim?filter[licenseId]=${l.id}`} className="text-accent hover:underline tnum">
                  {l.reclaimCandidates} to review
                </Link>
              ) : (
                'None'
              )}
            </Item>
          </dl>
        </CardBody>
      </Card>
      <Tabs items={tabs} value={tabs.some((t) => t.value === tab) ? tab : 'seats'} onValueChange={setTab} />

      <AssignSeatDialog license={l} open={dialog === 'assign'} onOpenChange={close} />
      <RenewDialog license={l} open={dialog === 'renew'} onOpenChange={close} />
      <UsageImportDialog license={l} open={dialog === 'import'} onOpenChange={close} />
      <RevokeSeatDialog seat={revoke} onOpenChange={(o) => !o && setRevoke(null)} />
      <LastUsedDialog seat={used} onOpenChange={(o) => !o && setUsed(null)} />
      <CancelRenewalDialog renewal={cancel} onOpenChange={(o) => !o && setCancel(null)} />
      <ReasonDialog
        open={archiving}
        onOpenChange={setArchiving}
        title={`Archive ${l.name}?`}
        description="An archived license leaves the register. It needs no open seats and no pending renewal."
        confirmLabel="Archive"
        onConfirm={async (reason) => {
          try {
            await licensesApi.archive(l.id, reason);
            notify.success('License archived');
            await qc.invalidateQueries({ queryKey: ['licenses'] });
            router.push('/licenses');
          } catch (e) {
            notify.error(e);
          }
        }}
      />
    </>
  );
}

function Overview({ l }: { l: License }) {
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle>License</CardTitle>
        </CardHeader>
        <CardBody>
          <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
            <Item label="Vendor">{l.vendor?.name}</Item>
            <Item label="Category">{l.category.name}</Item>
            <Item label="Type">{sentenceCase(l.licenseType)}</Item>
            <Item label="Owner">{l.owner ? `${l.owner.name}${l.owner.employeeCode ? ` (${l.owner.employeeCode})` : ''}` : null}</Item>
            <Item label="Cost department">{l.costDepartment?.name}</Item>
            <Item label="Admin account">{l.adminAccount}</Item>
            <Item label="Start date">
              <DateText value={l.startDate} />
            </Item>
            <Item label="Auto-renew">{l.billingCycle === 'ONE_TIME' ? 'Not applicable' : l.autoRenew ? 'On' : 'Off'}</Item>
          </dl>
          {l.notes && <p className="mt-3 whitespace-pre-wrap text-[13px] text-fg-muted">{l.notes}</p>}
        </CardBody>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Cost</CardTitle>
        </CardHeader>
        <CardBody>
          {l.costMasked ? (
            <p className="text-[13px] text-fg-muted">Cost is visible to finance and license managers.</p>
          ) : (
            <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
              <Item label={l.licenseType === 'USAGE_BASED' ? 'Monthly usage amount' : 'Cost per seat'}>
                <Money value={l.costPerSeat} currency={l.currency} /> <span className="text-xs text-fg-muted">{sentenceCase(l.billingCycle).toLowerCase()}</span>
              </Item>
              <Item label="Annual cost (PKR)">
                <Money value={l.annualCostPkr} />
              </Item>
              <Item label="Monthly cost (PKR)">
                <Money value={l.monthlyCostPkr} />
              </Item>
              {l.currency === 'USD' && (
                <Item label="USD to PKR rate">
                  <span className="tnum">{l.exchangeRateToPkr}</span> <span className="text-xs text-fg-muted">as of </span>
                  <DateText value={l.exchangeRateDate} />
                  {l.rateDiffersFromDefault && (
                    <Badge tone="info" className="ml-1">
                      Differs from company rate
                    </Badge>
                  )}
                </Item>
              )}
            </dl>
          )}
        </CardBody>
      </Card>
      {Object.keys(l.customFields).length > 0 && (
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Extra details</CardTitle>
          </CardHeader>
          <CardBody>
            <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-3">
              {Object.entries(l.customFields).map(([k, v]) => (
                <Item key={k} label={sentenceCase(k)}>
                  {typeof v === 'boolean' ? (v ? 'Yes' : 'No') : String(v)}
                </Item>
              ))}
            </dl>
          </CardBody>
        </Card>
      )}
    </div>
  );
}

function SeatsTab({ license, canAssign, onRevoke, onUsed }: { license: License; canAssign: boolean; onRevoke: (s: Seat) => void; onUsed: (s: Seat) => void }) {
  const qc = useQueryClient();
  const [active, setActive] = useState(true);
  const q = useQuery({ queryKey: ['licenses', 'seats', license.id, active], queryFn: () => licensesApi.seats(license.id, { 'filter[active]': String(active) }) });
  const tick = async (s: Seat, action: 'GRANTED' | 'REVOKED') => {
    try {
      await licensesApi.confirmAccess(s.id, action);
      await qc.invalidateQueries({ queryKey: ['licenses'] });
    } catch (e) {
      notify.error(e);
    }
  };
  return (
    <Card>
      <CardHeader>
        <CardTitle>Seats</CardTitle>
        <Checkbox label="Show active seats only" checked={active} onCheckedChange={setActive} />
      </CardHeader>
      <CardBody className="p-0">
        {q.isPending ? (
          <Skeleton className="m-4 h-32" />
        ) : q.isError ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : q.data.items.length === 0 ? (
          <EmptyState title={active ? 'No seats assigned' : 'No seats'} description={active ? 'Assign a seat to a person or a team.' : undefined} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[13px]">
              <caption className="sr-only">Seats of {license.name}</caption>
              <thead className="border-b border-border text-xs text-fg-muted">
                <tr>
                  <th className="px-4 py-2 font-medium">Holder</th>
                  <th className="px-4 py-2 font-medium">Assigned</th>
                  <th className="px-4 py-2 font-medium">Last used</th>
                  <th className="px-4 py-2 font-medium">Vendor console</th>
                  <th className="px-4 py-2 font-medium">Reclaim</th>
                  <th className="px-4 py-2 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody>
                {q.data.items.map((s) => (
                  <tr key={s.id} className="border-b border-border last:border-0">
                    <td className="px-4 py-2">
                      <span className="font-medium">{s.user?.name ?? s.department?.name}</span>
                      <span className="block text-xs text-fg-muted">{s.user ? s.user.employeeCode : 'Team seat'}</span>
                    </td>
                    <td className="px-4 py-2">
                      <DateText value={s.assignedAt} />
                      {s.revokedAt && (
                        <span className="block text-xs text-fg-muted">
                          Revoked <DateText value={s.revokedAt} />
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-2">
                      {s.active ? (
                        <>
                          <DateText value={s.usageDate} />
                          <span className="block text-xs text-fg-muted tnum">{s.daysUnused} days ago</span>
                        </>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="px-4 py-2">
                      <div className="flex flex-col gap-1">
                        <Checkbox
                          label="Access granted"
                          checked={!!s.accessGrantedAt}
                          disabled={!canAssign || !!s.accessGrantedAt || !s.active}
                          onCheckedChange={(on) => on && void tick(s, 'GRANTED')}
                        />
                        {!s.active && (
                          <Checkbox label="Access removed" checked={!!s.accessRemovedAt} disabled={!canAssign || !!s.accessRemovedAt} onCheckedChange={(on) => on && void tick(s, 'REVOKED')} />
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-2">{s.reclaim.status === 'NONE' ? '—' : <StatusBadge value={s.reclaim.status} />}</td>
                    <td className="px-4 py-2 text-right">
                      {canAssign && s.active && (
                        <span className="inline-flex gap-1">
                          <Button size="sm" onClick={() => onUsed(s)}>
                            Last used
                          </Button>
                          <Button size="sm" variant="danger" onClick={() => onRevoke(s)}>
                            Revoke
                          </Button>
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardBody>
    </Card>
  );
}

function RenewalsTab({ license, canRenew, onCancel }: { license: License; canRenew: boolean; onCancel: (r: Renewal) => void }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['licenses', 'renewals', license.id], queryFn: () => licensesApi.renewals(license.id) });
  if (q.isPending) return <Skeleton className="h-32" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  if (q.data.items.length === 0)
    return (
      <Card>
        <EmptyState title="No renewals recorded" description="Renewals appear here with the terms they were made on." />
      </Card>
    );
  return (
    <Card>
      <CardBody className="p-0">
        <table className="w-full text-left text-[13px]">
          <caption className="sr-only">Renewals of {license.name}</caption>
          <thead className="border-b border-border text-xs text-fg-muted">
            <tr>
              <th className="px-4 py-2 font-medium">Renewed to</th>
              <th className="px-4 py-2 font-medium">Status</th>
              <th className="px-4 py-2 text-right font-medium">Seats</th>
              <th className="px-4 py-2 text-right font-medium">Annual cost</th>
              <th className="px-4 py-2 font-medium">By</th>
              <th className="px-4 py-2 text-right font-medium">Actions</th>
            </tr>
          </thead>
          <tbody>
            {q.data.items.map((r) => (
              <tr key={r.id} className="border-b border-border last:border-0">
                <td className="px-4 py-2">
                  <DateText value={r.newRenewalDate} />
                  {r.autoRenewed && <Badge className="ml-2">Auto-renewed</Badge>}
                </td>
                <td className="px-4 py-2">
                  <StatusBadge value={r.status} />
                  {r.rejectionReason && <span className="block text-xs text-fg-muted">{r.rejectionReason}</span>}
                </td>
                <td className="px-4 py-2 text-right tnum">{r.seatsBought}</td>
                <td className="px-4 py-2 text-right">
                  <Money value={r.annualCostPkr} restricted={r.costMasked} />
                </td>
                <td className="px-4 py-2">{r.requestedBy?.name ?? 'System'}</td>
                <td className="px-4 py-2 text-right">
                  {canRenew && r.status === 'PENDING_APPROVAL' && (
                    <Button size="sm" onClick={() => onCancel(r)}>
                      Cancel
                    </Button>
                  )}
                  {canRenew && r.needsReview && (
                    <Button
                      size="sm"
                      onClick={async () => {
                        try {
                          await licensesApi.reviewRenewal(r.id);
                          await qc.invalidateQueries({ queryKey: ['licenses'] });
                        } catch (e) {
                          notify.error(e);
                        }
                      }}
                    >
                      Mark reviewed
                    </Button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </CardBody>
    </Card>
  );
}

function HistoryTab({ id }: { id: string }) {
  const q = useQuery({ queryKey: ['licenses', 'history', id], queryFn: () => licenseHistoryApi(id) });
  if (q.isPending) return <Skeleton className="h-40" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  if (q.data.items.length === 0) return <EmptyState title="No history yet" />;
  return <AuditList rows={q.data.items} grouped showRecord={false} label="License history" />;
}
