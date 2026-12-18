'use client';

import { useQuery } from '@tanstack/react-query';
import { ShieldCheck, Wrench } from 'lucide-react';
import Link from 'next/link';
import { Badge, Card, CardBody, CardHeader, CardTitle, DateText, EmptyState, ErrorState, Money, Skeleton, StatusBadge } from '@/components/ui';
import { ticketsApi } from '@/lib/api/tickets';
import { Can } from '@/lib/session';
import { plural } from '@/lib/utils';

/** SCR-16e: maintenance tickets of one asset, with the warranty claim flag, the cost total and the count of faults (FR-MNT-014). */
export function AssetTicketsTab({ assetId }: { assetId: string }) {
  const list = useQuery({ queryKey: ['tickets', 'asset', assetId], queryFn: () => ticketsApi.list({ 'filter[assetId]': assetId, pageSize: 50, sort: 'openedAt:desc' }) });
  const summary = useQuery({ queryKey: ['tickets', 'asset-summary', assetId], queryFn: () => ticketsApi.assetSummary(assetId) });
  if (list.isPending) return <Skeleton className="h-40 w-full" />;
  if (list.isError) return <ErrorState error={list.error} onRetry={() => void list.refetch()} />;
  const rows = list.data.items;
  const s = summary.data;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Tickets</CardTitle>
        <Can perm="tickets.create">
          <Link href={`/tickets/new?assetId=${assetId}`} className="inline-flex items-center gap-1.5 text-[13px] text-accent hover:underline">
            <Wrench className="size-3.5" aria-hidden /> Report fault
          </Link>
        </Can>
      </CardHeader>
      <CardBody className="flex flex-col gap-3">
        {s && (
          <p className="text-[13px] text-fg-muted" aria-live="polite">
            {plural(s.faultCount, 'fault')}
            {s.totalCost !== null && (
              <>
                , <Money value={s.totalCost} currency={rows[0]?.currency ?? 'PKR'} /> spent on repairs
              </>
            )}
            {Number(s.downtimeHours) > 0 && `, ${s.downtimeHours} hours of downtime`}.
          </p>
        )}
        {rows.length === 0 ? (
          <EmptyState title="No tickets" description="No fault or repair tickets were opened for this asset." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[40rem] text-[13px]">
              <caption className="sr-only">Maintenance tickets of this asset</caption>
              <thead>
                <tr className="border-b border-border text-left text-xs text-fg-muted">
                  <th scope="col" className="py-1.5 pr-3 font-medium">
                    Ticket
                  </th>
                  <th scope="col" className="py-1.5 pr-3 font-medium">
                    Issue
                  </th>
                  <th scope="col" className="py-1.5 pr-3 font-medium">
                    Status
                  </th>
                  <th scope="col" className="py-1.5 pr-3 font-medium">
                    Warranty
                  </th>
                  <th scope="col" className="py-1.5 pr-3 text-right font-medium">
                    Cost
                  </th>
                  <th scope="col" className="py-1.5 font-medium">
                    Opened
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((t) => (
                  <tr key={t.id} className="border-b border-border last:border-0">
                    <td className="py-2 pr-3">
                      <Link href={`/tickets/${t.id}`} className="font-mono text-[12.5px] text-accent hover:underline">
                        {t.displayNumber}
                      </Link>
                    </td>
                    <td className="max-w-[30ch] py-2 pr-3">
                      <span className="line-clamp-2 break-words">{t.title}</span>
                    </td>
                    <td className="py-2 pr-3">
                      <StatusBadge value={t.status} />
                    </td>
                    <td className="py-2 pr-3">
                      {t.warrantyClaim ? (
                        <Badge tone="info" icon={<ShieldCheck className="size-3" aria-hidden />}>
                          Claim {t.warrantyClaimRef ?? ''}
                        </Badge>
                      ) : (
                        <span className="text-fg-subtle">-</span>
                      )}
                    </td>
                    <td className="py-2 pr-3 text-right">{t.costMasked ? <Money restricted /> : <Money value={t.totalCost} currency={t.currency} />}</td>
                    <td className="py-2">
                      <DateText value={t.openedAt} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardBody>
    </Card>
  );
}
