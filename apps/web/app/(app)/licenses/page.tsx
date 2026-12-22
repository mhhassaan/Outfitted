import { OwnScopeRedirect } from '@/components/shell/own-scope-redirect';
import { Suspense } from 'react';
import { LicensesScreen } from '@/components/licenses/licenses-screen';

export const metadata = { title: 'Licenses' };

export default function LicensesPage() {
  return (
    <OwnScopeRedirect perm="licenses.read" to="/my-items?tab=seats">
      <Suspense>
        <LicensesScreen />
      </Suspense>
    </OwnScopeRedirect>
  );
}
