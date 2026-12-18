'use client';

import { useQuery } from '@tanstack/react-query';
import { Archive, RotateCcw } from 'lucide-react';
import { useParams, useRouter } from 'next/navigation';
import { AttachmentsPanel } from '@/components/domain';
import { Badge, Button, ErrorState, PageHeader, Skeleton } from '@/components/ui';
import { vendorsApi } from '@/lib/api/master';
import { useCan } from '@/lib/session';
import { ViewOnlyBanner, useArchiveFlow } from '../../_components/kit';
import { VendorForm } from '../vendor-form';

export default function VendorPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const manage = useCan('vendors.manage');
  const q = useQuery({ queryKey: ['vendors', 'one', id], queryFn: () => vendorsApi.get(id) });
  const flow = useArchiveFlow<{ id: string; name: string }>({
    noun: 'vendor',
    nameOf: (v) => v.name,
    archive: async (vid, reason) => {
      await vendorsApi.archive(vid, reason);
      await q.refetch();
    },
    restore: async (vid) => {
      await vendorsApi.restore(vid);
      await q.refetch();
    },
    invalidate: ['vendors'],
    description: () => 'Purchase orders and repairs that refer to this vendor keep the reference.',
  });
  const v = q.data;
  return (
    <>
      <PageHeader
        title={
          v ? (
            <span className="flex flex-wrap items-center gap-2 break-words">
              {v.name}
              {v.archivedAt && <Badge>Archived</Badge>}
              {v.isRepairShop && <Badge tone="info">Repair shop</Badge>}
            </span>
          ) : (
            'Vendor'
          )
        }
        breadcrumbs={[{ label: 'Settings', href: '/settings' }, { label: 'Vendors', href: '/settings/vendors' }, { label: v?.name ?? '…' }]}
      />
      <ViewOnlyBanner manage="vendors.manage" />
      {q.isLoading ? (
        <Skeleton className="h-96 w-full max-w-2xl" />
      ) : q.error || !v ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} title="Could not load this vendor" />
      ) : (
        <div className="flex flex-col gap-4 lg:grid lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
          <VendorForm
            key={v.id + String(v.archivedAt)}
            vendor={v}
            onSaved={() => void q.refetch()}
            onCancel={() => router.push('/settings/vendors')}
            extraActions={
              manage &&
              (v.archivedAt ? (
                <Button onClick={() => flow.restore(v)} leftIcon={<RotateCcw className="size-3.5" aria-hidden />}>
                  Restore
                </Button>
              ) : (
                <Button variant="danger-ghost" onClick={() => flow.ask(v)} leftIcon={<Archive className="size-3.5" aria-hidden />}>
                  Archive
                </Button>
              ))
            }
          />
          <AttachmentsPanel ownerType="VENDOR" ownerId={v.id} kinds={['CERTIFICATE', 'CONTRACT', 'PROOF', 'OTHER']} defaultKind="CERTIFICATE" canUpload={manage && !v.archivedAt} title="Documents" />
        </div>
      )}
      {flow.dialog}
    </>
  );
}
