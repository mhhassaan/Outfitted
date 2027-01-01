import { Suspense } from 'react';
import { RequireAccess } from '@/components/domain/require-access';
import { DisposalsScreen } from '@/components/disposals/disposals-screen';

export default function DisposalsPage() {
  return (
    <RequireAccess perm="disposals.read" title="Disposals">
      <Suspense>
        <DisposalsScreen />
      </Suspense>
    </RequireAccess>
  );
}
