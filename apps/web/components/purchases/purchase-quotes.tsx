'use client';

import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { z } from 'zod';
import { VendorField } from '@/components/assets/pickers';
import { Form, SwitchField, TextareaField, TextField } from '@/components/forms/form';
import { Button, DateText, Dialog, Field, IconButton, Input, Money, ReasonDialog, StatusBadge } from '@/components/ui';
import { notify } from '@/components/ui/toaster';
import { purchaseRequestsApi, type PurchaseQuote, type PurchaseRequest } from '@/lib/api/purchases';
import { useApiForm } from '@/lib/forms';
import { DownloadAttachment, LineTable, optionalDate, positiveMoney, PurchaseCard, rate } from './shared';

const quoteFields = z.object({
  vendorId: z.string().min(1, 'Choose a vendor'),
  quoteRef: z.string().trim().min(1, 'Enter a quote reference').max(60),
  amount: positiveMoney,
  validUntil: optionalDate,
});

function UploadQuote({ row, close, refresh }: { row: PurchaseRequest; close: () => void; refresh: () => Promise<void> }) {
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string>();
  const form = useApiForm(quoteFields, { defaultValues: { vendorId: '', quoteRef: '', amount: '', validUntil: '' } });
  return (
    <Dialog open onOpenChange={(open) => !open && !form.formState.isSubmitting && close()} title="Add vendor quote" description="Upload a PDF, PNG or JPEG from the vendor.">
      <Form
        form={form}
        guardUnsaved={false}
        className="space-y-3"
        successMessage="Quote attached"
        onSubmit={async (values) => {
          if (!file) {
            setError('Choose a quote file');
            return;
          }
          await purchaseRequestsApi.uploadQuote(row.id, file, { ...values, currency: row.currency, validUntil: values.validUntil || undefined });
          await refresh();
          close();
        }}
      >
        <VendorField name="vendorId" label="Vendor" required />
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField name="quoteRef" label="Quote reference" maxLength={60} required />
          <TextField name="amount" label={`Gross amount (${row.currency})`} inputMode="decimal" required />
        </div>
        <TextField name="validUntil" label="Valid until" type="date" />
        <Field label="Quote file" required error={error}>
          {({ id, invalid, describedBy }) => (
            <Input
              id={id}
              aria-describedby={describedBy}
              aria-invalid={invalid || undefined}
              type="file"
              accept="application/pdf,image/png,image/jpeg,.pdf,.png,.jpg,.jpeg"
              onChange={(e) => {
                setFile(e.target.files?.[0] ?? null);
                setError(undefined);
              }}
            />
          )}
        </Field>
        <div className="flex justify-end gap-2">
          <Button onClick={close} disabled={form.formState.isSubmitting}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" loading={form.formState.isSubmitting}>
            Attach quote
          </Button>
        </div>
      </Form>
    </Dialog>
  );
}

function SelectQuote({ row, quote, close, refresh }: { row: PurchaseRequest; quote: PurchaseQuote; close: () => void; refresh: () => Promise<void> }) {
  const reasonRequired = row.quotes.some((other) => other.currency === quote.currency && Number(other.amount) < Number(quote.amount));
  const schema = z
    .object({
      reason: z
        .string()
        .trim()
        .max(500)
        .refine((v) => (!v && !reasonRequired) || v.length >= 10, 'Enter at least 10 characters'),
      explicitPrices: z.boolean(),
      lines: z.array(z.object({ id: z.string(), unitPrice: z.string(), taxRate: rate })),
    })
    .superRefine((values, ctx) => {
      if (!values.explicitPrices) return;
      values.lines.forEach((line, index) => {
        const valid = positiveMoney.safeParse(line.unitPrice);
        if (!valid.success) ctx.addIssue({ code: 'custom', path: ['lines', index, 'unitPrice'], message: valid.error.issues[0].message });
      });
    });
  const form = useApiForm(schema, {
    defaultValues: { reason: '', explicitPrices: false, lines: row.lines.map((line) => ({ id: line.id, unitPrice: line.estimatedUnitCost, taxRate: line.taxRate })) },
  });
  const explicitPrices = form.watch('explicitPrices');
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && !form.formState.isSubmitting && close()}
      title={`Select quote ${quote.quoteRef}`}
      description="The quote sets the vendor and gross total for the purchase request."
      className="max-h-[calc(100dvh-2rem)] max-w-xl overflow-y-auto"
    >
      <Form
        form={form}
        guardUnsaved={false}
        className="space-y-3"
        successMessage="Quote selected"
        onSubmit={async (values) => {
          await purchaseRequestsApi.selectQuote(row.id, quote.id, {
            reason: values.reason || undefined,
            lines: values.explicitPrices ? values.lines.map((line) => ({ ...line, taxRate: line.taxRate || undefined })) : undefined,
          });
          await refresh();
          close();
        }}
      >
        <p className="text-sm">
          <Money value={quote.amount} currency={quote.currency} className="font-semibold" />
        </p>
        <TextareaField
          name="reason"
          label={reasonRequired ? 'Reason for choosing this quote' : 'Selection note'}
          rows={2}
          maxLength={500}
          required={reasonRequired}
          hint={reasonRequired ? 'A lower quote is available. Enter at least 10 characters.' : undefined}
        />
        <SwitchField name="explicitPrices" label="Enter agreed prices by line" hint="Use this when the quote lists individual prices. The gross total must match the quote." />
        {explicitPrices &&
          row.lines.map((line, i) => (
            <fieldset key={line.id} className="grid gap-2 rounded-control border border-border p-2 sm:grid-cols-2">
              <legend className="px-1 text-xs">{line.description}</legend>
              <TextField name={`lines.${i}.unitPrice`} label={`Unit price (${quote.currency})`} inputMode="decimal" required />
              <TextField name={`lines.${i}.taxRate`} label="Sales tax (%)" inputMode="decimal" />
            </fieldset>
          ))}
        <div className="flex justify-end gap-2">
          <Button onClick={close} disabled={form.formState.isSubmitting}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" loading={form.formState.isSubmitting}>
            Select quote
          </Button>
        </div>
      </Form>
    </Dialog>
  );
}

