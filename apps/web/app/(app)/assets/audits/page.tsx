import { Suspense } from 'react';
import { AuditsScreen } from '@/components/assets/audits-screens';

export const metadata = { title: 'Physical audits' };

export default function AuditsPage() {
  return (
    <Suspense>
      <AuditsScreen />
    </Suspense>
  );
}
