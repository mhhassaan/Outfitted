import { Suspense } from 'react';
import { DisposalsScreen } from '@/components/disposals/disposals-screen';

export default function DisposalsPage() {
  return (
    <Suspense>
      <DisposalsScreen />
    </Suspense>
  );
}
