import { Suspense } from 'react';
import { ScreenSkeleton } from '@/components/workflow/shared';
import { VendorReturnFormScreen } from '@/components/purchases/vendor-returns';

export default function Page() {
  return (
    <Suspense fallback={<ScreenSkeleton />}>
      <VendorReturnFormScreen />
    </Suspense>
  );
}
