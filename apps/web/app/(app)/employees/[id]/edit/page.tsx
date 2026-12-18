'use client';

import { useQuery } from '@tanstack/react-query';
import { useParams } from 'next/navigation';
import { EmployeeForm } from '@/components/domain/people/employee-form';
import { ErrorState, PageHeader, Skeleton } from '@/components/ui';
import { usersApi } from '@/lib/api/people';

export default function EditEmployeePage() {
  const { id } = useParams<{ id: string }>();
  const q = useQuery({ queryKey: ['users', id], queryFn: () => usersApi.get(id) });
  return (
    <>
      <PageHeader
        title={q.data ? `Edit ${q.data.name}` : 'Edit employee'}
        breadcrumbs={[{ label: 'Employees', href: '/employees' }, { label: q.data?.name ?? '…', href: `/employees/${id}` }, { label: 'Edit' }]}
      />
      {q.isError ? <ErrorState error={q.error} onRetry={() => void q.refetch()} /> : q.data ? <EmployeeForm existing={q.data} /> : <Skeleton className="h-96 max-w-3xl" />}
    </>
  );
}
