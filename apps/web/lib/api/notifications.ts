import { queryOptions } from '@tanstack/react-query';
import { api } from './client';
import type { Page } from './types';

export interface InboxNotification {
  id: string;
  type: string;
  title: string;
  message: string;
  link: string | null;
  readAt: string | null;
  createdAt: string;
}

interface NotificationFilters {
  page: number;
  pageSize: number;
  unread?: boolean;
  type?: string;
  from?: string;
  to?: string;
}

export type NotificationAction = { action: 'read' | 'unread' | 'dismiss'; id: string } | { action: 'read-all' | 'unread-all' };

export function notificationKey(userId: string) {
  return ['notifications', userId] as const;
}

export function unreadCountOptions(userId: string) {
  return queryOptions({
    queryKey: [...notificationKey(userId), 'unread-count'],
    queryFn: ({ signal }) => api.get<{ count: number }>('/notifications/unread-count', undefined, { signal }),
    refetchInterval: 60_000,
  });
}

export function notificationOptions(userId: string, filters: NotificationFilters) {
  return queryOptions({
    queryKey: [...notificationKey(userId), 'list', filters],
    queryFn: ({ signal }) => api.get<Page<InboxNotification>>('/notifications', { ...filters }, { signal }),
    refetchInterval: 60_000,
  });
}

export async function updateNotifications(change: NotificationAction) {
  if ('id' in change) {
    const path = `/notifications/${encodeURIComponent(change.id)}`;
    if (change.action === 'dismiss') await api.delete(path);
    else await api.post(`${path}/${change.action}`);
    return;
  }
  return api.post<{ updated: number }>(`/notifications/${change.action}`);
}

export interface NotificationPreferences {
  items: { type: string; enabled: boolean }[];
  criticalTypes: string[];
}

export const notificationPreferencesKey = ['notifications', 'preferences'] as const;

export const notificationPreferencesApi = {
  get: () => api.get<NotificationPreferences>('/notifications/preferences'),
  save: (items: NotificationPreferences['items']) => api.put<NotificationPreferences>('/notifications/preferences', { items }),
};
