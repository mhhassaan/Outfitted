'use client';

import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { useWatch, type Control } from 'react-hook-form';
import { z } from 'zod';
import { LocationField } from '@/components/assets/pickers';
import { LinkButton } from '@/components/domain/people/shared';
import { CheckboxField, Form, SelectField, TextareaField, TextField } from '@/components/forms/form';
import { Button, Card, CardBody, ErrorState, Field, Input, PageHeader } from '@/components/ui';
import { notify } from '@/components/ui/toaster';
import { ScreenSkeleton, useStockLocations } from '@/components/workflow/shared';
import { attachmentsApi } from '@/lib/api/master';
import { goodsReceiptsApi, PURCHASE_PATHS, purchaseOrdersApi, type OrderLine, type PurchaseOrder, type ReceiptBody } from '@/lib/api/purchases';
import { useApiForm } from '@/lib/forms';
import { useCan, useSession } from '@/lib/session';
import { nonnegativeMoney, optionalDate, PurchaseNav, purchaseRef, PurchaseWarning, rate, usePurchaseRefresh } from './shared';

const quantityPattern = /^\d{1,9}(\.\d{1,3})?$/;
const splitSerials = (text: string) =>
  text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
const kindOf = (line: OrderLine) => (line.softwareLicenseId ? 'LICENSE' : (line.itemModel?.category?.kind ?? line.itemModel?.categoryKind));
const outstanding = (line: OrderLine) => Math.round((Number(line.quantityOrdered) - Number(line.quantityReceived) - Number(line.quantityShortClosed)) * 1000) / 1000;
const recordLine = z.object({
  id: z.string(),
  inPacks: z.boolean(),
  quantityReceived: z.string(),
  quantityRejected: z.string(),
  rejectionReason: z.string().trim().max(300),
  debitNoteRef: z.string().trim().max(60),
  unitCost: z.string(),
  serials: z.string(),
  warrantyEnd: optionalDate,
  locationId: z.string(),
});
const receiptFields = z.object({
  invoiceRef: z.string().trim().min(1, 'Enter an invoice reference').max(60),
  invoiceDate: optionalDate,
  withholdingTaxRate: rate,
  withholdingTaxAmount: z.string().refine((v) => !v || nonnegativeMoney.safeParse(v).success, 'Enter an amount with up to two decimals'),
  stockLocationId: z.string(),
  lines: z.array(recordLine),
});
type ReceiptFormValues = z.input<typeof receiptFields>;

function receiptSchema(lines: OrderLine[]) {
  return receiptFields.superRefine((values, ctx) => {
    if (!values.lines.some((line) => line.quantityReceived)) {
      ctx.addIssue({ code: 'custom', path: ['lines', 0, 'quantityReceived'], message: 'Enter a delivered quantity on at least one line' });
      return;
    }
    for (const [i, line] of values.lines.entries()) {
      if (!line.quantityReceived && !line.quantityRejected) continue;
      const addIssue = (field: string, message: string) => ctx.addIssue({ code: 'custom', path: ['lines', i, field], message });
      const orderLine = lines[i];
      const kind = kindOf(orderLine);
      const delivered = Number(line.quantityReceived);
      const rejected = Number(line.quantityRejected);
      const validDelivered = quantityPattern.test(line.quantityReceived) && delivered > 0;
      const validRejected = !line.quantityRejected || (quantityPattern.test(line.quantityRejected) && rejected <= delivered);
      if (!validDelivered || ((kind !== 'CONSUMABLE' || line.inPacks) && !Number.isInteger(delivered)))
        addIssue('quantityReceived', kind !== 'CONSUMABLE' || line.inPacks ? 'Enter a positive whole quantity' : 'Enter a positive quantity with up to three decimals');
      if (!validRejected || ((kind !== 'CONSUMABLE' || line.inPacks) && !Number.isInteger(rejected))) addIssue('quantityRejected', 'Enter a quantity between zero and the delivered quantity');
      if (!nonnegativeMoney.safeParse(line.unitCost).success) addIssue('unitCost', 'Enter an amount with up to two decimals');
      if (rejected > 0 && !line.rejectionReason) addIssue('rejectionReason', 'Enter the reason for rejection');
      const accepted = delivered - rejected;
      if (kind === 'CONSUMABLE' && accepted > 0 && !values.stockLocationId) ctx.addIssue({ code: 'custom', path: ['stockLocationId'], message: 'Choose a stock location for accepted consumables' });
      if (kind === 'ASSET' && validDelivered && validRejected) {
        const serials = splitSerials(line.serials);
        if ((orderLine.itemModel?.isSerialised || serials.length) && serials.length !== accepted) addIssue('serials', 'Enter one serial number per accepted asset');
        else if (new Set(serials).size !== serials.length || serials.some((s) => s.length > 80)) addIssue('serials', 'Serial numbers must be unique and at most 80 characters');
      }
    }
  });
}

