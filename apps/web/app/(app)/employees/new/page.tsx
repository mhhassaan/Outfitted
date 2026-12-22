'use client';

import { EmployeeForm } from '@/components/domain/people/employee-form';
import { PageHeader } from '@/components/ui';

export default function NewEmployeePage() {
  return (
    <>
      <PageHeader title="Add employee" breadcrumbs={[{ label: 'Employees', href: '/employees' }, { label: 'New' }]} />
      <EmployeeForm />
    </>
  );
}
