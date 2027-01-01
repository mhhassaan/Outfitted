'use client';

import { useMutation, useQuery } from '@tanstack/react-query';
import { Download, PackagePlus } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { z } from 'zod';
import { SubjectApproval } from '@/components/approvals/subject-approval';
import { LinkButton, Pair } from '@/components/domain/people/shared';
import { Form, TextField } from '@/components/forms/form';
import { Button, Card, CardBody, ConfirmDialog, DateText, ErrorState, Money, PageHeader, ReasonDialog, StatusBadge } from '@/components/ui';
import { notify } from '@/components/ui/toaster';
import { ScreenSkeleton } from '@/components/workflow/shared';
import { PURCHASE_PATHS, purchaseOrdersApi, type PurchaseOrder } from '@/lib/api/purchases';
import { useApiForm } from '@/lib/forms';
import { saveBlob } from '@/lib/save-blob';
import { useCan } from '@/lib/session';
import { dateInput, LineTable, optionalDate, positiveMoney, PurchaseCard, purchaseLink, PurchaseNav, purchaseRef, PurchaseWarning, rate, Totals, usePurchaseRefresh } from './shared';

function orderRef(row: PurchaseOrder) {
  return purchaseRef('PO', row.number);
}

export function PurchaseOrderDetail({ id }: { id: string }) {
  const canManage = useCan('purchases.create');
  const canReceive = useCan('purchases.receive');
  const refresh = usePurchaseRefresh();
  const query = useQuery({ queryKey: [PURCHASE_PATHS.orders, id], queryFn: () => purchaseOrdersApi.get(id) });
  const row = query.data;
  const [dialog, setDialog] = useState<'issue' | 'cancel' | 'short' | null>(null);
  const pdf = useMutation({
    mutationFn: () => purchaseOrdersApi.pdf(id),
    onSuccess: (blob) => row && saveBlob(blob, `${orderRef(row)}.pdf`),
    onError: (e) => notify.error(e),
  });
  const update = useMutation({
    mutationFn: async (reason?: string) => {
      if (dialog === 'issue') {
        const result = await purchaseOrdersApi.issue(id);
        if (result.status === 'DRAFT') notify.info('The changed gross total was sent for re-approval.');
        else notify.success('Purchase order issued');
      } else if (dialog === 'short') {
        const result = await purchaseOrdersApi.shortClose(id, reason ?? '');
        if (result.status === 'SHORT_CLOSED') notify.success('Purchase order short-closed');
        else notify.info('Short close sent to Finance for approval.');
      } else {
        await purchaseOrdersApi.cancel(id, reason ?? '');
        notify.success('Purchase order cancelled');
      }
      setDialog(null);
      await refresh();
    },
    onError: (e) => notify.error(e),
  });
  if (query.isLoading) return <ScreenSkeleton />;
  if (!row) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  const ref = orderRef(row);
  const draft = row.status === 'DRAFT';
  const awaiting = draft && row.purchaseRequest?.status === 'PENDING_APPROVAL';
  const mayReceive = canReceive && ['ISSUED', 'PARTIALLY_RECEIVED'].includes(row.status) && !row.shortClosePending;
  const mayCancel = canManage && !row.receipts?.length && ['DRAFT', 'ISSUED'].includes(row.status);
  const receipts = row.receipts ?? [];
  return (
    <>
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-mono">{ref}</span>
            <StatusBadge value={row.status} />
          </span>
        }
        breadcrumbs={[{ label: 'Purchase orders', href: '/purchases/orders' }, { label: ref }]}
        actions={
          <>
            {canManage && (
              <Button onClick={() => pdf.mutate()} loading={pdf.isPending} leftIcon={<Download className="size-4" aria-hidden />}>
                Download PDF
              </Button>
            )}
            {canManage && draft && <LinkButton href={`/purchases/orders/${id}/edit`}>Edit order</LinkButton>}
            {canManage && draft && !awaiting && (
              <Button variant="primary" onClick={() => setDialog('issue')}>
                Issue order
              </Button>
            )}
            {mayReceive && (
              <LinkButton href={`/purchases/orders/${id}/receive`} variant="primary" leftIcon={<PackagePlus className="size-4" aria-hidden />}>
                Record receipt
              </LinkButton>
            )}
            {mayReceive && row.status === 'PARTIALLY_RECEIVED' && (
              <Button variant="caution" onClick={() => setDialog('short')}>
                Short close
              </Button>
            )}
            {mayCancel && (
              <Button variant="danger" onClick={() => setDialog('cancel')}>
                Cancel order
              </Button>
            )}
          </>
        }
      />
      <PurchaseNav />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-4">
          {row.vendorMissingNtn && <PurchaseWarning>The vendor has no national tax number (NTN) on record.</PurchaseWarning>}
          {awaiting && <PurchaseWarning>The changed gross total is awaiting purchase re-approval.</PurchaseWarning>}
          {row.shortClosePending && <PurchaseWarning>Finance approval is pending for the short close. Receiving is paused.</PurchaseWarning>}
          <PurchaseCard title="Order details">
            <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <Pair label="Vendor">{row.vendor?.name}</Pair>
              <Pair label="Purchase request">
                <Link href={`/purchases/requests/${row.purchaseRequestId}`} className={purchaseLink}>
                  {row.purchaseRequest?.number ? purchaseRef('PR', row.purchaseRequest.number) : 'Open purchase request'}
                </Link>
              </Pair>
              <Pair label="Expected delivery">
                <DateText value={row.expectedDelivery} />
              </Pair>
              <Pair label="Created">
                <DateText value={row.createdAt} />
              </Pair>
              <Pair label="Issued">
                <DateText value={row.issuedAt} />
              </Pair>
            </dl>
          </PurchaseCard>
          <PurchaseCard title="Order lines">
            <LineTable label="Order lines" headers={['Description', 'Ordered', 'Received', 'Short closed', 'Unit price', 'Sales tax']}>
              {row.lines.map((line) => (
                <tr key={line.id}>
                  <td className="min-w-40 break-words">{line.description}</td>
                  <td>{line.quantityOrdered}</td>
                  <td>{line.quantityReceived}</td>
                  <td>{line.quantityShortClosed}</td>
                  <td>
                    <Money value={line.unitPrice} currency={row.currency} />
                  </td>
                  <td>{line.taxRate}%</td>
                </tr>
              ))}
            </LineTable>
            <Totals amounts={row.totals} currency={row.currency} />
            <p className="text-xs text-fg-muted">The gross total, including sales tax, is compared with the approved purchase.</p>
          </PurchaseCard>
          <PurchaseCard title="Goods receipts">
            {receipts.length ? (
              <LineTable label="Goods receipts" headers={['Receipt', 'Invoice', 'Received', 'Status']}>
                {receipts.map((receipt) => (
                  <tr key={receipt.id}>
                    <td>
                      <Link className={purchaseLink} href={`/purchases/receipts/${receipt.id}`}>
                        {purchaseRef('GR', receipt.number)}
                      </Link>
                    </td>
                    <td>{receipt.invoiceRef ?? '—'}</td>
                    <td>
                      <DateText value={receipt.receivedAt} />
                    </td>
                    <td>
                      <StatusBadge value={receipt.status} />
                    </td>
                  </tr>
                ))}
              </LineTable>
            ) : (
              <p className="text-[13px] text-fg-muted">No receipts recorded.</p>
            )}
            {row.invoiced && (
              <>
                <dl className="grid grid-cols-2 gap-3 rounded-control border border-border bg-surface-2 p-3 sm:grid-cols-4">
                  <Pair label="Invoiced net">
                    <Money currency={row.currency} value={row.invoiced.net} />
                  </Pair>
                  <Pair label="Sales tax">
                    <Money currency={row.currency} value={row.invoiced.salesTax} />
                  </Pair>
                  <Pair label="Withholding tax">
                    <Money currency={row.currency} value={row.invoiced.withholdingTaxAmount} />
                  </Pair>
                  <Pair label="Net payable">
                    <Money currency={row.currency} value={row.invoiced.netPayable} className="font-semibold" />
                  </Pair>
                </dl>
                <p className="text-xs text-fg-muted">Taken from the posted receipts and their invoices. The order totals above are the amounts expected when the order was raised.</p>
              </>
            )}
          </PurchaseCard>
        </div>
        <div className="min-w-0 space-y-4">
          {(row.closedShortReason || row.shortClosePending) && (
            <PurchaseCard title="Short close">
              <dl className="grid gap-3 sm:grid-cols-2">
                <Pair label={row.shortClosePending ? 'Outstanding gross' : 'Short-closed gross'}>
                  <Money value={row.closedShortValue ?? row.outstandingGross} currency={row.currency} />
                </Pair>
                {row.closedShortAt && (
                  <Pair label="Closed">
                    <DateText value={row.closedShortAt} withTime />
                  </Pair>
                )}
                {row.closedShortReason && (
                  <Pair label="Reason" className="sm:col-span-2">
                    {row.closedShortReason}
                  </Pair>
                )}
              </dl>
            </PurchaseCard>
          )}
          {Boolean(row.shortCloseApprovals?.length) && <SubjectApproval subject="PO_SHORT_CLOSE" subjectId={id} />}
          {awaiting && <SubjectApproval subject="PURCHASE" subjectId={row.purchaseRequestId} />}
        </div>
      </div>
      <ConfirmDialog
        open={dialog === 'issue'}
        onOpenChange={(open) => !open && !update.isPending && setDialog(null)}
        title={`Issue ${ref}?`}
        description="A gross price increase above the configured tolerance will send the purchase for re-approval."
        confirmLabel="Issue order"
        loading={update.isPending}
        onConfirm={() => update.mutate()}
      />
      <ReasonDialog
        open={dialog === 'cancel'}
        onOpenChange={(open) => !open && !update.isPending && setDialog(null)}
        title={`Cancel ${ref}?`}
        confirmLabel="Cancel order"
        cancelLabel="Keep order"
        loading={update.isPending}
        onConfirm={(reason) => update.mutate(reason)}
      />
      <ReasonDialog
        open={dialog === 'short'}
        onOpenChange={(open) => !open && !update.isPending && setDialog(null)}
        title={`Short-close ${ref}?`}
        description={
          <>
            {row.outstandingGross && (
              <>
                Outstanding gross is <Money value={row.outstandingGross} currency={row.currency} />.{' '}
              </>
            )}
            The remaining delivery will be cancelled when the short close takes effect. Finance may need to approve it.
          </>
        }
        confirmLabel="Short close"
        loading={update.isPending}
        onConfirm={(reason) => update.mutate(reason)}
      />
    </>
  );
}

