import { Suspense } from 'react';
import { LicenseDetail } from '@/components/licenses/license-detail';

export default async function LicenseDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <Suspense>
      <LicenseDetail id={id} />
    </Suspense>
  );
}
