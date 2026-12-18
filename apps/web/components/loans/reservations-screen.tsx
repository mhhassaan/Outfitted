'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarDays, Plus } from 'lucide-react';
import Link from 'next/link';
import { Suspense, useState } from 'react';
import { ClearFilters, DataTable, MultiFilter, type Column } from '@/components/data-table';
import { PersonLink } from '@/components/domain/people/shared';
import { Badge, Button, ConfirmDialog, DateText, PageHeader, StatusBadge, notify } from '@/components/ui';
import { listOptions } from '@/lib/api';
import { loansApi, type Reservation } from '@/lib/api/loans';
import { useListParams } from '@/lib/hooks/use-url-state';
import { useCan, useSession } from '@/lib/session';
import { ReserveDialog, usePool } from './loan-dialogs';
import { LoansNav } from './loans-nav';

function Screen() {
  const { me } = useSession();
  const qc = useQueryClient();
  const canManage = useCan('loans.manage');
  const pool = usePool();
  const list = useListParams();
  const query = useQuery(listOptions<Reservation>(['loans', 'reservations'], '/loan-reservations', list.params, list.params.filters.status?.length ? {} : { 'filter[status]': 'WAITING,OFFERED' }));
  const [reserving, setReserving] = useState(false);
  const [cancelling, setCancelling] = useState<Reservation | null>(null);
  const [busy, setBusy] = useState(false);
  const models = pool.data?.models ?? [];

  const collect = async (r: Reservation) => {
    if (!r.heldAsset) return;
    try {
      await loansApi.fulfil(r.id, { assetId: r.heldAsset.id });
      notify.success(`${r.heldAsset.tag} handed over to ${r.user.name}`);
      await qc.invalidateQueries({ queryKey: ['loans'] });
    } catch (e) {
      notify.error(e);
    }
  };

  const columns: Column<Reservation>[] = [
    { key: 'model', header: 'Model', primary: true, cell: (r) => [r.itemModel.manufacturer, r.itemModel.name].filter(Boolean).join(' ') },
    {
      key: 'position',
      header: 'Place',
      align: 'right',
      cell: (r) => (r.status === 'WAITING' ? <span className="tnum font-semibold">#{r.queuePosition}</span> : <span className="text-fg-muted">-</span>),
    },
    { key: 'user', header: 'Who', cell: (r) => <PersonLink id={r.user.id} name={r.user.name} code={r.user.employeeCode} /> },
    { key: 'queuedAt', header: 'Queued', cell: (r) => <DateText value={r.queuedAt} /> },
    {
      key: 'needed',
      header: 'Needed',
      cell: (r) =>
        r.neededFrom ? (
          <span>
            <DateText value={r.neededFrom} />
            {r.neededUntil && (
              <>
                {' '}
                to <DateText value={r.neededUntil} />
              </>
            )}
          </span>
        ) : (
          <span className="text-fg-muted">As soon as free</span>
        ),
    },
    {
      key: 'status',
      header: 'Status',
      cell: (r) => (
        <span className="inline-flex flex-wrap items-center gap-1.5">
          <StatusBadge value={r.status} />
          {r.status === 'OFFERED' && r.heldAsset && (
            <Badge tone="info">
              {r.heldAsset.tag} held until <DateText value={r.expiresAt} />
            </Badge>
          )}
        </span>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Reservations"
        description={
          canManage ? 'The queue for each laptop model, first come first served. A returned laptop is held for the first in line for two working days.' : 'Your place in the queue for a pool laptop.'
        }
        actions={
          <>
            <Link href="/loans/calendar" className="press inline-flex h-8 items-center gap-1.5 rounded-control border border-border-strong bg-surface px-3 text-[13px] font-medium hover:bg-surface-2">
              <CalendarDays className="size-3.5" aria-hidden /> Calendar
            </Link>
            <Button variant="primary" leftIcon={<Plus className="size-3.5" aria-hidden />} onClick={() => setReserving(true)}>
              Reserve
            </Button>
          </>
        }
      />
      {canManage && <LoansNav />}
      <DataTable
        caption="Reservations"
        columns={columns}
        query={query}
        list={list}
        rowKey={(r) => r.id}
        rowActions={(r) => {
          const open = r.status === 'WAITING' || r.status === 'OFFERED';
          if (!open) return [];
          const own = r.user.id === me?.user.id;
          return [
            ...(canManage && r.status === 'OFFERED' ? [{ key: 'collect', label: 'Hand over (collected)', onSelect: () => void collect(r) }] : []),
            ...(own || canManage ? [{ key: 'cancel', label: 'Cancel reservation', danger: true, onSelect: () => setCancelling(r) }] : []),
          ];
        }}
        empty={{ title: 'Nobody is waiting', description: 'When no pool laptop of a model is free, people queue here.' }}
        toolbar={
          <>
            <MultiFilter
              list={list}
              name="status"
              label="Status"
              options={['WAITING', 'OFFERED', 'FULFILLED', 'CANCELLED', 'EXPIRED'].map((v) => ({ value: v, label: v.charAt(0) + v.slice(1).toLowerCase() }))}
            />
            <ClearFilters list={list} />
          </>
        }
      />
      <ReserveDialog open={reserving} onOpenChange={setReserving} models={models} manage={canManage} />
      <ConfirmDialog
        open={!!cancelling}
        onOpenChange={(o) => !o && setCancelling(null)}
        title="Cancel this reservation?"
        description={
          cancelling
            ? `${cancelling.itemModel.name} for ${cancelling.user.name}. ${cancelling.status === 'OFFERED' ? 'The held laptop goes to the next person in the queue.' : 'Everyone behind moves up one place.'}`
            : undefined
        }
        confirmLabel="Cancel reservation"
        cancelLabel="Keep it"
        destructive
        loading={busy}
        onConfirm={async () => {
          if (!cancelling) return;
          setBusy(true);
          try {
            await loansApi.cancelReservation(cancelling.id);
            notify.success('Reservation cancelled');
            await qc.invalidateQueries({ queryKey: ['loans'] });
            setCancelling(null);
          } catch (e) {
            notify.error(e);
          } finally {
            setBusy(false);
          }
        }}
      />
    </>
  );
}

/** SCR-23: the reservation queue per item model. IT sees everyone, an employee sees their own places. */
export function ReservationsScreen() {
  return (
    <Suspense>
      <Screen />
    </Suspense>
  );
}
