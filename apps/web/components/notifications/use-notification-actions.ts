'use client';

import { useIsMutating, useMutation, useQueryClient } from '@tanstack/react-query';
import { notify } from '@/components/ui';
import { notificationKey, updateNotifications } from '@/lib/api/notifications';
import { plural } from '@/lib/utils';

export function useNotificationActions(userId: string) {
  const client = useQueryClient();
  const key = [...notificationKey(userId), 'update'];
  const busy = useIsMutating({ mutationKey: key }) > 0;
  const { mutate } = useMutation({
    mutationKey: key,
    mutationFn: updateNotifications,
    onSuccess: async (result, change) => {
      if (result) {
        notify.success(`${plural(result.updated, 'notification')} marked ${change.action === 'read-all' ? 'read' : 'unread'}.`);
      } else if (change.action === 'dismiss') {
        notify.success('Notification dismissed.');
      }
      await Promise.all([client.invalidateQueries({ queryKey: notificationKey(userId) }), client.invalidateQueries({ queryKey: ['dashboard', userId] })]);
    },
    onError: (error) => notify.error(error, 'Could not update notifications'),
  });
  return { change: mutate, busy };
}
