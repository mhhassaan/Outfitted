'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { MetaLine } from '@/components/ui/meta-line';
import Link from 'next/link';
import { Suspense, useMemo, useState } from 'react';
import { ClearFilters, DataTable, SearchFilter, type Column } from '@/components/data-table';
import { LinkButton, PersonLink, SelectFilter } from '@/components/domain/people/shared';
import { AgeText, ageInDays, ScreenSkeleton } from '@/components/workflow/shared';
import { Badge, Button, Card, EmptyState, ErrorState, Money, NoAccess, PageHeader, Pagination, Select, StatusBadge, Tabs } from '@/components/ui';
import { listQuery } from '@/lib/api';
import { APPROVAL_SUBJECTS, approvalsApi, type ApprovalRow } from '@/lib/api/requests';
import { useListParams, useUrlState } from '@/lib/hooks/use-url-state';
import { Can, useCan, useSession } from '@/lib/session';
import { plural, sentenceCase } from '@/lib/utils';
import { ApproveDialog, DelegateDialog, OverrideDialog, RejectDialog } from './dialogs';

const subjectOptions = APPROVAL_SUBJECTS.map((s) => ({ value: s, label: sentenceCase(s) }));

type Action = 'approve' | 'reject' | 'delegate' | 'override';

function ActionDialogs({ target, onClose }: { target: { action: Action; row: ApprovalRow } | null; onClose: () => void }) {
  const { me } = useSession();
  const row = target?.row;
  const common = row ? { approvalId: row.id, subject: row.subjectLabel, onOpenChange: (o: boolean) => !o && onClose() } : null;
  return (
    <>
      {common && row && (
        <>
          <ApproveDialog writeOff={row.subjectType === 'WRITE_OFF'} {...common} open={target?.action === 'approve'} inPlaceOf={row.approver?.id !== me?.user.id ? row.approver?.name : null} />
          <RejectDialog {...common} open={target?.action === 'reject'} />
          <DelegateDialog {...common} open={target?.action === 'delegate'} />
          <OverrideDialog {...common} open={target?.action === 'override'} requester={row.requester?.name} />
        </>
      )}
    </>
  );
}

function SubjectCell({ row }: { row: ApprovalRow }) {
  return (
    <div className="min-w-0">
      <div className="flex flex-wrap items-center gap-1.5">
        {row.href ? (
          <Link href={row.href} className="font-medium text-accent hover:underline">
            {row.subjectLabel}
          </Link>
        ) : (
          <span className="font-medium">{row.subjectLabel}</span>
        )}
        <Badge>{sentenceCase(row.subjectType)}</Badge>
        {row.escalated && <StatusBadge value="ESCALATED" />}
      </div>
      {row.subjectSummary && <p className="max-w-[60ch] truncate text-xs text-fg-muted">{row.subjectSummary}</p>}
    </div>
  );
}

// ---- inbox (SCR-13) -----------------------------------------------------------------------------------------------

const BUCKETS = [
  { key: 'today', title: 'Waiting today', test: (d: number | null) => d === null || d < 1 },
  { key: 'few', title: 'Waiting 1 to 2 days', test: (d: number | null) => d !== null && d >= 1 && d < 3 },
  { key: 'late', title: 'Waiting 3 to 6 days', test: (d: number | null) => d !== null && d >= 3 && d < 7 },
  { key: 'old', title: 'Waiting a week or more', test: (d: number | null) => d !== null && d >= 7 },
];

