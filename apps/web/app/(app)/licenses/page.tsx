import { Suspense } from 'react';
import { LicensesScreen } from '@/components/licenses/licenses-screen';

export const metadata = { title: 'Licenses' };

export default function LicensesPage() {
  return (
    <Suspense>
      <LicensesScreen />
    </Suspense>
  );
}
