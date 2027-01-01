import { Suspense } from 'react';
import { RequireAccess } from '@/components/domain/require-access';
import { AuditsScreen } from '@/components/assets/audits-screens';

export const metadata = { title: 'Physical audits' };

export default function AuditsPage() {
  return (
    <RequireAccess perm="assets.audit" title="Physical audits">
      <Suspense>
        <AuditsScreen />
      </Suspense>
    </RequireAccess>
  );
}
