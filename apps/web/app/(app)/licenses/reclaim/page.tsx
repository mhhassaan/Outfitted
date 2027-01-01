import { Suspense } from 'react';
import { RequireAccess } from '@/components/domain/require-access';
import { ReclaimScreen } from '@/components/licenses/reclaim-screen';

export const metadata = { title: 'Unused seats' };

export default function ReclaimPage() {
  return (
    <RequireAccess perm="licenses.assign" title="Unused seats">
      <Suspense>
        <ReclaimScreen />
      </Suspense>
    </RequireAccess>
  );
}
