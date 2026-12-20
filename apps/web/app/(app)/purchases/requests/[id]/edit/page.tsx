import { Suspense } from 'react';
import { ScreenSkeleton } from '@/components/workflow/shared';
import { PurchaseRequestFormScreen } from '@/components/purchases/request-form';

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <Suspense fallback={<ScreenSkeleton />}>
      <PurchaseRequestFormScreen id={id} />
    </Suspense>
  );
}
