'use client';

import { useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { useLookup, vendorOption } from '@/components/assets/pickers';
import { ClearFilters, DataTable, MultiFilter, SearchFilter, type Column } from '@/components/data-table';
import { LinkButton, SelectFilter } from '@/components/domain/people/shared';
import { Combobox, DateText, Money, PageHeader, StatusBadge } from '@/components/ui';
import { listOptions } from '@/lib/api';
import { lookupsApi } from '@/lib/api/assets';
import {
  ORDER_STATUSES,
  PURCHASE_PATHS,
  RECEIPT_STATUSES,
  REQUEST_STATUSES,
  RETURN_STATUSES,
  type GoodsReceipt,
  type PurchaseOrder,
  type PurchaseRequest,
  type VendorReturn,
} from '@/lib/api/purchases';
import { useListParams } from '@/lib/hooks/use-url-state';
import { Can } from '@/lib/session';
import { sentenceCase } from '@/lib/utils';
import { PurchaseNav, purchaseLink, purchaseRef } from './shared';

interface ListConfig<T> {
  title: string;
  path: string;
  href: string;
  prefix: string;
  statuses: readonly string[];
  columns: Column<T>[];
  sort?: string;
  vendor?: boolean;
  multiStatus?: boolean;
  search: string;
  emptyDescription: string;
}

export function VendorFilter({ list }: { list: ReturnType<typeof useListParams> }) {
  const lookup = useLookup('vendors', lookupsApi.vendors, vendorOption);
  const selection = list.params.filters.vendorId?.[0];
  const chosen = useQuery({ queryKey: ['vendor-filter', selection], queryFn: async () => (await lookupsApi.vendors('')).items.find((vendor) => vendor.id === selection), enabled: !!selection });
  const selected = lookup.options.find((option) => option.value === selection) ?? (chosen.data ? vendorOption(chosen.data) : null);
  return <Combobox aria-label="Vendor" className="w-44" placeholder="Any vendor" value={selected} onValueChange={(value) => list.setFilter('vendorId', value?.value ?? null)} {...lookup} />;
}

function PurchaseList<T extends { id: string; number: number; status: string }>({ config, actions }: { config: ListConfig<T>; actions?: ReactNode }) {
  const list = useListParams(config.sort ? { sort: { field: config.sort, direction: 'desc' } } : {});
  const query = useQuery(listOptions<T>([config.path], config.path, list.params));
  const choices = config.statuses.map((value) => ({ value, label: sentenceCase(value) }));
  const columns: Column<T>[] = [
    {
      key: 'number',
      header: 'Number',
      primary: true,
      sortable: Boolean(config.sort),
      cell: (r) => (
        <Link className={purchaseLink} href={`${config.href}/${r.id}`}>
          {purchaseRef(config.prefix, r.number)}
        </Link>
      ),
    },
    ...config.columns,
    { key: 'status', header: 'Status', sortable: Boolean(config.sort), cell: (r) => <StatusBadge value={r.status} /> },
  ];
  return (
    <>
      <PageHeader title={config.title} actions={actions} />
      <PurchaseNav />
      <DataTable
        caption={config.title}
        columns={columns}
        query={query}
        list={list}
        rowKey={(r) => r.id}
        rowActions={(r) => [{ key: 'open', label: 'Open', href: `${config.href}/${r.id}` }]}
        empty={{ title: `No ${config.title.toLowerCase()} found`, description: config.emptyDescription }}
        toolbar={
          <>
            <SearchFilter list={list} placeholder={config.search} />
            {config.multiStatus ? <MultiFilter list={list} name="status" label="Status" options={choices} /> : <SelectFilter list={list} name="status" label="Status" options={choices} />}
            {config.vendor && <VendorFilter list={list} />}
            <ClearFilters list={list} />
          </>
        }
      />
    </>
  );
}

const requestList: ListConfig<PurchaseRequest> = {
  title: 'Purchase requests',
  path: PURCHASE_PATHS.requests,
  href: '/purchases/requests',
  prefix: 'PR',
  statuses: REQUEST_STATUSES,
  sort: 'createdAt',
  vendor: true,
  multiStatus: true,
  search: 'Search purchase requests',
  emptyDescription: 'Purchase requests appear here when they are raised.',
  columns: [
    {
      key: 'justification',
      header: 'Justification',
      cell: (r) => (
        <span className="block max-w-68 truncate" title={r.justification}>
          {r.justification}
        </span>
      ),
    },
    { key: 'department', header: 'Department', cell: (r) => r.department?.name ?? '—' },
    { key: 'vendor', header: 'Vendor', cell: (r) => r.vendor?.name ?? '—' },
    { key: 'totalEstimate', header: 'Gross estimate', align: 'right', sortable: true, cell: (r) => <Money value={r.totals?.gross} currency={r.currency} /> },
    { key: 'createdAt', header: 'Raised', sortable: true, cell: (r) => <DateText value={r.createdAt} /> },
  ],
};

const orderList: ListConfig<PurchaseOrder> = {
  title: 'Purchase orders',
  path: PURCHASE_PATHS.orders,
  href: '/purchases/orders',
  prefix: 'PO',
  statuses: ORDER_STATUSES,
  sort: 'createdAt',
  vendor: true,
  multiStatus: true,
  search: 'Search purchase orders',
  emptyDescription: 'Create a purchase order from an approved purchase request.',
  columns: [
    { key: 'vendor', header: 'Vendor', cell: (r) => r.vendor?.name ?? '—' },
    { key: 'expectedDelivery', header: 'Expected delivery', cell: (r) => <DateText value={r.expectedDelivery} /> },
    { key: 'total', header: 'Gross total', align: 'right', sortable: true, cell: (r) => <Money value={r.totals?.gross} currency={r.currency} /> },
    { key: 'createdAt', header: 'Created', sortable: true, cell: (r) => <DateText value={r.createdAt} /> },
  ],
};

const receiptList: ListConfig<GoodsReceipt> = {
  title: 'Goods receipts',
  path: PURCHASE_PATHS.receipts,
  href: '/purchases/receipts',
  prefix: 'GR',
  statuses: RECEIPT_STATUSES,
  sort: 'receivedAt',
  search: 'Search invoices or vendors',
  emptyDescription: 'Record deliveries from an issued purchase order.',
  columns: [
    {
      key: 'order',
      header: 'Order',
      cell: (r) =>
        (r.purchaseOrder?.number ?? r.orderNumber) ? (
          <Link className={purchaseLink} href={`/purchases/orders/${r.purchaseOrderId}`}>
            {purchaseRef('PO', (r.purchaseOrder?.number ?? r.orderNumber)!)}
          </Link>
        ) : (
          '—'
        ),
    },
    { key: 'invoiceRef', header: 'Invoice', cell: (r) => r.invoiceRef ?? '—' },
    { key: 'vendor', header: 'Vendor', cell: (r) => r.vendor?.name ?? r.purchaseOrder?.vendor?.name ?? '—' },
    { key: 'receivedAt', header: 'Received', cell: (r) => <DateText value={r.receivedAt} /> },
  ],
};

const returnList: ListConfig<VendorReturn> = {
  title: 'Vendor returns',
  path: PURCHASE_PATHS.returns,
  href: '/purchases/vendor-returns',
  prefix: 'VR',
  sort: 'createdAt',
  statuses: RETURN_STATUSES,
  vendor: true,
  search: 'Search vendors or debit notes',
  emptyDescription: 'Rejected goods and manual returns appear here.',
  columns: [
    { key: 'vendor', header: 'Vendor', cell: (r) => r.vendor?.name ?? '—' },
    { key: 'quantity', header: 'Quantity', align: 'right', cell: (r) => r.quantity },
    { key: 'debitNoteRef', header: 'Debit note', cell: (r) => r.debitNoteRef ?? '—' },
    { key: 'creditAmount', header: 'Credit', align: 'right', cell: (r) => <Money value={r.creditAmount} currency={r.currency} /> },
    { key: 'createdAt', header: 'Opened', cell: (r) => <DateText value={r.createdAt} /> },
  ],
};

export function PurchaseRequestsScreen() {
  return (
    <PurchaseList
      config={requestList}
      actions={
        <Can perm="purchases.create">
          <LinkButton href="/purchases/requests/new" variant="primary" leftIcon={<Plus className="size-4" aria-hidden />}>
            New purchase request
          </LinkButton>
        </Can>
      }
    />
  );
}

export function PurchaseOrdersScreen() {
  return <PurchaseList config={orderList} />;
}
export function ReceiptsScreen() {
  return <PurchaseList config={receiptList} />;
}
export function VendorReturnsScreen() {
  return (
    <PurchaseList
      config={returnList}
      actions={
        <Can perm="purchases.receive">
          <LinkButton href="/purchases/vendor-returns/new" variant="primary" leftIcon={<Plus className="size-4" aria-hidden />}>
            Return stock
          </LinkButton>
        </Can>
      }
    />
  );
}