const editSchema = z.object({ expectedDelivery: optionalDate, lines: z.array(z.object({ id: z.string(), unitPrice: positiveMoney, taxRate: rate })) });

function EditOrderForm({ row }: { row: PurchaseOrder }) {
  const router = useRouter();
  const refresh = usePurchaseRefresh();
  const form = useApiForm(editSchema, {
    defaultValues: {
      expectedDelivery: dateInput(row.expectedDelivery),
      lines: row.lines.map((line) => ({ id: line.id, unitPrice: line.unitPrice, taxRate: line.taxRate })),
    },
  });
  const href = `/purchases/orders/${row.id}`;
  return (
    <>
      <PageHeader title={`Edit ${orderRef(row)}`} breadcrumbs={[{ label: 'Purchase orders', href: '/purchases/orders' }, { label: orderRef(row), href }, { label: 'Edit' }]} />
      <PurchaseNav />
      <Card className="max-w-3xl">
        <CardBody>
          <Form
            form={form}
            className="space-y-4"
            successMessage="Purchase order updated"
            onSubmit={async (values) => {
              await purchaseOrdersApi.update(row.id, { expectedDelivery: values.expectedDelivery || null, lines: values.lines.map((line) => ({ ...line, taxRate: line.taxRate || undefined })) });
              await refresh();
              router.push(href);
            }}
          >
            <TextField name="expectedDelivery" label="Expected delivery" type="date" className="max-w-56" />
            {row.lines.map((line, index) => (
              <fieldset key={line.id} className="grid gap-3 rounded-control border border-border p-3 sm:grid-cols-2">
                <legend className="px-1 text-xs font-medium">
                  {line.description} · {line.quantityOrdered}
                </legend>
                <TextField name={`lines.${index}.unitPrice`} label={`Agreed unit price (${row.currency})`} inputMode="decimal" required />
                <TextField name={`lines.${index}.taxRate`} label="Sales tax (%)" inputMode="decimal" />
              </fieldset>
            ))}
            <div className="flex justify-end gap-2">
              <LinkButton href={href} variant="secondary">
                Cancel
              </LinkButton>
              <Button type="submit" variant="primary" loading={form.formState.isSubmitting}>
                Save order
              </Button>
            </div>
          </Form>
        </CardBody>
      </Card>
    </>
  );
}

export function PurchaseOrderEdit({ id }: { id: string }) {
  const canManage = useCan('purchases.create');
  const query = useQuery({ queryKey: [PURCHASE_PATHS.orders, id], queryFn: () => purchaseOrdersApi.get(id) });
  if (query.isLoading) return <ScreenSkeleton />;
  if (!query.data) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  if (query.data.status !== 'DRAFT' || !canManage) return <PurchaseWarning>Only draft orders can be edited by users with purchase creation permission.</PurchaseWarning>;
  return <EditOrderForm row={query.data} />;
}