function ReceiptLineFields({ line, index, control, currency }: { line: OrderLine; index: number; control: Control<ReceiptFormValues>; currency: string }) {
  const kind = kindOf(line);
  const packs = useWatch({ control, name: `lines.${index}.inPacks` });
  const rejected = useWatch({ control, name: `lines.${index}.quantityRejected` });
  const delivered = useWatch({ control, name: `lines.${index}.quantityReceived` });
  return (
    <fieldset className="space-y-3 rounded-control border border-border p-3">
      <legend className="px-1 text-sm font-medium">{line.description}</legend>
      <p className="text-xs text-fg-muted">
        <span className="tnum">{outstanding(line).toLocaleString('en-US')}</span> outstanding{line.itemModel?.unit ? ` · ${line.itemModel.unit}` : ''}
      </p>
      {kind === 'CONSUMABLE' && Number(line.itemModel?.packSize) > 1 && <CheckboxField name={`lines.${index}.inPacks`} label={`Receive in packs (${line.itemModel?.packSize} per pack)`} />}
      <div className="grid gap-3 sm:grid-cols-3">
        <TextField name={`lines.${index}.quantityReceived`} label={packs ? 'Packs delivered' : 'Quantity delivered'} inputMode="decimal" />
        <TextField name={`lines.${index}.quantityRejected`} label={packs ? 'Packs rejected' : 'Quantity rejected'} inputMode="decimal" />
        <TextField name={`lines.${index}.unitCost`} label={`${packs ? 'Cost per pack' : 'Unit cost'} (${currency})`} inputMode="decimal" />
      </div>
      {Number(rejected) > 0 && (
        <div className="grid gap-3 sm:grid-cols-2">
          <TextareaField name={`lines.${index}.rejectionReason`} label="Rejection reason" required maxLength={300} rows={2} />
          <TextField name={`lines.${index}.debitNoteRef`} label="Debit note reference" maxLength={60} />
        </div>
      )}
      {kind === 'ASSET' && Number(delivered) > Number(rejected || 0) && (
        <>
          <TextareaField name={`lines.${index}.serials`} label="Serial numbers" required={line.itemModel?.isSerialised} hint="Enter one serial per line, for accepted assets only." rows={3} />
          <div className="grid gap-3 sm:grid-cols-2">
            <LocationField name={`lines.${index}.locationId`} label="Asset location" />
            <TextField name={`lines.${index}.warrantyEnd`} label="Warranty end" type="date" />
          </div>
        </>
      )}
    </fieldset>
  );
}

