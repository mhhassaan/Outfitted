'use client';

import { useRouter } from 'next/navigation';
import { PageHeader } from '@/components/ui';
import { ViewOnlyBanner } from '../../_components/kit';
import { VendorForm } from '../vendor-form';

export default function NewVendorPage() {
  const router = useRouter();
  return (
    <>
      <PageHeader title="New vendor" breadcrumbs={[{ label: 'Settings', href: '/settings' }, { label: 'Vendors', href: '/settings/vendors' }, { label: 'New' }]} />
      <ViewOnlyBanner manage="vendors.manage" />
      <VendorForm onSaved={(v) => router.push(`/settings/vendors/${v.id}`)} onCancel={() => router.push('/settings/vendors')} />
    </>
  );
}
