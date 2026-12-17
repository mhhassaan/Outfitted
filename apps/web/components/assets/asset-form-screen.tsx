'use client';

import { useQuery } from '@tanstack/react-query';
import { EmptyState, ErrorState, PageHeader, Skeleton } from '@/components/ui';
import { assetsApi } from '@/lib/api/assets';
import { useCan } from '@/lib/session';
import { AssetForm } from './asset-form';

/** SCR-17: `/assets/new` and `/assets/[id]/edit`. */
export function AssetFormScreen({ mode, id }: { mode: 'create' | 'edit'; id?: string }) {
  const allowed = useCan(mode === 'create' ? 'assets.create' : 'assets.update');
  const query = useQuery({ queryKey: ['assets', 'detail', id], queryFn: () => assetsApi.get(id as string), enabled: mode === 'edit', refetchOnWindowFocus: false });
  if (!allowed) return <EmptyState title="No access" description="You do not have permission to register or edit assets." />;
  return (
    <>
      <PageHeader
        title={mode === 'create' ? 'New asset' : query.data ? `Edit ${query.data.tag}` : 'Edit asset'}
        breadcrumbs={[{ label: 'Assets', href: '/assets' }, ...(query.data ? [{ label: query.data.tag, href: `/assets/${query.data.id}` }] : []), { label: mode === 'create' ? 'New' : 'Edit' }]}
        description={mode === 'create' ? 'Register an asset. The tag is issued from the category when you save.' : undefined}
      />
      {mode === 'edit' && query.isPending ? (
        <Skeleton className="h-96 max-w-4xl" />
      ) : mode === 'edit' && query.isError ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : (
        <AssetForm key={query.data?.version ?? 'new'} mode={mode} asset={query.data} />
      )}
    </>
  );
}
