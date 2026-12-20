'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { z } from 'zod';
import { VendorField } from '@/components/assets/pickers';
import { LinkButton, Pair } from '@/components/domain/people/shared';
import { Form, SelectField, TextareaField, TextField } from '@/components/forms/form';
import { Button, Card, CardBody, DateText, Dialog, ErrorState, Money, PageHeader, StatusBadge } from '@/components/ui';
import { ConsumableField, ScreenSkeleton, useStockLocations } from '@/components/workflow/shared';
import { itemModelsApi } from '@/lib/api/master';
import { goodsReceiptsApi, PURCHASE_PATHS, vendorReturnsApi, type GoodsReceipt, type ReturnStatus, type ReturnUpdate, type VendorReturn } from '@/lib/api/purchases';
import { useApiForm } from '@/lib/forms';
import { useCan, useSession } from '@/lib/session';
import { sentenceCase } from '@/lib/utils';
import { nonnegativeMoney, PurchaseCard, purchaseLink, PurchaseNav, purchaseRef, PurchaseWarning, PurchasingDocuments, usePurchaseRefresh } from './shared';

const nextStates: Record<ReturnStatus, ReturnUpdate['status'][]> = {
  OPEN: ['SENT'],
  SENT: ['CREDITED', 'REPLACED', 'CLOSED'],
  CREDITED: [],
  REPLACED: [],
  CLOSED: [],
};

function StatusDialog({ row, close, refresh }: { row: VendorReturn; close: () => void; refresh: () => Promise<void> }) {
  const schema = z.object({
    status: z.enum(['SENT', 'CREDITED', 'REPLACED', 'CLOSED']).refine((v) => nextStates[row.status].includes(v), 'Choose the next status'),
    debitNoteRef: z.string().trim().max(60),
    creditAmount: z.string().refine((v) => !v || nonnegativeMoney.safeParse(v).success, 'Enter an amount with up to two decimals'),
    sentAt: z.string(),
    creditedAt: z.string(),
  });
  const form = useApiForm(schema, { defaultValues: { status: nextStates[row.status][0], debitNoteRef: row.debitNoteRef ?? '', creditAmount: row.creditAmount ?? '', sentAt: '', creditedAt: '' } });
  const current = form.watch('status');
  return (
    <Dialog open onOpenChange={(open) => !open && !form.formState.isSubmitting && close()} title="Update vendor return">
      <Form
        form={form}
        guardUnsaved={false}
        className="space-y-3"
        successMessage="Vendor return updated"
        onSubmit={async (values) => {
          await vendorReturnsApi.update(row.id, {
            status: values.status,
            debitNoteRef: values.debitNoteRef || undefined,
            creditAmount: values.creditAmount ? Number(values.creditAmount) : undefined,
            sentAt: current === 'SENT' && values.sentAt ? new Date(values.sentAt).toISOString() : undefined,
            creditedAt: current === 'CREDITED' && values.creditedAt ? new Date(values.creditedAt).toISOString() : undefined,
          });
          await refresh();
          close();
        }}
      >
        <SelectField name="status" label="Status" options={nextStates[row.status].map((value) => ({ value, label: sentenceCase(value) }))} required />
        <TextField name="debitNoteRef" label="Debit note reference" maxLength={60} />
        {current === 'SENT' && <TextField name="sentAt" label="Sent at" type="datetime-local" hint="Leave empty to record the current time." />}
        {current === 'CREDITED' && (
          <>
            <TextField name="creditAmount" label={`Credit amount (${row.currency ?? 'PKR'})`} inputMode="decimal" />
            <TextField name="creditedAt" label="Credited at" type="datetime-local" hint="Leave empty to record the current time." />
          </>
        )}
        <div className="flex justify-end gap-2">
          <Button onClick={close} disabled={form.formState.isSubmitting}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" loading={form.formState.isSubmitting}>
            Save status
          </Button>
        </div>
      </Form>
    </Dialog>
  );
}

