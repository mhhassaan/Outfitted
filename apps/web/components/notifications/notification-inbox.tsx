'use client';

import { useQuery } from '@tanstack/react-query';
import { CheckCheck, ListTodo, Mail, MoreHorizontal } from 'lucide-react';
import Link from 'next/link';
import { useEffect } from 'react';
import { Badge, Button, DropdownMenu, EmptyState, ErrorState, Field, IconButton, Input, PageHeader, Pagination, Select, Skeleton, buttonVariants } from '@/components/ui';
import { notificationOptions, unreadCountOptions, type InboxNotification } from '@/lib/api/notifications';
import { formatDate, formatNumber } from '@/lib/format';
import { useListParams } from '@/lib/hooks/use-url-state';
import { useSession } from '@/lib/session';
import { NotificationRow } from './notification-row';
import { notificationTypeOptions } from './notification-types';
import { useNotificationActions } from './use-notification-actions';

const statusOptions = [
  { value: 'all', label: 'All notifications' },
  { value: 'unread', label: 'Unread' },
  { value: 'read', label: 'Read' },
];
const typeOptions = [{ value: 'all', label: 'All types' }, ...notificationTypeOptions];

export function NotificationInbox() {
  const { me } = useSession();
  return me ? <Inbox userId={me.user.id} /> : null;
}

function Inbox({ userId }: { userId: string }) {
  const { params, setFilter, setPage, setPageSize, clearFilters, set } = useListParams();
  const { page, pageSize, filters } = params;
  const status = statusOptions.find((option) => option.value === filters.status?.[0])?.value ?? 'all';
  const type = notificationTypeOptions.find((option) => option.value === filters.type?.[0])?.value;
  const from = filters.from?.[0] ?? '';
  const to = filters.to?.[0] ?? '';
  const invalidDates = !!(from && to && from > to);
  const filtered = status !== 'all' || !!type || !!from || !!to;
  const unread = useQuery(unreadCountOptions(userId)).data?.count;
  const query = useQuery({
    ...notificationOptions(userId, { page, pageSize, unread: status === 'all' ? undefined : status === 'unread', type, from, to }),
    enabled: !invalidDates,
  });
  const { change, busy } = useNotificationActions(userId);
  const data = query.data;
  const lastPage = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : page;

  useEffect(() => {
    if (page > lastPage) set({ page: lastPage === 1 ? null : lastPage }, { replace: true });
  }, [lastPage, page, set]);

  const groups = new Map<string, InboxNotification[]>();
  for (const item of data?.items ?? []) {
    const day = formatDate(item.createdAt);
    const group = groups.get(day);
    if (group) group.push(item);
    else groups.set(day, [item]);
  }

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-2.5">
            Notifications
            {unread !== undefined && (
              <Badge tone={unread ? 'info' : 'neutral'} aria-live="polite">
                {formatNumber(unread)} unread
              </Badge>
            )}
          </span>
        }
        actions={
          <>
            <Link href="/waiting" className={buttonVariants()}>
              <ListTodo className="size-4" aria-hidden /> Waiting for me
            </Link>
            <Button disabled={busy || unread === 0} leftIcon={<CheckCheck className="size-4" aria-hidden />} onClick={() => change({ action: 'read-all' })}>
              Mark all read
            </Button>
            <DropdownMenu
              trigger={
                <IconButton variant="secondary" label="More inbox actions">
                  <MoreHorizontal className="size-4" aria-hidden />
                </IconButton>
              }
              entries={[{ key: 'unread-all', label: 'Mark all unread', icon: <Mail aria-hidden />, disabled: busy, onSelect: () => change({ action: 'unread-all' }) }]}
            />
          </>
        }
      />
      <section aria-label="Notification inbox" className="rounded-card border border-border bg-surface">
        <div className="grid grid-cols-2 gap-3 border-b border-border p-4 lg:grid-cols-[minmax(9.5rem,0.8fr)_minmax(12rem,1.2fr)_minmax(8rem,0.7fr)_minmax(8rem,0.7fr)_auto] lg:items-end">
          <Field label="Status">{({ id }) => <Select id={id} value={status} options={statusOptions} onValueChange={(value) => setFilter('status', value === 'all' ? null : value)} />}</Field>
          <Field label="Type">{({ id }) => <Select id={id} value={type ?? 'all'} options={typeOptions} onValueChange={(value) => setFilter('type', value === 'all' ? null : value)} />}</Field>
          <Field label="From" className="min-w-0">
            {({ id }) => <Input id={id} type="date" value={from} aria-invalid={invalidDates || undefined} onChange={(event) => setFilter('from', event.target.value || null)} />}
          </Field>
          <Field label="To" className="min-w-0">
            {({ id }) => <Input id={id} type="date" value={to} aria-invalid={invalidDates || undefined} onChange={(event) => setFilter('to', event.target.value || null)} />}
          </Field>
          {filtered && (
            <Button variant="ghost" className="justify-self-start" onClick={clearFilters}>
              Clear filters
            </Button>
          )}
        </div>
        {invalidDates ? (
          <p role="alert" className="px-4 py-6 text-[13px] text-danger-fg">
            The end date must be on or after the start date.
          </p>
        ) : query.isPending || page > lastPage ? (
          <div className="space-y-3 p-4" aria-busy="true" aria-label="Loading notifications">
            <Skeleton className="h-16" />
            <Skeleton className="h-16" />
            <Skeleton className="h-16" />
          </div>
        ) : query.isError && !data ? (
          <ErrorState title="Could not load notifications" error={query.error} onRetry={() => void query.refetch()} />
        ) : !data?.items.length ? (
          <EmptyState
            title={filtered ? 'No matching notifications' : 'No notifications yet'}
            description={filtered ? 'Try a different status, type or date range.' : 'New alerts and updates will appear here.'}
            action={filtered ? <Button onClick={clearFilters}>Clear filters</Button> : undefined}
          />
        ) : (
          <>
            {Array.from(groups, ([day, items]) => (
              <section key={day} aria-label={day} className="border-b border-border">
                <h2 className="border-b border-border bg-surface-2 px-4 py-2 text-xs font-semibold text-fg-muted">{day}</h2>
                <ul className="divide-y divide-border">
                  {items.map((item) => (
                    <NotificationRow key={item.id} item={item} busy={busy} onChange={change} />
                  ))}
                </ul>
              </section>
            ))}
            <div className="p-4">
              <Pagination page={page} pageSize={pageSize} total={data.total} onPageChange={setPage} onPageSizeChange={setPageSize} />
            </div>
          </>
        )}
      </section>
    </div>
  );
}
