'use client';

import { useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import Link from 'next/link';
import { Suspense } from 'react';
import { DataTable, type Column } from '@/components/data-table';
import { IMPORT_ENTITY_INFO } from '@/components/domain';
import { Badge, Button, DateText, PageHeader, Skeleton, StatusBadge } from '@/components/ui';
import { listOptions } from '@/lib/api';
import type { ImportBatch, ImportEntity } from '@/lib/api/master';
import { useListParams } from '@/lib/hooks/use-url-state';

const columns: Column<ImportBatch>[] = [
  {
    key: 'fileName',
    header: 'File',
    primary: true,
    cell: (r) => (
      <span className="block max-w-64 truncate font-medium" title={r.fileName}>
        {r.fileName}
      </span>
    ),
  },
  { key: 'entity', header: 'Records', cell: (r) => IMPORT_ENTITY_INFO[r.entity.toLowerCase().replace('_', '-') as ImportEntity]?.label ?? r.entity },
  { key: 'mode', header: 'Run', cell: (r) => (r.dryRun ? <Badge>Dry run</Badge> : <Badge tone="info">Real run</Badge>) },
  { key: 'status', header: 'Status', cell: (r) => <StatusBadge value={r.status} /> },
  { key: 'rows', header: 'Rows', align: 'right', cell: (r) => <span className="tnum">{r.totalRows.toLocaleString('en-US')}</span> },
  {
    key: 'result',
    header: 'Create / update / reject',
    align: 'right',
    cell: (r) => <span className="tnum">{r.dryRun ? `${r.toCreate} / ${r.toUpdate} / ${r.rejected}` : `${r.created ?? 0} / ${r.updated ?? 0} / ${r.rejected}`}</span>,
  },
  { key: 'createdAt', header: 'When', cell: (r) => <DateText value={r.createdAt} withTime /> },
];

function Inner() {
  const list = useListParams({ sort: null });
  const query = useQuery(listOptions<ImportBatch>(['imports'], '/imports', list.params));
  return (
    <>
      <PageHeader
        title="Imports"
        description="Recent CSV imports, dry runs included."
        actions={
          <Link href="/imports/new">
            <Button variant="primary" leftIcon={<Plus className="size-3.5" aria-hidden />}>
              New import
            </Button>
          </Link>
        }
      />
      <DataTable
        caption="Import batches"
        columns={columns}
        query={query}
        list={list}
        rowKey={(r) => r.id}
        empty={{
          title: 'No imports yet',
          description: 'Load users, vendors, locations and more from a CSV file.',
          action: (
            <Link href="/imports/new">
              <Button variant="primary">New import</Button>
            </Link>
          ),
        }}
      />
    </>
  );
}

export default function ImportsPage() {
  return (
    <Suspense fallback={<Skeleton className="h-64 w-full" />}>
      <Inner />
    </Suspense>
  );
}
