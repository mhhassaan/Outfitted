'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { notificationTypeLabel } from '@/components/notifications/notification-types';
import { Button, Card, CardBody, CardHeader, CardTitle, Checkbox, ErrorState, PageHeader, Skeleton, notify } from '@/components/ui';
import { notificationPreferencesApi, notificationPreferencesKey } from '@/lib/api/notifications';

export default function NotificationPreferencesPage() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: notificationPreferencesKey, queryFn: notificationPreferencesApi.get });
  // Types the user switched off in this form. `null` means the form shows the saved choice.
  const [draft, setDraft] = useState<Set<string> | null>(null);
  const saved = new Set((q.data?.items ?? []).filter((i) => !i.enabled).map((i) => i.type));
  const off = draft ?? saved;
  const dirty = draft !== null && (draft.size !== saved.size || [...draft].some((t) => !saved.has(t)));

  const save = useMutation({
    mutationFn: () => notificationPreferencesApi.save([...off]),
    onSuccess: (data) => {
      qc.setQueryData(notificationPreferencesKey, data);
      setDraft(null);
      notify.success('Notification choices saved');
    },
    onError: (e) => notify.error(e),
  });

  const toggle = (type: string, on: boolean) => {
    const next = new Set(off);
    if (on) next.delete(type);
    else next.add(type);
    setDraft(next);
  };

  const items = [...(q.data?.items ?? [])].sort((a, b) => notificationTypeLabel(a.type).localeCompare(notificationTypeLabel(b.type)));
  return (
    <div className="max-w-2xl">
      <PageHeader
        title="Notification choices"
        breadcrumbs={[{ label: 'My account', href: '/profile' }, { label: 'Notification choices' }]}
        description="Clear a box to stop that type of notification. Notices about approvals, security and system faults always arrive."
        actions={
          <Button variant="primary" disabled={!dirty} loading={save.isPending} onClick={() => save.mutate()}>
            Save
          </Button>
        }
      />
      {q.isLoading ? (
        <Skeleton className="h-64 w-full" />
      ) : q.error ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>Send me these</CardTitle>
          </CardHeader>
          <CardBody>
            <ul className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
              {items.map((i) => (
                <li key={i.type}>
                  <Checkbox label={notificationTypeLabel(i.type)} checked={!off.has(i.type)} onCheckedChange={(on) => toggle(i.type, on)} />
                </li>
              ))}
            </ul>
          </CardBody>
        </Card>
      )}
    </div>
  );
}
