import { Suspense } from 'react';
import { ReclaimScreen } from '@/components/licenses/reclaim-screen';

export const metadata = { title: 'Unused seats' };

export default function ReclaimPage() {
  return (
    <Suspense>
      <ReclaimScreen />
    </Suspense>
  );
}
