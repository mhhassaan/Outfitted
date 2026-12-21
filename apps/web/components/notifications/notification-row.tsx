'use client';

import { ArrowUpRight, Bell, Mail, MailOpen, X } from 'lucide-react';
import Link from 'next/link';
import { IconButton, Tooltip } from '@/components/ui';
import type { InboxNotification, NotificationAction } from '@/lib/api/notifications';
import { formatDateTime, formatRelativeOrDate } from '@/lib/format';
import { cn, safeReturnTo } from '@/lib/utils';
import { notificationTypeLabel } from './notification-types';

export function NotificationRow({
  item,
  compact,
  busy,
  onChange,
  onNavigate,
}: {
  item: InboxNotification;
  compact?: boolean;
  busy: boolean;
  onChange: (change: NotificationAction) => void;
  onNavigate?: () => void;
}) {
  const unread = item.readAt === null;
  const href = safeReturnTo(item.link?.replace(/\t/g, ''), '');
  const markLabel = unread ? 'Mark as read' : 'Mark as unread';
  const MarkIcon = unread ? MailOpen : Mail;
  return (
    <li className={cn('flex items-start gap-3 px-4 py-3', unread && 'bg-accent-soft/35')}>
      <span aria-hidden className={cn('relative grid shrink-0 place-items-center rounded-full', compact ? 'size-7' : 'size-9', unread ? 'bg-accent-soft text-accent' : 'bg-surface-2 text-fg-subtle')}>
        <Bell className="size-4" />
        {unread && <span className="absolute right-0 top-0 size-2 rounded-full bg-accent ring-2 ring-surface" />}
      </span>
      <div className="min-w-0 flex-1">
        {unread && <span className="sr-only">Unread. </span>}
        {href ? (
          <Link
            href={href}
            className="inline text-[13px] font-semibold break-words hover:text-accent hover:underline"
            onNavigate={() => {
              if (unread && !busy) onChange({ action: 'read', id: item.id });
              onNavigate?.();
            }}
          >
            {item.title} <ArrowUpRight className="inline size-3 text-fg-subtle" aria-hidden />
          </Link>
        ) : (
          <p className="text-[13px] font-semibold break-words">{item.title}</p>
        )}
        <p className={cn('mt-0.5 break-words text-fg-muted', compact ? 'text-xs' : 'text-[13px]')}>{item.message}</p>
        <p className="mt-1 flex flex-wrap gap-x-2 text-xs text-fg-muted">
          {!compact && <span>{notificationTypeLabel(item.type)}</span>}
          <time dateTime={item.createdAt} title={formatDateTime(item.createdAt)}>
            {formatRelativeOrDate(item.createdAt)}
          </time>
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <Tooltip label={markLabel}>
          <IconButton size="sm" label={`${markLabel}: ${item.title}`} disabled={busy} onClick={() => onChange({ action: unread ? 'read' : 'unread', id: item.id })}>
            <MarkIcon className="size-4" aria-hidden />
          </IconButton>
        </Tooltip>
        {!compact && (
          <Tooltip label="Dismiss notification">
            <IconButton size="sm" label={`Dismiss: ${item.title}`} disabled={busy} onClick={() => onChange({ action: 'dismiss', id: item.id })}>
              <X className="size-4" aria-hidden />
            </IconButton>
          </Tooltip>
        )}
      </div>
    </li>
  );
}