export function VendorReturnDetail({ id }: { id: string }) {
  const [editing, setEditing] = useState(false);
  const allowed = useCan('purchases.receive');
  const refresh = usePurchaseRefresh();
  const query = useQuery({ queryKey: [PURCHASE_PATHS.returns, id], queryFn: () => vendorReturnsApi.get(id) });
  const row = query.data;
  const locations = useStockLocations();
  const model = useQuery({
    queryKey: ['item-models', row?.itemModelId],
    queryFn: () => itemModelsApi.get(row!.itemModelId!),
    enabled: !!row?.itemModelId && !row.itemModel && !row.lines?.[0]?.description,
  });
  if (query.isLoading) return <ScreenSkeleton />;
  if (!row) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  const ref = purchaseRef('VR', row.number);
  const stockLocation = row.stockLocation?.name ?? locations.options.find((l) => l.value === row.stockLocationId)?.label;
  const item = row.lines?.[0]?.description ?? row.itemModel?.name ?? model.data?.name;
  return (
    <>
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-mono">{ref}</span>
            <StatusBadge value={row.status} />
          </span>
        }
        breadcrumbs={[{ label: 'Vendor returns', href: '/purchases/vendor-returns' }, { label: ref }]}
        actions={
          allowed && nextStates[row.status].length ? (
            <Button variant="primary" onClick={() => setEditing(true)}>
              Update status
            </Button>
          ) : undefined
        }
      />
      <PurchaseNav />
      <div className="grid max-w-5xl gap-4 lg:grid-cols-2">
        <PurchaseCard title="Return details">
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Pair label="Vendor">{row.vendor?.name}</Pair>
            <Pair label="Item">{item}</Pair>
            <Pair label="Quantity">
              <span className="tnum">{row.quantity}</span>
            </Pair>
            <Pair label="Opened">
              <DateText value={row.createdAt} />
            </Pair>
            {stockLocation && <Pair label="Stock location">{stockLocation}</Pair>}
            {row.goodsReceiptId && (
              <Pair label="Source receipt">
                <Link className={purchaseLink} href={`/purchases/receipts/${row.goodsReceiptId}`}>
                  Open receipt
                </Link>
              </Pair>
            )}
            {row.purchaseOrderId && (
              <Pair label="Purchase order">
                <Link className={purchaseLink} href={`/purchases/orders/${row.purchaseOrderId}`}>
                  Open order
                </Link>
              </Pair>
            )}
            <Pair label="Reason" className="col-span-full">
              <span className="whitespace-pre-wrap">{row.reason}</span>
            </Pair>
          </dl>
        </PurchaseCard>
        <PurchaseCard title="Debit note and credit">
          <dl className="grid grid-cols-2 gap-3">
            <Pair label="Debit note">{row.debitNoteRef}</Pair>
            <Pair label="Credit amount">
              <Money value={row.creditAmount} currency={row.currency} />
            </Pair>
            <Pair label="Sent">
              <DateText value={row.sentAt} withTime />
            </Pair>
            <Pair label="Credited">
              <DateText value={row.creditedAt} withTime />
            </Pair>
          </dl>
        </PurchaseCard>
        <PurchasingDocuments ownerType="VENDOR_RETURN" ownerId={id} files={row.attachments} onChange={() => void query.refetch()} />
      </div>
      {editing && <StatusDialog row={row} close={() => setEditing(false)} refresh={refresh} />}
    </>
  );
}

