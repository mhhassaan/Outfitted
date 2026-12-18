'use client';

import { useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ClearFilters, DataTable, ExportButton, MultiFilter, SearchFilter, type Column } from '@/components/data-table';
import { Badge, DateText, Money, PageHeader, StatusBadge, notify, type MenuEntryDef } from '@/components/ui';
import { licensesApi, LICENSE_TYPES, type License } from '@/lib/api/licenses';
import { listOptions } from '@/lib/api/lists';
import { useListParams } from '@/lib/hooks/use-url-state';
import { saveBlob } from '@/lib/save-blob';
import { useCan } from '@/lib/session';
import { cn, plural, sentenceCase } from '@/lib/utils';
import { AssignSeatDialog, RenewDialog } from './seat-dialogs';

const link = 'press inline-flex h-8 items-center gap-1.5 rounded-control px-3 text-[13px] font-medium';

/** SCR-32: the license register. */
export function LicensesScreen() {
  const router = useRouter();
  const list = useListParams({ sort: { field: 'name', direction: 'asc' } });
  const canManage = useCan('licenses.manage');
  const canAssign = useCan('licenses.assign');
  const canRenew = useCan('licenses.renew');
  const canCost = useCan(['licenses.manage', 'licenses.renew', 'reports.finance', 'assets.cost.read']);
  const query = useQuery(listOptions<License>(['licenses'], '/licenses', list.params));
  const [exporting, setExporting] = useState(false);
  const exportCsv = async () => {
    setExporting(true);
    try {
      const filter = Object.fromEntries(Object.entries(list.params.filters).map(([k, v]) => [k, v.join(',')]));
      const blob = await licensesApi.exportCsv({
        ...(list.params.q ? { q: list.params.q } : {}),
        ...(list.params.sort ? { sort: `${list.params.sort.field}:${list.params.sort.direction}` } : {}),
        filter,
      });
      saveBlob(blob, 'licenses.csv');
    } catch (e) {
      notify.error(e, 'Export failed');
    } finally {
      setExporting(false);
    }
  };
  const [dialog, setDialog] = useState<{ kind: 'assign' | 'renew'; license: License } | null>(null);

  const all: Column<License>[] = [
    {
      key: 'name',
      header: 'License',
      sortable: true,
      primary: true,
      cell: (l) => (
        <Link href={`/licenses/${l.id}`} className="font-medium text-accent hover:underline">
          {l.name}
        </Link>
      ),
    },
    { key: 'vendor', header: 'Vendor', cell: (l) => l.vendor?.name ?? '—' },
    { key: 'licenseType', header: 'Type', sortable: true, cell: (l) => sentenceCase(l.licenseType) },
    {
      key: 'seatsAssigned',
      header: 'Seats',
      sortable: true,
      align: 'right',
      cell: (l) => (
        <span className="tnum inline-flex items-center gap-1.5">
          {l.seatsAssigned} / {l.seatsBought}
          {l.seatsBought > 0 && l.seatsFree === 0 && <Badge tone="warning">Full</Badge>}
        </span>
      ),
    },
    { key: 'annualCostPkr', header: 'Annual cost', align: 'right', cell: (l) => <Money value={l.annualCostPkr} restricted={l.costMasked} /> },
    {
      key: 'renewalDate',
      header: 'Renews',
      sortable: true,
      cell: (l) => (
        <span className="inline-flex items-center gap-1.5">
          <DateText value={l.renewalDate} />
          {l.pendingRenewal && <Badge tone="warning">Renewal pending</Badge>}
          {!l.pendingRenewal && l.daysToRenewal !== null && l.daysToRenewal >= 0 && l.daysToRenewal <= 30 && <Badge tone="warning">{l.daysToRenewal}d</Badge>}
        </span>
      ),
    },
    { key: 'status', header: 'Status', cell: (l) => <StatusBadge value={l.status} /> },
    { key: 'owner', header: 'Owner', cell: (l) => l.owner?.name ?? '—' },
  ];
  const columns = all.filter((c) => canCost || c.key !== 'annualCostPkr');

  const rowActions = (l: License): MenuEntryDef[] => {
    const e: MenuEntryDef[] = [{ key: 'view', label: 'View', onSelect: () => router.push(`/licenses/${l.id}`) }];
    if (canAssign && l.seatsFree > 0 && !l.archivedAt && l.status === 'ACTIVE') e.push({ key: 'assign', label: 'Assign seat…', onSelect: () => setDialog({ kind: 'assign', license: l }) });
    if (canRenew && l.billingCycle !== 'ONE_TIME' && !l.archivedAt && !l.pendingRenewal) e.push({ key: 'renew', label: 'Renew…', onSelect: () => setDialog({ kind: 'renew', license: l }) });
    if (canManage) e.push({ key: 'edit', label: 'Edit', onSelect: () => router.push(`/licenses/${l.id}/edit`) });
    return e;
  };

  const total = query.data?.total;
  return (
    <>
      <PageHeader
        title="Licenses"
        description={total !== undefined ? `${plural(total, 'license')} in the register.` : undefined}
        actions={
          <>
            <Link href="/licenses/reclaim" className={cn(link, 'border border-border-strong bg-surface hover:bg-surface-2')}>
              Unused seats
            </Link>
            <ExportButton busy={exporting} onClick={() => void exportCsv()} />
            {canManage && (
              <Link href="/licenses/new" className={cn(link, 'bg-accent text-accent-fg hover:bg-accent-hover')}>
                <Plus className="size-3.5" aria-hidden /> New license
              </Link>
            )}
          </>
        }
      />
      <DataTable
        caption="Licenses"
        columns={columns}
        query={query}
        list={list}
        rowKey={(l) => l.id}
        rowActions={rowActions}
        onRowClick={(l) => router.push(`/licenses/${l.id}`)}
        empty={{ title: 'No licenses yet', description: 'Add the first software license.' }}
        toolbar={
          <>
            <SearchFilter list={list} placeholder="Search licenses" />
            <MultiFilter list={list} name="licenseType" label="Type" options={LICENSE_TYPES.map((t) => ({ value: t, label: sentenceCase(t) }))} />
            <MultiFilter
              list={list}
              name="status"
              label="Status"
              options={[
                { value: 'ACTIVE', label: 'Active' },
                { value: 'EXPIRED', label: 'Expired' },
              ]}
            />
            <MultiFilter
              list={list}
              name="hasFreeSeats"
              label="Free seats"
              options={[
                { value: 'true', label: 'Has free seats' },
                { value: 'false', label: 'Full' },
              ]}
            />
            <MultiFilter list={list} name="hasReclaimCandidates" label="Unused seats" options={[{ value: 'true', label: 'Has unused seats' }]} />
            <MultiFilter
              list={list}
              name="autoRenew"
              label="Auto-renew"
              options={[
                { value: 'true', label: 'On' },
                { value: 'false', label: 'Off' },
              ]}
            />
            <ClearFilters list={list} />
          </>
        }
      />
      {dialog?.kind === 'assign' && <AssignSeatDialog license={dialog.license} open onOpenChange={(o) => !o && setDialog(null)} />}
      {dialog?.kind === 'renew' && <RenewDialog license={dialog.license} open onOpenChange={(o) => !o && setDialog(null)} />}
    </>
  );
}
