'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Send } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { ClearFilters, DataTable, MultiFilter, SearchFilter, type Column } from '@/components/data-table';
import { Button, ConfirmDialog, DateText, Money, PageHeader, ReasonDialog, StatusBadge, notify, type MenuEntryDef } from '@/components/ui';
import { licensesApi, type NoticeStatus, type ReclaimCandidate } from '@/lib/api/licenses';
import { listOptions } from '@/lib/api/lists';
import { useListParams } from '@/lib/hooks/use-url-state';
import { useCan } from '@/lib/session';
import { plural, sentenceCase } from '@/lib/utils';

const STATUSES: NoticeStatus[] = ['NONE', 'NOTICE_OPEN', 'TASK_OPEN', 'REPLIED'];
const DAYS = ['30', '60', '90'];

/** SCR-94: seats nobody uses. Send a notice, wait for the reply, then revoke (FR-LIC-023 to 025). */
export function ReclaimScreen() {
  const qc = useQueryClient();
  const canAssign = useCan('licenses.assign');
  const list = useListParams({ sort: { field: 'daysUnused', direction: 'desc' } });
  const query = useQuery(listOptions<ReclaimCandidate>(['license-reclaim'], '/licenses/reclaim-candidates', list.params));
  const [notice, setNotice] = useState<{ rows: ReclaimCandidate[]; clear?: () => void } | null>(null);
  const [revoke, setRevoke] = useState<ReclaimCandidate | null>(null);
  const done = () => void qc.invalidateQueries({ queryKey: ['license-reclaim'] });

  const send = useMutation({
    mutationFn: (rows: ReclaimCandidate[]) => licensesApi.sendNotices(rows.map((r) => r.seatId)),
    onSuccess: (r) => {
      if (r.failed) notify.error(new Error(`${r.sent} notices sent, ${r.failed} skipped: ${r.results.find((x) => !x.ok)?.message ?? ''}`));
      else notify.success(`${plural(r.sent, 'notice')} sent`);
      notice?.clear?.();
      setNotice(null);
      done();
    },
    onError: (e) => notify.error(e),
  });
  const revokeM = useMutation({
    mutationFn: (reason: string) => licensesApi.revoke(revoke!.seatId, { reason }),
    onSuccess: () => {
      notify.success('Seat revoked');
      setRevoke(null);
      done();
    },
    onError: (e) => notify.error(e),
  });

  const columns: Column<ReclaimCandidate>[] = [
    {
      key: 'product',
      header: 'License',
      primary: true,
      cell: (r) => (
        <Link href={`/licenses/${r.licenseId}`} className="font-medium text-accent hover:underline">
          {r.product}
        </Link>
      ),
    },
    {
      key: 'name',
      header: 'Holder',
      cell: (r) => (
        <span>
          {r.name}
          {r.employeeCode && <span className="block text-xs text-fg-muted">{r.employeeCode}</span>}
        </span>
      ),
    },
    { key: 'reason', header: 'Why', cell: (r) => (r.reason === 'INACTIVE_HOLDER' ? 'Holder has left' : 'Not used') },
    { key: 'lastUsedAt', header: 'Last used', cell: (r) => <DateText value={r.usageDate} /> },
    { key: 'daysUnused', header: 'Days unused', sortable: true, align: 'right', cell: (r) => <span className="tnum">{r.daysUnused}</span> },
    { key: 'costPerSeatPkr', header: 'Cost per month', align: 'right', cell: (r) => <Money value={r.costPerSeatPkr} restricted={r.costPerSeatPkr === undefined} /> },
    {
      key: 'noticeStatus',
      header: 'Notice',
      cell: (r) =>
        r.noticeStatus === 'NONE' ? (
          <span className="text-fg-subtle">Not sent</span>
        ) : (
          <span className="flex flex-col gap-0.5">
            <StatusBadge value={r.noticeStatus} />
            <span className="text-xs text-fg-muted">
              Sent <DateText value={r.noticeAt} />
              {r.reply && ` · "${r.reply}"`}
            </span>
          </span>
        ),
    },
  ];

  const rowActions = (r: ReclaimCandidate): MenuEntryDef[] => {
    if (!canAssign) return [];
    const e: MenuEntryDef[] = [];
    if (r.noticeStatus === 'NONE' || r.noticeStatus === 'REPLIED') e.push({ key: 'notice', label: 'Send notice…', onSelect: () => setNotice({ rows: [r] }) });
    e.push({ key: 'revoke', label: 'Revoke seat…', danger: true, onSelect: () => setRevoke(r) });
    return e;
  };

  return (
    <>
      <PageHeader
        title="Unused seats"
        breadcrumbs={[{ label: 'Licenses', href: '/licenses' }, { label: 'Unused seats' }]}
        description={query.data ? `${plural(query.data.total, 'seat')} to review. A notice gives the holder a week to say they still need it; after that IT gets a revoke task.` : undefined}
      />
      <DataTable
        caption="Unused seats"
        columns={columns}
        query={query}
        list={list}
        rowKey={(r) => r.seatId}
        rowActions={canAssign ? rowActions : undefined}
        empty={{ title: 'No unused seats', description: 'Every seat was used recently.' }}
        selectionActions={
          canAssign
            ? (rows, clear) => (
                <Button size="sm" leftIcon={<Send className="size-3.5" aria-hidden />} onClick={() => setNotice({ rows, clear })} disabled={rows.length > 200}>
                  Send notices
                </Button>
              )
            : undefined
        }
        toolbar={
          <>
            <SearchFilter list={list} placeholder="Search holder or license" />
            <MultiFilter list={list} name="days" label="Unused for" options={DAYS.map((d) => ({ value: d, label: `${d} days` }))} />
            <MultiFilter list={list} name="noticeStatus" label="Notice" options={STATUSES.map((s) => ({ value: s, label: sentenceCase(s) }))} />
            <ClearFilters list={list} />
          </>
        }
      />
      <ConfirmDialog
        open={!!notice}
        onOpenChange={(o) => !o && setNotice(null)}
        title={`Send ${plural(notice?.rows.length ?? 0, 'notice')}?`}
        description="The holder and their line manager are asked to reply within the notice period if the seat is still needed."
        confirmLabel="Send"
        loading={send.isPending}
        onConfirm={() => void (notice && send.mutate(notice.rows))}
      />
      <ReasonDialog
        open={!!revoke}
        onOpenChange={(o) => !o && setRevoke(null)}
        title={`Revoke the ${revoke?.product ?? ''} seat of ${revoke?.name ?? ''}?`}
        description="The seat becomes free. Remove their access in the vendor console and tick it off on the license page."
        confirmLabel="Revoke seat"
        loading={revokeM.isPending}
        onConfirm={(r) => revokeM.mutate(r)}
      />
    </>
  );
}