function ReturnForm({ receipt }: { receipt?: GoodsReceipt }) {
  const router = useRouter();
  const locations = useStockLocations();
  const refresh = usePurchaseRefresh();
  const choices = (receipt?.lines ?? []).map((line) => {
    const returned = (line.vendorReturns ?? []).reduce((sum, row) => sum + Number(row.quantity), 0);
    const remaining = Math.round((Number(line.quantityReceived) - returned) * 1000) / 1000;
    return { value: line.id, label: `${line.description ?? 'Line'} · ${remaining} available`, disabled: remaining <= 0 };
  });
  const form = useApiForm(
    z.object({
      goodsReceiptLineId: z.string().refine((v) => !receipt || !!v, 'Choose a receipt line'),
      stockLocationId: z.string().refine((v) => !!receipt || !!v, 'Choose a stock location'),
      itemModelId: z.string().refine((v) => !!receipt || !!v, 'Choose a consumable'),
      vendorId: z.string(),
      quantity: z.string().refine((v) => /^\d{1,9}(\.\d{1,3})?$/.test(v) && Number(v) > 0, 'Enter a positive quantity with up to three decimals'),
      reason: z.string().trim().min(1, 'Enter a reason').max(300),
      debitNoteRef: z.string().trim().max(60),
    }),
    {
      defaultValues: {
        goodsReceiptLineId: choices.filter((line) => !line.disabled).length === 1 ? choices.find((line) => !line.disabled)?.value : '',
        stockLocationId: '',
        itemModelId: '',
        vendorId: '',
        quantity: '',
        reason: '',
        debitNoteRef: '',
      },
    },
  );
  const href = receipt ? `/purchases/receipts/${receipt.id}` : '/purchases/vendor-returns';
  const title = receipt ? 'Return received goods' : 'Return consumable stock';
  return (
    <>
      <PageHeader title={title} breadcrumbs={[{ label: receipt ? purchaseRef('GR', receipt.number) : 'Vendor returns', href }, { label: 'New return' }]} />
      <PurchaseNav />
      <Card className="max-w-2xl">
        <CardBody>
          <Form
            form={form}
            className="space-y-4"
            successMessage="Vendor return opened"
            onSubmit={async (values) => {
              const quantity = Number(values.quantity);
              const debitNoteRef = values.debitNoteRef || undefined;
              const created = receipt
                ? await vendorReturnsApi.createReceipt({ goodsReceiptId: receipt.id, lines: [{ goodsReceiptLineId: values.goodsReceiptLineId, quantity, reason: values.reason }], debitNoteRef })
                : await vendorReturnsApi.createStock({
                    stockLocationId: values.stockLocationId,
                    itemModelId: values.itemModelId,
                    vendorId: values.vendorId || undefined,
                    quantity,
                    reason: values.reason,
                    debitNoteRef,
                  });
              await refresh();
              router.push(`/purchases/vendor-returns/${created.id}`);
            }}
          >
            {receipt ? (
              <SelectField name="goodsReceiptLineId" label="Receipt line" options={choices} required />
            ) : (
              <>
                <div className="grid gap-3 sm:grid-cols-2">
                  <ConsumableField name="itemModelId" label="Consumable" required />
                  <SelectField name="stockLocationId" label="Stock location" options={locations.options} required />
                </div>
                <VendorField name="vendorId" label="Vendor" hint="Leave empty to use the most recent receipt or preferred vendor when available." />
              </>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <TextField name="quantity" label="Quantity to return" inputMode="decimal" required />
              <TextField name="debitNoteRef" label="Debit note reference" maxLength={60} hint="A reference is generated if left empty." />
            </div>
            <TextareaField name="reason" label="Reason for return" required maxLength={300} rows={3} />
            <div className="flex justify-end gap-2">
              <LinkButton href={href}>Cancel</LinkButton>
              <Button type="submit" variant="primary" loading={form.formState.isSubmitting}>
                Create return
              </Button>
            </div>
          </Form>
        </CardBody>
      </Card>
    </>
  );
}

export function VendorReturnFormScreen() {
  const search = useSearchParams();
  const id = search.get('goodsReceiptId');
  const { isLoading } = useSession();
  const allowed = useCan('purchases.receive');
  const query = useQuery({ queryKey: [PURCHASE_PATHS.receipts, id], queryFn: () => goodsReceiptsApi.get(id!), enabled: !!id && allowed });
  if (isLoading || query.isLoading) return <ScreenSkeleton />;
  if (!allowed) return <PurchaseWarning>You need permission to receive purchases to create a vendor return.</PurchaseWarning>;
  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  if (id && query.data?.status !== 'POSTED') return <PurchaseWarning>Only posted receipts can be used for vendor returns.</PurchaseWarning>;
  return <ReturnForm key={id ?? 'stock'} receipt={query.data} />;
}
