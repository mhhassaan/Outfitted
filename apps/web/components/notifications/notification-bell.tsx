'use client';

import { Popover as BasePopover } from '@base-ui/react/popover';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Bell, CheckCheck, ListTodo } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Button, EmptyState, ErrorState, IconButton, Popover, Skeleton, buttonVariants } from '@/components/ui';
import { notificationOptions, unreadCountOptions } from '@/lib/api/notifications';
import { formatNumber } from '@/lib/format';
import { NotificationRow } from './notification-row';
import { useNotificationActions } from './use-notification-actions';

export function NotificationBell({ userId }: { userId: string }) {
  const [open, setOpen] = useState(false);
  const unread = useQuery(unreadCountOptions(userId)).data?.count;
  const recent = useQuery({ ...notificationOptions(userId, { page: 1, pageSize: 50 }), enabled: open });
  const { change, busy } = useNotificationActions(userId);
  const close = () => setOpen(false);
  return (
    <Popover
      open={open}
      onOpenChange={setOpen}
      align="end"
      className="grid max-h-[min(36rem,calc(100dvh-5rem))] w-[min(26rem,calc(100vw-1.5rem))] grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden p-0"
      trigger={
        <IconButton label={unread ? `Notifications, ${formatNumber(unread)} unread` : 'Notifications'} className="relative" title="Notifications">
          <Bell className="size-4" aria-hidden />
          {!!unread && (
            <span
              aria-hidden
              className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-accent px-1 text-[10px] font-semibold leading-none text-accent-fg ring-2 ring-surface tnum"
            >
              {unread > 99 ? '99+' : unread}
            </span>
          )}
        </IconButton>
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
        <div>
          <BasePopover.Title className="text-sm font-semibold">Notifications</BasePopover.Title>
          {unread !== undefined && (
            <p className="text-xs text-fg-muted" aria-live="polite">
              {formatNumber(unread)} unread
            </p>
          )}
        </div>
        <Button size="sm" variant="ghost" disabled={busy || unread === 0} leftIcon={<CheckCheck className="size-4" aria-hidden />} onClick={() => change({ action: 'read-all' })}>
          Mark all read
        </Button>
      </div>
      <div className="min-h-0 overflow-y-auto overscroll-contain">
        {recent.isPending ? (
          <div className="space-y-3 p-4" aria-busy="true" aria-label="Loading notifications">
            <Skeleton className="h-11" />
            <Skeleton className="h-11" />
            <Skeleton className="h-11" />
          </div>
        ) : recent.isError && !recent.data ? (
          <ErrorState title="Could not load notifications" error={recent.error} onRetry={() => void recent.refetch()} />
        ) : recent.data?.items.length ? (
          <ul className="divide-y divide-border">
            {recent.data.items.map((item) => (
              <NotificationRow key={item.id} item={item} compact busy={busy} onChange={change} onNavigate={close} />
            ))}
          </ul>
        ) : (
          <EmptyState title="No notifications yet" />
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-1 border-t border-border px-3 py-2">
        <Link href="/waiting" onNavigate={close} className={buttonVariants({ size: 'sm', variant: 'ghost' })}>
          <ListTodo className="size-4" aria-hidden /> Waiting for me
        </Link>
        <Link href="/notifications" onNavigate={close} className={buttonVariants({ size: 'sm', variant: 'link' })}>
          Open inbox <ArrowRight className="size-4" aria-hidden />
        </Link>
      </div>
    </Popover>
  );
}
