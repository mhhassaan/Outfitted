import { Suspense } from 'react';
import { ScreenSkeleton } from '@/components/workflow/shared';
import { PurchaseRequestFormScreen } from '@/components/purchases/request-form';

export default function Page() {
  return (
    <Suspense fallback={<ScreenSkeleton />}>
      <PurchaseRequestFormScreen />
    </Suspense>
  );
}
