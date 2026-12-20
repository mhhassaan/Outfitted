import { Suspense } from 'react';
import { ScreenSkeleton } from '@/components/workflow/shared';
import { PurchaseOrdersScreen } from '@/components/purchases/purchase-lists';

export default function Page() {
  return (
    <Suspense fallback={<ScreenSkeleton />}>
      <PurchaseOrdersScreen />
    </Suspense>
  );
}
