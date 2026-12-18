'use client';

import { EmployeeForm } from '@/components/domain/people/employee-form';
import { PageHeader } from '@/components/ui';

export default function NewEmployeePage() {
  return (
    <>
      <PageHeader title="Add employee" breadcrumbs={[{ label: 'Employees', href: '/employees' }, { label: 'New' }]} description="A temporary password is generated and shown once after saving." />
      <EmployeeForm />
    </>
  );
}
