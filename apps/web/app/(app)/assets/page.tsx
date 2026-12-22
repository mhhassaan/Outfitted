import { OwnScopeRedirect } from '@/components/shell/own-scope-redirect';
import { Suspense } from 'react';
import { AssetsScreen } from '@/components/assets/assets-screen';

export const metadata = { title: 'Assets' };

export default function AssetsPage() {
  return (
    <OwnScopeRedirect perm="assets.read" to="/my-items">
      <Suspense>
        <AssetsScreen />
      </Suspense>
    </OwnScopeRedirect>
  );
}
