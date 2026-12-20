'use client';

import { useMutation, useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { LinkButton, Pair } from '@/components/domain/people/shared';
import { Button, DateText, ErrorState, Money, PageHeader, ReasonDialog, StatusBadge } from '@/components/ui';
import { notify } from '@/components/ui/toaster';
import { ScreenSkeleton } from '@/components/workflow/shared';
import { ApiError } from '@/lib/api/errors';
import { goodsReceiptsApi, PURCHASE_PATHS } from '@/lib/api/purchases';
import { useCan } from '@/lib/session';
import { sentenceCase } from '@/lib/utils';
import { LineTable, PurchaseCard, purchaseLink, PurchaseNav, purchaseRef, PurchaseWarning, PurchasingDocuments, usePurchaseRefresh } from './shared';

interface Blocker {
  id: string;
  kind: string;
  assetId?: string;
}

function reversalBlockers(error: unknown): Blocker[] {
  if (!(error instanceof ApiError) || error.code !== 'RECEIPT_IN_USE' || !Array.isArray(error.details.blockers)) return [];
  return error.details.blockers.filter((value): value is Blocker => value && typeof value.id === 'string' && typeof value.kind === 'string');
}

function blockerHref(blocker: Blocker) {
  if (blocker.kind === 'VENDOR_RETURN') return `/purchases/vendor-returns/${blocker.id}`;
  if (blocker.kind === 'LICENSE') return `/licenses/${blocker.id}`;
  if (blocker.kind === 'TICKET') return `/maintenance/tickets/${blocker.id}`;
  if (blocker.assetId) return `/assets/${blocker.assetId}`;
}

export function ReceiptDetail({ id }: { id: string }) {
  const [reverseOpen, setReverseOpen] = useState(false);
  const allowed = useCan('purchases.receive');
  const refresh = usePurchaseRefresh();
  const receipt = useQuery({ queryKey: [PURCHASE_PATHS.receipts, id], queryFn: () => goodsReceiptsApi.get(id) });
  const reverse = useMutation({
    mutationFn: (reason: string) => goodsReceiptsApi.reverse(id, reason),
    onSuccess: async () => {
      setReverseOpen(false);
      notify.success('Goods receipt reversed');
      await refresh();
    },
    onError: (error) => {
      if (reversalBlockers(error).length) setReverseOpen(false);
      notify.error(error);
    },
  });
  if (receipt.isLoading) return <ScreenSkeleton />;
  if (!receipt.data) return <ErrorState error={receipt.error} onRetry={() => void receipt.refetch()} />;
  const row = receipt.data;
  const ref = purchaseRef('GR', row.number);
  const orderNumber = row.purchaseOrder?.number ?? row.orderNumber;
  const posted = row.status === 'POSTED';
  const blockers = reversalBlockers(reverse.error);
  return (
    <>
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-mono">{ref}</span>
            <StatusBadge value={row.status} />
          </span>
        }
        breadcrumbs={[{ label: 'Goods receipts', href: '/purchases/receipts' }, { label: ref }]}
        actions={
          allowed && posted ? (
            <>
              <LinkButton href={`/purchases/vendor-returns/new?goodsReceiptId=${id}`}>Return received goods</LinkButton>
              <Button variant="danger-ghost" onClick={() => setReverseOpen(true)}>
                Reverse receipt
              </Button>
            </>
          ) : undefined
        }
      />
      <PurchaseNav />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-4">
          {row.vendorMissingNtn && <PurchaseWarning>The vendor has no national tax number (NTN) on record.</PurchaseWarning>}
          {row.flaggedForReview && <PurchaseWarning>This receipt is flagged for review.</PurchaseWarning>}
          <PurchaseCard title="Receipt details">
            <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <Pair label="Purchase order">
                <Link className={purchaseLink} href={`/purchases/orders/${row.purchaseOrderId}`}>
                  {orderNumber ? purchaseRef('PO', orderNumber) : 'Open order'}
                </Link>
              </Pair>
              <Pair label="Vendor">{row.vendor?.name ?? row.purchaseOrder?.vendor?.name}</Pair>
              <Pair label="Stock location">{row.stockLocation?.name}</Pair>
              <Pair label="Invoice reference">{row.invoiceRef}</Pair>
              <Pair label="Invoice date">
                <DateText value={row.invoiceDate} />
              </Pair>
              <Pair label="Received">
                <DateText value={row.receivedAt} withTime />
              </Pair>
              {row.receivedBy && <Pair label="Received by">{row.receivedBy.name ?? row.receivedBy.displayName}</Pair>}
            </dl>
          </PurchaseCard>
          <PurchaseCard title="Received lines">
            <LineTable label="Received lines" headers={['Description', 'Delivered', 'Rejected', 'Accepted', 'Unit cost', 'Sales tax', 'Assets or returns']}>
              {row.lines.map((line) => (
                <tr key={line.id}>
                  <td className="min-w-36 whitespace-normal break-words">
                    <span className="font-medium">{line.description ?? 'Order line'}</span>
                    {line.serials.length > 0 && <div className="mt-1 max-w-48 break-words text-xs text-fg-muted">{line.serials.join(', ')}</div>}
                    {line.warrantyEnd && (
                      <div className="mt-1 text-xs text-fg-muted">
                        Warranty ends <DateText value={line.warrantyEnd} />
                      </div>
                    )}
                  </td>
                  <td>{line.quantityReceived}</td>
                  <td>
                    {line.quantityRejected}
                    {line.rejectionReason && <p className="mt-1 max-w-44 break-words text-xs text-fg-muted">{line.rejectionReason}</p>}
                  </td>
                  <td>{line.quantityAccepted ?? Math.round((Number(line.quantityReceived) - Number(line.quantityRejected)) * 1000) / 1000}</td>
                  <td>
                    <Money value={line.unitCost} currency={row.currency} />
                  </td>
                  <td>
                    <Money value={line.taxAmount} currency={row.currency} />
                    {line.taxRate != null && <div className="text-xs text-fg-muted">{line.taxRate}%</div>}
                  </td>
                  <td className="min-w-24">
                    {line.assets?.map((asset) => (
                      <Link key={asset.id} className={`block ${purchaseLink}`} href={`/assets/${asset.id}`}>
                        {asset.assetTag ?? asset.tag ?? 'Open asset'}
                      </Link>
                    ))}
                    {line.vendorReturns?.map((item) => (
                      <Link key={item.id} className={`block ${purchaseLink}`} href={`/purchases/vendor-returns/${item.id}`}>
                        {purchaseRef('VR', item.number)}
                      </Link>
                    ))}
                  </td>
                </tr>
              ))}
            </LineTable>
          </PurchaseCard>
          <PurchasingDocuments ownerType="GOODS_RECEIPT" ownerId={id} files={row.attachments} onChange={() => void receipt.refetch()} />
        </div>
        <div className="min-w-0 space-y-4">
          <PurchaseCard title="Invoice totals">
            <dl className="grid grid-cols-2 gap-3">
              <Pair label="Invoice net">
                <Money value={row.invoiceSubtotal} currency={row.currency} />
              </Pair>
              <Pair label="Sales tax">
                <Money value={row.invoiceTaxAmount} currency={row.currency} />
              </Pair>
              {row.withholdingTaxRate != null && (
                <Pair label="Withholding rate">
                  <span className="tnum">{row.withholdingTaxRate}%</span>
                </Pair>
              )}
              <Pair label="Withholding amount">
                <Money value={row.withholdingTaxAmount} currency={row.currency} />
              </Pair>
              <Pair label="Payable">
                <Money value={row.netPayable} currency={row.currency} className="font-semibold" />
              </Pair>
            </dl>
          </PurchaseCard>
          {row.reversedAt && (
            <PurchaseCard title="Receipt reversal">
              <dl className="space-y-3">
                <Pair label="Reversed">
                  <DateText value={row.reversedAt} withTime />
                </Pair>
                <Pair label="Reason">{row.reversalReason}</Pair>
              </dl>
            </PurchaseCard>
          )}
          {!!blockers.length && (
            <PurchaseCard title="Records blocking reversal">
              <ul className="divide-y divide-border" role="alert">
                {blockers.map((blocker) => {
                  const href = blockerHref(blocker);
                  return (
                    <li className="break-all py-2 text-[13px]" key={`${blocker.kind}-${blocker.id}`}>
                      <span>{sentenceCase(blocker.kind)} </span>
                      {href ? (
                        <Link className="font-mono text-xs text-accent hover:underline" href={href}>
                          {blocker.id}
                        </Link>
                      ) : (
                        <code className="text-xs">{blocker.id}</code>
                      )}
                    </li>
                  );
                })}
              </ul>
            </PurchaseCard>
          )}
        </div>
      </div>
      <ReasonDialog
        open={reverseOpen}
        onOpenChange={(open) => !open && !reverse.isPending && setReverseOpen(false)}
        title={`Reverse ${ref}?`}
        description="This reverses the inventory changes and restores quantities that can be received again. Any goods or seats already in use will block the reversal."
        confirmLabel="Reverse receipt"
        loading={reverse.isPending}
        onConfirm={(reason) => reverse.mutate(reason)}
      />
    </>
  );
}
