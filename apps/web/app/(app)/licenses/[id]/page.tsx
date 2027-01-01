import { OwnScopeRedirect } from '@/components/shell/own-scope-redirect';
import { Suspense } from 'react';
import { LicenseDetail } from '@/components/licenses/license-detail';

export default async function LicenseDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <OwnScopeRedirect perm="licenses.read" to="/my-items?tab=seats">
      <Suspense>
        <LicenseDetail id={id} />
      </Suspense>
    </OwnScopeRedirect>
  );
}
