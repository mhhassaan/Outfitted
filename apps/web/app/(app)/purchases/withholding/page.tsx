'use client';

import { useQuery } from '@tanstack/react-query';
import { Suspense } from 'react';
import { ClearFilters, DataTable, type Column } from '@/components/data-table';
import { VendorFilter } from '@/components/purchases/purchase-lists';
import { PurchaseNav } from '@/components/purchases/shared';
import { Input, Money, PageHeader } from '@/components/ui';
import { listOptions } from '@/lib/api';
import { useListParams } from '@/lib/hooks/use-url-state';

interface MonthlyTax {
  vendorId: string;
  vendorName: string;
  month: string;
  receiptCount: number;
  invoiceSubtotal: string;
  invoiceTaxAmount: string;
  withholdingTaxAmount: string;
  netPayable: string;
}

const columns: Column<MonthlyTax>[] = [
  { key: 'vendorName', header: 'Vendor', primary: true, cell: (r) => r.vendorName },
  { key: 'month', header: 'Month', cell: (r) => new Intl.DateTimeFormat('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(r.month + '-01')) },
  { key: 'receiptCount', header: 'Receipts', align: 'right', cell: (r) => r.receiptCount },
  { key: 'invoiceSubtotal', header: 'Net', align: 'right', cell: (r) => <Money value={r.invoiceSubtotal} /> },
  { key: 'invoiceTaxAmount', header: 'Sales tax', align: 'right', cell: (r) => <Money value={r.invoiceTaxAmount} /> },
  { key: 'withholdingTaxAmount', header: 'Withheld', align: 'right', cell: (r) => <Money value={r.withholdingTaxAmount} /> },
  { key: 'netPayable', header: 'Payable', align: 'right', cell: (r) => <Money value={r.netPayable} /> },
];

function Report() {
  const list = useListParams();
  const query = useQuery(listOptions<MonthlyTax>(['receipt-withholding'], '/reports/receipt-withholding', list.params));
  return (
    <>
      <PageHeader title="Withholding tax" description="Posted receipts by vendor and month, excluding reversals. Dates follow Karachi time." />
      <PurchaseNav />
      <DataTable
        caption="Monthly withholding tax by vendor"
        list={list}
        query={query}
        columns={columns}
        rowKey={(r) => r.month + r.vendorId}
        empty={{ title: 'No posted receipts', description: 'Try another vendor or date range.' }}
        toolbar={
          <>
            <VendorFilter list={list} />
            {(['from', 'to'] as const).map((key) => (
              <label key={key} className="flex items-center gap-2 text-sm">
                {key === 'from' ? 'From' : 'To'}
                <Input type="date" value={list.params.filters[key]?.[0] ?? ''} onChange={(e) => list.setFilter(key, e.target.value || null)} />
              </label>
            ))}
            <ClearFilters list={list} />
          </>
        }
      />
    </>
  );
}
export default function WithholdingPage() {
  return (
    <Suspense>
      <Report />
    </Suspense>
  );
}