function Row({ row, meId, tab, onAction }: { row: ApprovalRow; meId?: string; tab: string; onAction: (a: Action, r: ApprovalRow) => void }) {
  const own = !!meId && row.requester?.id === meId;
  const live = tab !== 'decided';
  return (
    <li className="flex flex-col gap-2 px-4 py-3 text-[13px] sm:flex-row sm:items-center sm:gap-4">
      <div className="min-w-0 flex-1">
        <SubjectCell row={row} />
        <MetaLine
          className="mt-0.5"
          parts={[
            ...(row.requester ? [{ label: 'From', value: row.requester.name, kind: 'person' as const }] : []),
            { label: 'Step', value: row.stepCount ? `${row.stepOrder} of ${row.stepCount}` : String(row.stepOrder) },
            ...(row.delegatedToMe && row.approver ? [{ label: 'Delegated by', value: row.approver.name }] : []),
            ...(row.amount !== null ? [{ label: 'Amount', value: <Money value={row.amount} /> }] : []),
          ]}
        />
        {!live && row.comment && <p className="mt-0.5 max-w-[65ch] text-xs">{row.comment}</p>}
      </div>
      {live ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-fg-muted">
            <AgeText iso={row.activatedAt} />
          </span>
          <Button size="sm" variant="success" onClick={() => onAction('approve', row)} disabled={own} aria-label={`Approve ${row.subjectLabel}`}>
            Approve
          </Button>
          <Button variant="danger" size="sm" onClick={() => onAction('reject', row)} disabled={own} aria-label={`Reject ${row.subjectLabel}`}>
            Reject
          </Button>
          <Button size="sm" onClick={() => onAction('delegate', row)} aria-label={`Delegate ${row.subjectLabel}`}>
            Delegate
          </Button>
        </div>
      ) : (
        <div className="flex items-center gap-2">
          <StatusBadge value={row.status} />
          <span className="text-xs text-fg-muted">
            {row.decidedAt ? new Date(row.decidedAt).toLocaleDateString('en-GB', { timeZone: 'Asia/Karachi', day: '2-digit', month: 'short', year: 'numeric' }) : ''}
          </span>
        </div>
      )}
    </li>
  );
}

