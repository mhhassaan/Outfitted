'use client';

import { useMutation, useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { z } from 'zod';
import { SubjectApproval } from '@/components/approvals/subject-approval';
import { VendorField } from '@/components/assets/pickers';
import { LinkButton, Pair } from '@/components/domain/people/shared';
import { Form } from '@/components/forms/form';
import { Button, ConfirmDialog, DateText, Dialog, ErrorState, Money, PageHeader, ReasonDialog, StatusBadge } from '@/components/ui';
import { notify } from '@/components/ui/toaster';
import { ScreenSkeleton, requestRef } from '@/components/workflow/shared';
import { PURCHASE_PATHS, purchaseRequestsApi, type PurchaseEvent, type PurchaseRequest } from '@/lib/api/purchases';
import { useApiForm } from '@/lib/forms';
import { useCan } from '@/lib/session';
import { sentenceCase } from '@/lib/utils';
import { PurchaseQuotes } from './purchase-quotes';
import { LineTable, PurchaseCard, purchaseLink, PurchaseNav, purchaseRef, Totals, usePurchaseRefresh } from './shared';

const LINKS: Record<string, string> = {
  ORDER_ISSUED: '/purchases/orders',
  SHORT_CLOSED: '/purchases/orders',
  RECEIPT: '/purchases/receipts',
  RECEIPT_REVERSED: '/purchases/receipts',
  VENDOR_RETURN: '/purchases/vendor-returns',
};

function PurchaseTimeline({ row }: { row: PurchaseRequest }) {
  const events: PurchaseEvent[] = [
    { type: 'DRAFT_CREATED', title: 'Draft created', at: row.createdAt },
    ...row.quotes.map((q) => ({ type: 'QUOTE', title: `Quote ${q.quoteRef}`, at: q.createdAt, detail: q.vendor?.name })),
    ...(row.submittedAt ? [{ type: 'SUBMITTED', at: row.submittedAt }] : []),
    ...(row.timeline ?? []),
  ];
  return (
    <PurchaseCard title="Purchase timeline">
      <ol className="divide-y divide-border">
        {events
          .sort((a, b) => (b.at ?? '').localeCompare(a.at ?? ''))
          .map((event, index) => {
            const kind = event.type ?? event.kind ?? '';
            const href = event.href ?? (LINKS[kind] && event.id ? `${LINKS[kind]}/${event.id}` : undefined);
            const title = event.title ?? event.label ?? sentenceCase(kind || 'Update');
            return (
              <li key={`${kind}-${event.id ?? index}-${event.at ?? ''}`} className="grid gap-1 py-2 text-[13px] sm:grid-cols-[minmax(0,1fr)_auto]">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    {href ? (
                      <Link className="font-medium text-accent hover:underline" href={href}>
                        {title}
                      </Link>
                    ) : (
                      <span className="font-medium">{title}</span>
                    )}
                    {event.status && <StatusBadge value={event.status} />}
                  </div>
                  {(event.reason || event.detail) && <p className="mt-1 whitespace-pre-wrap break-words text-fg-muted">{event.reason ?? event.detail}</p>}
                </div>
                <DateText value={event.at ?? event.date ?? event.createdAt} withTime className="text-xs text-fg-muted" />
              </li>
            );
          })}
      </ol>
    </PurchaseCard>
  );
}

function CreateOrderDialog({ id, close, created }: { id: string; close: () => void; created: (orderId: string) => Promise<void> }) {
  const form = useApiForm(z.object({ vendorId: z.string().min(1, 'Choose a vendor') }), { defaultValues: { vendorId: '' } });
  return (
    <Dialog open onOpenChange={(open) => !open && !form.formState.isSubmitting && close()} title="Create purchase order" description="Choose the vendor for the approved purchase.">
      <Form
        form={form}
        guardUnsaved={false}
        className="space-y-3"
        onSubmit={async ({ vendorId }) => {
          const order = await purchaseRequestsApi.createOrder(id, vendorId);
          await created(order.id);
        }}
      >
        <VendorField name="vendorId" label="Vendor" required />
        <div className="flex justify-end gap-2">
          <Button onClick={close} disabled={form.formState.isSubmitting}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" loading={form.formState.isSubmitting}>
            Create order
          </Button>
        </div>
      </Form>
    </Dialog>
  );
}

export function PurchaseRequestDetail({ id }: { id: string }) {
  const router = useRouter();
  const refresh = usePurchaseRefresh();
  const [dialog, setDialog] = useState<'cancel' | 'submit' | 'order' | null>(null);
  const canManage = useCan('purchases.create');
  const query = useQuery({ queryKey: [PURCHASE_PATHS.requests, id], queryFn: () => purchaseRequestsApi.get(id) });
  const row = query.data;
  const created = async (orderId: string) => {
    notify.success('Purchase order draft created');
    setDialog(null);
    await refresh();
    router.push(`/purchases/orders/${orderId}`);
  };
  const action = useMutation({
    mutationFn: async (reason?: string) => {
      if (dialog === 'order') {
        const order = await purchaseRequestsApi.createOrder(id);
        await created(order.id);
        return;
      }
      if (dialog === 'submit') {
        await purchaseRequestsApi.submit(id);
        notify.success('Purchase submitted for approval');
      } else {
        await purchaseRequestsApi.cancel(id, reason ?? '');
        notify.success('Purchase request cancelled');
      }
      setDialog(null);
      await refresh();
    },
    onError: (e) => notify.error(e),
  });
  if (query.isLoading) return <ScreenSkeleton />;
  if (!row) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  const ref = purchaseRef('PR', row.number);
  const draft = canManage && row.status === 'DRAFT';
  const orderDraft = row.orders?.find((order) => order.status === 'DRAFT');
  return (
    <>
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-mono">{ref}</span>
            <StatusBadge value={row.status} />
          </span>
        }
        breadcrumbs={[{ label: 'Purchase requests', href: '/purchases/requests' }, { label: ref }]}
        actions={
          <>
            {draft && <LinkButton href={`/purchases/requests/${id}/edit`}>Edit draft</LinkButton>}
            {draft && (
              <Button variant="primary" onClick={() => setDialog('submit')}>
                Submit for approval
              </Button>
            )}
            {canManage && ['DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'ORDERED'].includes(row.status) && <Button onClick={() => setDialog('cancel')}>Cancel request</Button>}
            {canManage && row.status === 'REJECTED' && (
              <LinkButton href={`/purchases/requests/new?copy=${id}`} variant="primary">
                Copy to draft
              </LinkButton>
            )}
            {canManage && row.status === 'APPROVED' && !orderDraft && (
              <Button variant="primary" onClick={() => setDialog('order')}>
                Create order
              </Button>
            )}
          </>
        }
      />
      <PurchaseNav />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-4">
          <PurchaseCard title="Request details">
            <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <Pair label="Department">{row.department?.name}</Pair>
              <Pair label="Requester">{row.requester?.name}</Pair>
              <Pair label="Vendor">{row.vendor?.name}</Pair>
              <Pair label="Created">
                <DateText value={row.createdAt} />
              </Pair>
              {row.requestId && (
                <Pair label="Source request">
                  <Link className={purchaseLink} href={`/requests/${row.requestId}`}>
                    {row.request?.number ? requestRef(row.request.number) : 'Open request'}
                  </Link>
                </Pair>
              )}
              {row.sourceStockLevelId && (
                <Pair label="Source">
                  <Link className="text-accent hover:underline" href="/stock?filter[belowReorder]=true">
                    Low stock
                  </Link>
                </Pair>
              )}
              {row.sourceSoftwareLicenseId && (
                <Pair label="Source">
                  <Link className="text-accent hover:underline" href={`/licenses/${row.sourceSoftwareLicenseId}`}>
                    Software license
                  </Link>
                </Pair>
              )}
            </dl>
            <dl>
              <Pair label="Justification">
                <span className="whitespace-pre-wrap">{row.justification}</span>
              </Pair>
            </dl>
            {row.rejectionReason && (
              <dl>
                <Pair label="Decision reason">{row.rejectionReason}</Pair>
              </dl>
            )}
          </PurchaseCard>
          <PurchaseCard title="Purchase lines">
            <LineTable label="Purchase lines" headers={['Description', 'Quantity', 'Estimated unit cost', 'Sales tax']}>
              {row.lines.map((line) => (
                <tr key={line.id}>
                  <td className="min-w-36 break-words">{line.description}</td>
                  <td>{line.quantity}</td>
                  <td>
                    <Money value={line.estimatedUnitCost} currency={row.currency} />
                  </td>
                  <td>{line.taxRate}%</td>
                </tr>
              ))}
            </LineTable>
            <Totals amounts={row.totals} currency={row.currency} />
            <p className="text-xs text-fg-muted">Approval bands and price tolerance use the gross total, including sales tax.</p>
          </PurchaseCard>
          <PurchaseQuotes row={row} canEdit={draft} refresh={refresh} />
          {row.orders?.length > 0 && (
            <PurchaseCard title="Purchase orders">
              <LineTable label="Purchase orders" headers={['Order', 'Status', 'Gross total']}>
                {row.orders.map((order) => (
                  <tr key={order.id}>
                    <td>
                      <Link className={purchaseLink} href={`/purchases/orders/${order.id}`}>
                        {purchaseRef('PO', order.number)}
                      </Link>
                    </td>
                    <td>
                      <StatusBadge value={order.status} />
                    </td>
                    <td>
                      <Money value={order.totals?.gross} currency={order.currency} />
                    </td>
                  </tr>
                ))}
              </LineTable>
            </PurchaseCard>
          )}
        </div>
        <div className="min-w-0 space-y-4">
          <SubjectApproval subject="PURCHASE" subjectId={id} />
          <PurchaseTimeline row={row} />
        </div>
      </div>
      <ConfirmDialog
        open={dialog === 'submit'}
        onOpenChange={(open) => !open && !action.isPending && setDialog(null)}
        title={`Submit ${ref} for approval?`}
        description="The approval chain is based on the gross total and purchase categories."
        confirmLabel="Submit"
        loading={action.isPending}
        onConfirm={() => action.mutate()}
      />
      <ReasonDialog
        open={dialog === 'cancel'}
        onOpenChange={(open) => !open && !action.isPending && setDialog(null)}
        title={`Cancel ${ref}?`}
        confirmLabel="Cancel request"
        cancelLabel="Keep request"
        loading={action.isPending}
        onConfirm={(reason) => action.mutate(reason)}
      />
      {dialog === 'order' &&
        (row.vendorId ? (
          <ConfirmDialog
            open
            onOpenChange={(open) => !open && !action.isPending && setDialog(null)}
            title={`Create an order for ${ref}?`}
            confirmLabel="Create order"
            loading={action.isPending}
            onConfirm={() => action.mutate()}
          />
        ) : (
          <CreateOrderDialog id={id} close={() => setDialog(null)} created={created} />
        ))}
    </>
  );
}
