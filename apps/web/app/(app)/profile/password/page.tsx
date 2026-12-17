'use client';

import { useRouter } from 'next/navigation';
import { ChangePasswordForm } from '@/components/forms/change-password-form';
import { Card, CardBody, PageHeader } from '@/components/ui';

export default function ChangePasswordPage() {
  const router = useRouter();
  return (
    <div className="max-w-md">
      <PageHeader title="Change password" breadcrumbs={[{ label: 'Profile', href: '/profile' }, { label: 'Change password' }]} description="Other devices are signed out when you change it." />
      <Card>
        <CardBody>
          <ChangePasswordForm onDone={() => router.push('/profile')} />
        </CardBody>
      </Card>
    </div>
  );
}