export function PurchaseQuotes({ row, canEdit, refresh }: { row: PurchaseRequest; canEdit: boolean; refresh: () => Promise<void> }) {
  const [dialog, setDialog] = useState<{ kind: 'add' } | { kind: 'select' | 'remove'; quote: PurchaseQuote } | null>(null);
  const [busy, setBusy] = useState(false);
  const quotes = row.quotes ?? [];
  return (
    <PurchaseCard
      title="Vendor quotes"
      actions={
        canEdit && quotes.length < 3 ? (
          <Button size="sm" onClick={() => setDialog({ kind: 'add' })}>
            <Plus className="size-3.5" aria-hidden />
            Add quote
          </Button>
        ) : undefined
      }
    >
      {!quotes.length && <p className="text-[13px] text-fg-muted">No quotes attached.</p>}
      {!!quotes.length && (
        <LineTable label="Vendor quotes" headers={['Quote', 'Vendor', 'Gross amount', 'Valid until', 'Actions']}>
          {quotes.map((quote) => {
            const selected = row.selectedQuoteId === quote.id || quote.isSelected || quote.selected;
            return (
              <tr key={quote.id}>
                <td className="min-w-28">
                  <span className="font-medium">{quote.quoteRef}</span>
                  {selected && (
                    <div className="mt-1">
                      <StatusBadge value="SELECTED" />
                    </div>
                  )}
                  {quote.note && <p className="mt-1 max-w-48 break-words text-xs text-fg-muted">{quote.note}</p>}
                </td>
                <td>{quote.vendor?.name ?? '—'}</td>
                <td>
                  <Money value={quote.amount} currency={quote.currency} />
                </td>
                <td>
                  <DateText value={quote.validUntil} />
                </td>
                <td>
                  <div className="flex flex-wrap gap-1">
                    {quote.attachmentId && <DownloadAttachment id={quote.attachmentId} name={quote.attachment?.name ?? quote.attachment?.origName ?? quote.quoteRef} label="Quote file" />}
                    {canEdit && !selected && (
                      <Button size="sm" onClick={() => setDialog({ kind: 'select', quote })}>
                        Select
                      </Button>
                    )}
                    {canEdit && (
                      <IconButton size="sm" label={`Remove quote ${quote.quoteRef}`} onClick={() => setDialog({ kind: 'remove', quote })}>
                        <Trash2 className="size-3.5" aria-hidden />
                      </IconButton>
                    )}
                  </div>
                </td>
              </tr>
            );
          })}
        </LineTable>
      )}
      {row.quoteExceptionReason && (
        <div>
          <h3 className="text-xs font-medium text-fg-muted">Quote exception</h3>
          <p className="mt-1 whitespace-pre-wrap break-words text-[13px]">{row.quoteExceptionReason}</p>
        </div>
      )}
      {dialog?.kind === 'add' && <UploadQuote row={row} close={() => setDialog(null)} refresh={refresh} />}
      {dialog?.kind === 'select' && <SelectQuote row={row} quote={dialog.quote} close={() => setDialog(null)} refresh={refresh} />}
      <ReasonDialog
        open={dialog?.kind === 'remove'}
        onOpenChange={(open) => !open && !busy && setDialog(null)}
        title="Remove this vendor quote?"
        confirmLabel="Remove quote"
        loading={busy}
        onConfirm={async (reason) => {
          if (dialog?.kind !== 'remove') return;
          setBusy(true);
          try {
            await purchaseRequestsApi.removeQuote(row.id, dialog.quote.id, reason);
            await refresh();
            setDialog(null);
            notify.success('Quote removed');
          } catch (e) {
            notify.error(e);
          } finally {
            setBusy(false);
          }
        }}
      />
    </PurchaseCard>
  );
}
