'use client';

import { useQuery } from '@tanstack/react-query';
import { EmptyState, ErrorState, PageHeader, Skeleton } from '@/components/ui';
import { licensesApi } from '@/lib/api/licenses';
import { useCan } from '@/lib/session';
import { LicenseForm } from './license-form';

/** SCR-34: `/licenses/new` and `/licenses/[id]/edit`. */
export function LicenseFormScreen({ mode, id }: { mode: 'create' | 'edit'; id?: string }) {
  const allowed = useCan('licenses.manage');
  const query = useQuery({ queryKey: ['licenses', 'detail', id], queryFn: () => licensesApi.get(id as string), enabled: mode === 'edit', refetchOnWindowFocus: false });
  if (!allowed) return <EmptyState title="No access" description="You do not have permission to add or edit licenses." />;
  return (
    <>
      <PageHeader
        title={mode === 'create' ? 'New license' : query.data ? `Edit ${query.data.name}` : 'Edit license'}
        breadcrumbs={[{ label: 'Licenses', href: '/licenses' }, ...(query.data ? [{ label: query.data.name, href: `/licenses/${query.data.id}` }] : []), { label: mode === 'create' ? 'New' : 'Edit' }]}
      />
      {mode === 'edit' && query.isPending ? (
        <Skeleton className="h-96 max-w-4xl" />
      ) : mode === 'edit' && query.isError ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : (
        <LicenseForm key={query.data?.version ?? 'new'} mode={mode} license={query.data} />
      )}
    </>
  );
}
