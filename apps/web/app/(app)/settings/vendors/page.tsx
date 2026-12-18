'use client';

import { useQuery } from '@tanstack/react-query';
import { Archive, ExternalLink, Plus, RotateCcw } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { ClearFilters, DataTable, SearchFilter, type Column } from '@/components/data-table';
import { Badge, Button, PageHeader, Select } from '@/components/ui';
import { listOptions } from '@/lib/api';
import { vendorsApi, type Vendor } from '@/lib/api/master';
import { useListParams } from '@/lib/hooks/use-url-state';
import { useCan } from '@/lib/session';
import { ArchivedFilter, ViewOnlyBanner, useArchiveFlow } from '../_components/kit';

export default function VendorsPage() {
  const router = useRouter();
  const manage = useCan('vendors.manage');
  const list = useListParams({ sort: { field: 'name', direction: 'asc' } });
  const query = useQuery(listOptions<Vendor>(['vendors'], '/vendors', list.params));
  const flow = useArchiveFlow<Vendor>({
    noun: 'vendor',
    nameOf: (v) => v.name,
    archive: vendorsApi.archive,
    restore: vendorsApi.restore,
    invalidate: ['vendors'],
    description: () => 'Purchase orders and repairs that refer to this vendor keep the reference.',
  });
  const columns: Column<Vendor>[] = [
    {
      key: 'name',
      header: 'Name',
      sortable: true,
      primary: true,
      cell: (r) => (
        <span className="flex min-w-0 max-w-80 items-center gap-2">
          <span className="truncate font-medium" title={r.name}>
            {r.name}
          </span>
          {r.isRepairShop && <Badge tone="info">Repair shop</Badge>}
        </span>
      ),
    },
    { key: 'contact', header: 'Contact', cell: (r) => (r.contactMasked ? <span className="text-fg-subtle">Restricted</span> : (r.contactName ?? <span className="text-fg-subtle">—</span>)) },
    { key: 'phone', header: 'Phone', cell: (r) => (r.phone ? <span className="tnum">{r.phone}</span> : <span className="text-fg-subtle">—</span>) },
    { key: 'email', header: 'Email', cell: (r) => <span className="block max-w-56 truncate">{r.email ?? <span className="text-fg-subtle">—</span>}</span> },
    { key: 'terms', header: 'Payment terms', cell: (r) => r.paymentTerms ?? <span className="text-fg-subtle">—</span> },
    { key: 'status', header: 'Status', hideOnCard: !0, cell: (r) => (r.archivedAt ? <Badge>Archived</Badge> : <Badge tone="success">Active</Badge>) },
  ];
  return (
    <>
      <PageHeader
        title="Vendors"
        description="Suppliers and repair shops. Certificates, contracts and proofs are kept on each vendor."
        actions={
          manage && (
            <Button variant="primary" leftIcon={<Plus className="size-3.5" aria-hidden />} onClick={() => router.push('/settings/vendors/new')}>
              Add vendor
            </Button>
          )
        }
      />
      <ViewOnlyBanner manage="vendors.manage" />
      <DataTable
        caption="Vendors"
        columns={columns}
        query={query}
        list={list}
        rowKey={(r) => r.id}
        rowActions={(r) => [
          { key: 'open', label: manage ? 'Open and edit' : 'Open', icon: <ExternalLink className="size-3.5" aria-hidden />, href: `/settings/vendors/${r.id}` },
          ...(manage
            ? r.archivedAt
              ? [{ key: 'restore', label: 'Restore', icon: <RotateCcw className="size-3.5" aria-hidden />, onSelect: () => flow.restore(r) }]
              : [{ key: 'archive', label: 'Archive', danger: true, icon: <Archive className="size-3.5" aria-hidden />, onSelect: () => flow.ask(r) }]
            : []),
        ]}
        onRowClick={(r) => router.push(`/settings/vendors/${r.id}`)}
        empty={{
          title: 'No vendors yet',
          description: 'Add suppliers and repair shops.',
          action: manage ? (
            <Button variant="primary" onClick={() => router.push('/settings/vendors/new')}>
              Add vendor
            </Button>
          ) : undefined,
        }}
        toolbar={
          <>
            <SearchFilter list={list} placeholder="Search vendors" />
            <Select
              aria-label="Type"
              className="w-36"
              value={list.params.filters.isRepairShop?.[0] ?? null}
              placeholder="Type: any"
              onValueChange={(v) => list.setFilter('isRepairShop', v)}
              options={[
                { value: 'true', label: 'Repair shops' },
                { value: 'false', label: 'Suppliers' },
              ]}
            />
            <ArchivedFilter list={list} />
            <ClearFilters list={list} />
          </>
        }
      />
      {flow.dialog}
    </>
  );
}