function ReceiptForm({ order }: { order: PurchaseOrder }) {
  const router = useRouter();
  const locations = useStockLocations();
  const refresh = usePurchaseRefresh();
  const submission = useRef<{ body: string; key: string } | null>(null);
  const [invoice, setInvoice] = useState<File | null>(null);
  const orderLines = order.lines.filter((line) => outstanding(line) > 0);
  const form = useApiForm(receiptSchema(orderLines), {
    defaultValues: {
      invoiceRef: '',
      invoiceDate: '',
      withholdingTaxRate: order.vendor?.withholdingRate ?? '',
      withholdingTaxAmount: '',
      stockLocationId: '',
      lines: orderLines.map((line) => ({
        id: line.id,
        inPacks: false,
        quantityReceived: '',
        quantityRejected: '',
        rejectionReason: '',
        debitNoteRef: '',
        unitCost: line.unitPrice,
        serials: '',
        warrantyEnd: '',
        locationId: '',
      })),
    },
  });
  const ref = purchaseRef('PO', order.number);
  const href = `/purchases/orders/${order.id}`;
  return (
    <>
      <PageHeader title="Record goods receipt" breadcrumbs={[{ label: 'Purchase orders', href: '/purchases/orders' }, { label: ref, href }, { label: 'Record receipt' }]} />
      <PurchaseNav />
      <Card className="max-w-4xl">
        <CardBody>
          <Form
            form={form}
            className="space-y-4"
            onSubmit={async (values) => {
              const body: ReceiptBody = {
                purchaseOrderId: order.id,
                invoiceRef: values.invoiceRef,
                invoiceDate: values.invoiceDate || undefined,
                withholdingTaxRate: values.withholdingTaxRate ? Number(values.withholdingTaxRate) : undefined,
                withholdingTaxAmount: values.withholdingTaxAmount ? Number(values.withholdingTaxAmount) : undefined,
                stockLocationId: values.stockLocationId || undefined,
                lines: values.lines.flatMap((line, index) => {
                  if (!line.quantityReceived) return [];
                  const rejected = Number(line.quantityRejected || 0);
                  const asset = kindOf(orderLines[index]) === 'ASSET' && Number(line.quantityReceived) > rejected;
                  return [
                    {
                      purchaseOrderLineId: line.id,
                      quantityReceived: Number(line.quantityReceived),
                      quantityRejected: rejected,
                      rejectionReason: rejected > 0 ? line.rejectionReason : undefined,
                      debitNoteRef: rejected > 0 ? line.debitNoteRef || undefined : undefined,
                      unitCost: Number(line.unitCost),
                      inPacks: line.inPacks || undefined,
                      serials: asset ? splitSerials(line.serials) : undefined,
                      warrantyEnd: asset ? line.warrantyEnd || undefined : undefined,
                      locationId: asset ? line.locationId || undefined : undefined,
                    },
                  ];
                }),
              };
              const current = JSON.stringify(body);
              if (submission.current?.body !== current) submission.current = { body: current, key: crypto.randomUUID() };
              const receipt = await goodsReceiptsApi.create(body, submission.current.key);
              notify.success('Goods receipt recorded');
              if (invoice) {
                try {
                  await attachmentsApi.upload('GOODS_RECEIPT', receipt.id, invoice, 'INVOICE');
                } catch (error) {
                  notify.error(error);
                  notify.info('Upload the invoice from the receipt details.');
                }
              }
              await refresh();
              router.push(`/purchases/receipts/${receipt.id}`);
            }}
          >
            {order.vendorMissingNtn && <PurchaseWarning>The vendor has no national tax number (NTN) on record.</PurchaseWarning>}
            <div className="grid gap-3 sm:grid-cols-2">
              <TextField name="invoiceRef" label="Invoice reference" maxLength={60} required />
              <TextField name="invoiceDate" label="Invoice date" type="date" />
              <TextField name="withholdingTaxRate" label="Withholding tax rate (%)" inputMode="decimal" hint="Defaults to the vendor’s rate." />
              <TextField
                name="withholdingTaxAmount"
                label={`Withholding amount override (${order.currency})`}
                inputMode="decimal"
                hint="Leave empty to calculate withholding from the invoice net amount."
              />
              {orderLines.some((l) => kindOf(l) === 'CONSUMABLE') && (
                <SelectField name="stockLocationId" label="Stock location" options={locations.options} hint="Required when accepting consumables." />
              )}
              <Field label="Invoice file" hint="Optional PDF, PNG or JPEG.">
                {({ id, describedBy }) => (
                  <Input
                    id={id}
                    type="file"
                    accept="application/pdf,image/png,image/jpeg,.pdf,.png,.jpg,.jpeg"
                    aria-describedby={describedBy}
                    onChange={(event) => setInvoice(event.target.files?.[0] ?? null)}
                  />
                )}
              </Field>
            </div>
            <h2 className="text-sm font-semibold">Delivery lines</h2>
            <p className="text-[13px] text-fg-muted">Enter delivered quantities for the lines on this shipment. Rejected units open vendor returns and stay outstanding on the order.</p>
            {orderLines.map((line, index) => (
              <ReceiptLineFields key={line.id} line={line} index={index} control={form.control} currency={order.currency} />
            ))}
            <div className="flex flex-wrap justify-end gap-2">
              <LinkButton href={href}>Cancel</LinkButton>
              <Button type="submit" variant="primary" loading={form.formState.isSubmitting}>
                Record receipt
              </Button>
            </div>
          </Form>
        </CardBody>
      </Card>
    </>
  );
}

export function RecordReceiptScreen({ id }: { id: string }) {
  const { isLoading } = useSession();
  const allowed = useCan('purchases.receive');
  const order = useQuery({ queryKey: [PURCHASE_PATHS.orders, id], queryFn: () => purchaseOrdersApi.get(id), enabled: allowed });
  if (isLoading || order.isLoading) return <ScreenSkeleton />;
  if (!allowed) return <PurchaseWarning>You need permission to receive purchases.</PurchaseWarning>;
  if (!order.data) return <ErrorState error={order.error} onRetry={() => void order.refetch()} />;
  if (!['ISSUED', 'PARTIALLY_RECEIVED'].includes(order.data.status) || order.data.shortClosePending || !order.data.lines.some((line) => outstanding(line) > 0)) {
    return (
      <PurchaseWarning>
        This order is closed to receiving. <LinkButton href={`/purchases/orders/${id}`}>Open order</LinkButton>
      </PurchaseWarning>
    );
  }
  return <ReceiptForm order={order.data} />;
}
