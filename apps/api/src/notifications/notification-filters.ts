import { NotificationType, Prisma } from '@prisma/client';
import { ApiError } from '../common/api-error';
import { parseFilters } from '../common/pagination';

const FILTERS = ['unread', 'type', 'from', 'to'] as const;
const DAY_MS = 86_400_000;

function invalid(field: string, message: string): never {
  throw new ApiError('INVALID_FILTER', `${field} ${message}`, { field });
}

function localMidnight(field: 'from' | 'to', value: string | undefined): Date | undefined {
  if (value === undefined) return undefined;
  const utc = new Date(`${value}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(utc.getTime()) || utc.toISOString().slice(0, 10) !== value) {
    invalid(field, 'must be a valid YYYY-MM-DD date');
  }
  return new Date(`${value}T00:00:00+05:00`);
}

export function notificationFilters(query: Record<string, unknown>): Prisma.NotificationWhereInput {
  const filters = parseFilters(query, FILTERS);
  const value = (field: (typeof FILTERS)[number]): string | undefined => {
    const values = filters[field] ?? [];
    const flat = query[field];
    if (values.length > 1 || (flat !== undefined && (values.length || typeof flat !== 'string'))) invalid(field, 'must have a single value');
    return typeof flat === 'string' ? flat : values[0];
  };

  const unread = value('unread');
  if (unread !== undefined && unread !== 'true' && unread !== 'false') invalid('unread', 'must be true or false');
  const type = value('type');
  if (type !== undefined && !Object.values<string>(NotificationType).includes(type)) invalid('type', 'must be a notification type');
  const from = localMidnight('from', value('from'));
  const to = localMidnight('to', value('to'));
  if (from && to && from > to) invalid('to', 'must be on or after from');

  return {
    readAt: unread === undefined ? undefined : unread === 'true' ? null : { not: null },
    type: type as NotificationType | undefined,
    createdAt: from || to ? { gte: from, lt: to ? new Date(to.getTime() + DAY_MS) : undefined } : undefined,
  };
}
