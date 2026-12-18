'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { AuditList } from '@/components/domain/audit/entries';
import { formatAuditTime, karachiStart } from '@/components/domain/audit/format';
import { AuditNav } from '@/components/domain/audit/nav';
import { readPaging, UrlPager } from '@/components/domain/audit/pager';
import { LinkButton } from '@/components/domain/people/shared';
import { Badge, Button, Card, CardBody, CardHeader, CardTitle, EmptyState, ErrorState, Field, Input, PageHeader, Skeleton } from '@/components/ui';
import { auditApi } from '@/lib/api/audit';
import { usersApi } from '@/lib/api/people';
import { useUrlState } from '@/lib/hooks/use-url-state';
import { plural } from '@/lib/utils';

function Screen() {
  const { id } = useParams<{ id: string }>();
  const { search, get, set } = useUrlState();
  const { page, pageSize } = readPaging(get);
  const action = get('action') ?? '';
  const entityType = get('entityType') ?? '';
  const from = get('from') ?? '';
  const to = get('to') ?? '';
  const [draft, setDraft] = useState({ action, entityType, from: from.slice(0, 10), to: to.slice(0, 10) });
  const user = useQuery({ queryKey: ['users', id], queryFn: () => usersApi.get(id) });
  const q = useQuery({
    queryKey: ['audit', 'user', id, search.toString()],
    queryFn: ({ signal }) =>
      auditApi.userActivity(
        id,
        { page, pageSize, action: action || undefined, entityType: entityType || undefined, from: from ? karachiStart(from) : undefined, to: to ? karachiStart(to, 1) : undefined },
        signal,
      ),
    placeholderData: keepPreviousData,
    refetchOnWindowFocus: false,
    staleTime: 30_000,
  });
  const d = q.data;
  const name = user.data?.name ?? 'User';
  return (
    <>
      <PageHeader
        title={`Activity of ${name}`}
        breadcrumbs={[{ label: 'Audit log', href: '/audit' }, { label: name }]}
        description="Everything this person did, and everything done on their behalf, newest first."
        actions={<LinkButton href={`/employees/${id}`}>Open employee</LinkButton>}
      />
      <AuditNav />
      <form
        className="mb-4 grid gap-3 rounded-card border border-border bg-surface p-3 sm:grid-cols-2 lg:grid-cols-5 lg:items-end"
        onSubmit={(e) => {
          e.preventDefault();
          set({ action: draft.action.trim(), entityType: draft.entityType.trim(), from: draft.from, to: draft.to, page: null });
        }}
      >
        <Field label="Action">{({ id: i }) => <Input id={i} value={draft.action} placeholder="asset. or asset.create" onChange={(e) => setDraft((x) => ({ ...x, action: e.target.value }))} />}</Field>
        <Field label="Entity type">{({ id: i }) => <Input id={i} value={draft.entityType} placeholder="asset" onChange={(e) => setDraft((x) => ({ ...x, entityType: e.target.value }))} />}</Field>
        <Field label="From">{({ id: i }) => <Input id={i} type="date" value={draft.from} onChange={(e) => setDraft((x) => ({ ...x, from: e.target.value }))} />}</Field>
        <Field label="To (inclusive)">{({ id: i }) => <Input id={i} type="date" value={draft.to} onChange={(e) => setDraft((x) => ({ ...x, to: e.target.value }))} />}</Field>
        <div className="flex gap-2">
          <Button type="submit" variant="primary">
            Apply
          </Button>
          <Button
            onClick={() => {
              setDraft({ action: '', entityType: '', from: '', to: '' });
              set({ action: null, entityType: null, from: null, to: null, page: null });
            }}
          >
            Reset
          </Button>
        </div>
      </form>
      {q.isError && !d ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : (
        <div className="grid gap-4 xl:grid-cols-[1fr_22rem]">
          <div>
            {!d ? (
              <div className="flex flex-col gap-2">
                {Array.from({ length: 6 }, (_, i) => (
                  <Skeleton key={i} className="h-14 w-full" />
                ))}
              </div>
            ) : d.items.length === 0 ? (
              <div className="rounded-card border border-border bg-surface">
                <EmptyState title="No activity found" description="Nothing matches these filters." />
              </div>
            ) : (
              <>
                <p className="mb-2 text-xs text-fg-muted tnum">{plural(d.total, 'row')}</p>
                <AuditList rows={d.items} label="Activity" />
                <div className="mt-3">
                  <UrlPager total={d.total} page={d.page} pageSize={d.pageSize} />
                </div>
              </>
            )}
          </div>
          <Card className="h-fit">
            <CardHeader>
              <CardTitle>Sessions</CardTitle>
              <span className="text-xs text-fg-muted">{d ? plural(d.sessions.length, 'login') : ''}</span>
            </CardHeader>
            <CardBody>
              {!d ? (
                <Skeleton className="h-24" />
              ) : d.sessions.length === 0 ? (
                <p className="text-[13px] text-fg-subtle">No sessions on record.</p>
              ) : (
                <ul className="divide-y divide-border">
                  {d.sessions.map((s) => (
                    <li key={s.sessionId} className="flex flex-col gap-0.5 py-2 text-[13px]">
                      <span className="flex items-center gap-2">
                        <span className="tnum">{formatAuditTime(s.firstSeenAt)}</span>
                        {s.revoked ? <Badge>Ended</Badge> : <Badge tone="success">Active</Badge>}
                      </span>
                      <span className="text-xs text-fg-muted">last activity {formatAuditTime(s.lastActivityAt)}</span>
                      <span className="text-xs text-fg-muted break-all">
                        {s.ip ?? 'unknown IP'}
                        {s.userAgent && `, ${s.userAgent}`}
                      </span>
                      <a className="text-xs text-accent hover:underline" href={`/audit?sessionId=${encodeURIComponent(s.sessionId)}`}>
                        Rows of this session
                      </a>
                    </li>
                  ))}
                </ul>
              )}
            </CardBody>
          </Card>
        </div>
      )}
    </>
  );
}

export default function UserActivityPage() {
  return (
    <Suspense>
      <Screen />
    </Suspense>
  );
}