function Inbox() {
  const { me } = useSession();
  const url = useUrlState();
  const tab = url.get('tab') ?? 'waiting';
  const subject = url.get('subject') ?? '';
  const page = Number.parseInt(url.get('page') ?? '1', 10) || 1;
  const [target, setTarget] = useState<{ action: Action; row: ApprovalRow } | null>(null);
  const canAll = useCan('approvals.decide.any');

  const query = useQuery({
    queryKey: ['approvals', 'inbox', tab, subject, page],
    queryFn: () =>
      approvalsApi.list({
        page,
        pageSize: 50,
        ...(tab === 'decided'
          ? { 'filter[decided]': 'true' }
          : tab === 'delegated'
            ? { 'filter[status]': 'PENDING,ESCALATED', 'filter[delegatedToMe]': 'true' }
            : { 'filter[status]': 'PENDING,ESCALATED', 'filter[mine]': 'true' }),
        ...(subject ? { 'filter[subject]': subject } : {}),
      }),
    placeholderData: keepPreviousData,
  });

  const rows = query.data?.items ?? [];
  const groups = useMemo(() => {
    const now = Date.now();
    return BUCKETS.map((b) => ({ ...b, rows: rows.filter((r) => b.test(ageInDays(r.activatedAt, now))) })).filter((g) => g.rows.length);
  }, [rows]);

  const list = (
    <div className="flex flex-col gap-3" aria-busy={query.isFetching}>
      {query.isLoading ? (
        <ScreenSkeleton />
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : rows.length === 0 ? (
        <EmptyState
          title={tab === 'decided' ? 'Nothing decided yet' : 'You are all caught up'}
          description={tab === 'decided' ? 'Decisions you make show up here.' : 'Items that need your decision show up here.'}
        />
      ) : tab === 'decided' ? (
        <Card>
          <ul className="divide-y divide-border">
            {rows.map((r) => (
              <Row key={r.id} row={r} meId={me?.user.id} tab={tab} onAction={(a, row) => setTarget({ action: a, row })} />
            ))}
          </ul>
        </Card>
      ) : (
        groups.map((g) => (
          <section key={g.key} aria-label={g.title}>
            <h2 className="mb-1 text-xs font-medium text-fg-muted">
              {g.title} <span className="tnum">({g.rows.length})</span>
            </h2>
            <Card>
              <ul className="divide-y divide-border">
                {g.rows.map((r) => (
                  <Row key={r.id} row={r} meId={me?.user.id} tab={tab} onAction={(a, row) => setTarget({ action: a, row })} />
                ))}
              </ul>
            </Card>
          </section>
        ))
      )}
      {query.data && query.data.total > query.data.pageSize && (
        <Pagination page={page} pageSize={query.data.pageSize} total={query.data.total} onPageChange={(p) => url.set({ page: p <= 1 ? null : p })} />
      )}
    </div>
  );

  return (
    <>
      <PageHeader
        title="Approvals"
        description={query.data ? `${plural(query.data.total, 'item')} in this view.` : undefined}
        actions={
          <>
            <Can perm="requests.approve">
              <LinkButton href="/approvals/delegations">Delegations</LinkButton>
            </Can>
            {canAll && <LinkButton href="/approvals/all">All pending</LinkButton>}
          </>
        }
      />
      <div className="mb-3 flex flex-wrap gap-2">
        <div className="w-48">
          <Select
            aria-label="Subject"
            value={subject}
            onValueChange={(v) => url.set({ subject: v || null, page: null })}
            options={[{ value: '', label: 'Subject: any' }, ...subjectOptions]}
            className={subject ? 'border-accent' : undefined}
          />
        </div>
      </div>
      <Tabs
        value={tab}
        onValueChange={(v) => url.set({ tab: v === 'waiting' ? null : v, page: null })}
        items={[
          { value: 'waiting', label: 'Waiting', content: list },
          { value: 'delegated', label: 'Delegated to me', content: list },
          { value: 'decided', label: 'Decided', content: list },
        ]}
      />
      <ActionDialogs target={target} onClose={() => setTarget(null)} />
    </>
  );
}

export function ApprovalsInboxScreen() {
  return (
    <Suspense>
      <Inbox />
    </Suspense>
  );
}

// ---- all pending (SCR-80) -----------------------------------------------------------------------------------------

function AllPending() {
  const { me } = useSession();
  const list = useListParams();
  const [target, setTarget] = useState<{ action: Action; row: ApprovalRow } | null>(null);
  const canOverride = useCan('approvals.override');
  const query = useQuery({
    queryKey: ['approvals', 'all', list.params],
    queryFn: () => approvalsApi.list(listQuery(list.params, { 'filter[all]': 'true', 'filter[status]': 'PENDING,ESCALATED' })),
    placeholderData: keepPreviousData,
  });
  const columns: Column<ApprovalRow>[] = [
    { key: 'subject', header: 'Subject', primary: true, cell: (r) => <SubjectCell row={r} /> },
    { key: 'requester', header: 'Requester', cell: (r) => (r.requester ? <PersonLink id={r.requester.id} name={r.requester.name} /> : '-') },
    { key: 'step', header: 'Step', cell: (r) => <span className="tnum">{r.stepOrder}</span> },
    { key: 'approver', header: 'Assigned approver', cell: (r) => r.approver?.name ?? '-' },
    { key: 'activatedAt', header: 'Waiting', cell: (r) => <AgeText iso={r.activatedAt} /> },
  ];
  return (
    <>
      <PageHeader
        title="All pending approvals"
        breadcrumbs={[{ label: 'Approvals', href: '/approvals' }, { label: 'All pending' }]}
        description="Every waiting step of every chain. Deciding here is recorded as a decision in place of the assigned approver."
      />
      <DataTable
        caption="All pending approvals"
        columns={columns}
        query={query}
        list={list}
        rowKey={(r) => r.id}
        rowActions={(r) => {
          const own = r.requester?.id === me?.user.id;
          return [
            { key: 'approve', label: 'Approve', disabled: own, onSelect: () => setTarget({ action: 'approve', row: r }) },
            { key: 'reject', label: 'Reject', disabled: own, onSelect: () => setTarget({ action: 'reject', row: r }) },
            ...(canOverride ? [{ key: 'override', label: 'Override', danger: true, disabled: own, onSelect: () => setTarget({ action: 'override', row: r }) }] : []),
            ...(r.href ? [{ key: 'open', label: 'Open', href: r.href }] : []),
          ];
        }}
        empty={{ title: 'Nothing is waiting', description: 'No step of any chain is pending.' }}
        toolbar={
          <>
            <SearchFilter list={list} placeholder="Search requester or subject" />
            <SelectFilter list={list} name="subject" label="Subject" options={subjectOptions} />
            <ClearFilters list={list} />
          </>
        }
      />
      <ActionDialogs target={target} onClose={() => setTarget(null)} />
    </>
  );
}

export function AllPendingScreen() {
  const { isLoading } = useSession();
  const allowed = useCan('approvals.decide.any');
  // Check the permission first, so a user without it never sends the request that would answer 403.
  if (isLoading) return <ScreenSkeleton />;
  if (!allowed) {
    return (
      <>
        <PageHeader title="All pending approvals" breadcrumbs={[{ label: 'Approvals', href: '/approvals' }, { label: 'All pending' }]} />
        <NoAccess />
      </>
    );
  }
  return (
    <Suspense>
      <AllPending />
    </Suspense>
  );
}
