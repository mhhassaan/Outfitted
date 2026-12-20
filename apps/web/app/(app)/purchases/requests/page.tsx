import { Suspense } from 'react';
import { ScreenSkeleton } from '@/components/workflow/shared';
import { PurchaseRequestsScreen } from '@/components/purchases/purchase-lists';

export default function Page() {
  return (
    <Suspense fallback={<ScreenSkeleton />}>
      <PurchaseRequestsScreen />
    </Suspense>
  );
}
