import { Suspense } from 'react';
import { NotificationInbox } from '@/components/notifications/notification-inbox';
import { PageHeader, Skeleton } from '@/components/ui';

export default function Page() {
  return (
    <Suspense
      fallback={
        <>
          <PageHeader title="Notifications" />
          <Skeleton className="h-48" />
        </>
      }
    >
      <NotificationInbox />
    </Suspense>
  );
}
