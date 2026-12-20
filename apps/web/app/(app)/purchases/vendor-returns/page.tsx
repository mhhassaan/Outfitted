import { Suspense } from 'react';
import { ScreenSkeleton } from '@/components/workflow/shared';
import { VendorReturnsScreen } from '@/components/purchases/purchase-lists';

export default function Page() {
  return (
    <Suspense fallback={<ScreenSkeleton />}>
      <VendorReturnsScreen />
    </Suspense>
  );
}
