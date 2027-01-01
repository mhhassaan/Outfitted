'use client';
import { useQuery } from '@tanstack/react-query';
import { Suspense } from 'react';
import { ClearFilters, DataTable, type Column } from '@/components/data-table';
import { VendorFilter } from '@/components/purchases/purchase-lists';
import { PurchaseNav } from '@/components/purchases/shared';
import { Money, PageHeader } from '@/components/ui';
import { listOptions } from '@/lib/api';
import { useListParams } from '@/lib/hooks/use-url-state';
import { SelectFilter } from '@/components/domain/people/shared';

interface Spend {
  vendorId: string;
  vendorName: string;
  categoryId: string;
  categoryName: string;
  currency: string;
  financialYear: string;
  net: string;
  tax: string;
  gross: string;
}
const yearLabel = (start: number) => `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
const columns: Column<Spend>[] = [
  { key: 'vendorName', header: 'Vendor', primary: true, cell: (r) => r.vendorName },
  { key: 'year', header: 'Financial year', cell: (r) => r.financialYear },
  { key: 'category', header: 'Category', cell: (r) => r.categoryName },
  { key: 'net', header: 'Net', align: 'right', cell: (r) => <Money value={r.net} currency={r.currency} /> },
  { key: 'tax', header: 'Sales tax', align: 'right', cell: (r) => <Money value={r.tax} currency={r.currency} /> },
  { key: 'gross', header: 'Gross', align: 'right', cell: (r) => <Money value={r.gross} currency={r.currency} /> },
];
function Report() {
  const list = useListParams();
  const query = useQuery(listOptions<Spend>(['purchase-spend'], '/reports/purchase-spend', list.params));
  const now = new Date();
  const current = now.getFullYear() - (now.getMonth() < 6 ? 1 : 0);
  const years = Array.from({ length: 15 }, (_, i) => current - i);
  return (
    <>
      <PageHeader title="Purchase spend" />
      <PurchaseNav />
      <DataTable
        caption="Purchase spend"
        columns={columns}
        query={query}
        list={list}
        rowKey={(r) => [r.financialYear, r.vendorId, r.categoryId, r.currency].join('-')}
        empty={{ title: 'No purchases found', description: 'Try another vendor or financial year.' }}
        toolbar={
          <>
            <VendorFilter list={list} />
            <SelectFilter list={list} name="financialYear" label="Financial year" options={years.map((y) => ({ value: yearLabel(y), label: yearLabel(y) }))} />
            <ClearFilters list={list} />
          </>
        }
      />
    </>
  );
}
export default function SpendPage() {
  return (
    <Suspense>
      <Report />
    </Suspense>
  );
}
