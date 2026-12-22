'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ArrowDownToLine, ArrowRightLeft, PackageMinus, Truck } from 'lucide-react';
import { Suspense } from 'react';
import { ClearFilters, DataTable, SearchFilter, type Column } from '@/components/data-table';
import { LinkButton, SelectFilter } from '@/components/domain/people/shared';
import { useStockLocations } from '@/components/workflow/shared';
import { Badge, PageHeader } from '@/components/ui';
import { listQuery } from '@/lib/api';
import { stockApi, type StockLevel } from '@/lib/api/stock';
import { useListParams } from '@/lib/hooks/use-url-state';
import { Can } from '@/lib/session';
import { StockNav } from './stock-nav';

function Screen() {
  const list = useListParams();
  const locations = useStockLocations();
  const query = useQuery({
    queryKey: ['stock', 'levels', list.params],
    queryFn: () => stockApi.levels(listQuery(list.params)),
    placeholderData: keepPreviousData,
  });
  const columns: Column<StockLevel>[] = [
    {
      key: 'item',
      header: 'Item',
      primary: true,
      cell: (r) => (
        <div className="min-w-0">
          <div className="truncate font-medium">{r.itemModel.name}</div>
          {r.itemModel.category && <div className="truncate text-xs text-fg-subtle">{r.itemModel.category}</div>}
        </div>
      ),
    },
    { key: 'location', header: 'Location', cell: (r) => r.stockLocation.name },
    {
      key: 'quantity',
      header: 'On hand',
      align: 'right',
      cell: (r) => (
        <span className="tnum">
          {r.quantity.toLocaleString('en-US')}
          {r.itemModel.unit ? ` ${r.itemModel.unit.toLowerCase()}` : ''}
        </span>
      ),
    },
    { key: 'reorder', header: 'Reorder at', align: 'right', cell: (r) => <span className="tnum">{r.reorderPoint === null ? '-' : r.reorderPoint.toLocaleString('en-US')}</span> },
    {
      key: 'flag',
      header: 'Status',
      cell: (r) =>
        r.below ? (
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="warning">Below reorder point</Badge>
            <Can perm="purchases.create">
              <LinkButton href={`/purchases/requests/new?sourceStockLevelId=${r.id}`}>Reorder</LinkButton>
            </Can>
          </div>
        ) : (
          <Badge tone="success">OK</Badge>
        ),
    },
  ];
  return (
    <>
      <PageHeader
        title="Stock"
        description="Consumables on hand by store and pantry."
        actions={
          <>
            <Can perm="purchases.receive">
              <LinkButton href="/stock/receive" leftIcon={<ArrowDownToLine className="size-3.5" aria-hidden />}>
                Receive
              </LinkButton>
            </Can>
            <Can perm="stock.issue">
              <LinkButton href="/stock/issue" leftIcon={<PackageMinus className="size-3.5" aria-hidden />}>
                Issue
              </LinkButton>
              <LinkButton href="/stock/bulk-issue" leftIcon={<Truck className="size-3.5" aria-hidden />}>
                Bulk issue
              </LinkButton>
              <LinkButton href="/stock/transfer" leftIcon={<ArrowRightLeft className="size-3.5" aria-hidden />}>
                Transfer
              </LinkButton>
            </Can>
          </>
        }
      />
      <StockNav />
      <DataTable
        caption="Stock levels"
        columns={columns}
        query={query}
        list={list}
        rowKey={(r) => r.id}
        empty={{ title: 'No stock recorded', description: 'Receive stock into a store to see it here.' }}
        toolbar={
          <>
            <SearchFilter list={list} placeholder="Search items" />
            <SelectFilter list={list} name="stockLocationId" label="Location" options={locations.options} />
            <SelectFilter list={list} name="belowReorder" label="Reorder" options={[{ value: 'true', label: 'Below reorder point' }]} />
            <ClearFilters list={list} />
          </>
        }
      />
    </>
  );
}

export function StockLevelsScreen() {
  return (
    <Suspense>
      <Screen />
    </Suspense>
  );
}
