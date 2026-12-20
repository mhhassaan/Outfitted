'use client';

import { useQuery } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useFieldArray, useWatch, type Control } from 'react-hook-form';
import { z } from 'zod';
import { ModelField, useLookup, VendorField } from '@/components/assets/pickers';
import { LinkButton, useDepartments } from '@/components/domain/people/shared';
import { ComboboxField, Form, SelectField, TextareaField, TextField } from '@/components/forms/form';
import { Button, Card, CardBody, ErrorState, IconButton, PageHeader } from '@/components/ui';
import { ScreenSkeleton } from '@/components/workflow/shared';
import { licensesApi } from '@/lib/api/licenses';
import { PURCHASE_PATHS, purchaseRequestsApi, type PurchaseRequest, type RequestBody } from '@/lib/api/purchases';
import { useApiForm } from '@/lib/forms';
import { useCan, useSession } from '@/lib/session';
import { nonnegativeMoney, PurchaseNav, purchaseRef, PurchaseWarning, rate, usePurchaseRefresh, wholeQuantity } from './shared';

const blankLine = { kind: 'model' as const, itemModelId: '', softwareLicenseId: '', description: '', quantity: '1', estimatedUnitCost: '', taxRate: '0' };
const lineSchema = z
  .object({
    kind: z.enum(['model', 'license']),
    itemModelId: z.string(),
    softwareLicenseId: z.string(),
    description: z.string().trim().min(1, 'Enter a description').max(200),
    quantity: wholeQuantity,
    estimatedUnitCost: nonnegativeMoney,
    taxRate: rate,
  })
  .superRefine((line, ctx) => {
    const field = line.kind === 'model' ? 'itemModelId' : 'softwareLicenseId';
    if (!line[field]) ctx.addIssue({ code: 'custom', path: [field], message: line.kind === 'model' ? 'Choose an item model' : 'Choose a software license' });
  });
const requestSchema = z.object({
  departmentId: z.string().min(1, 'Choose a department'),
  vendorId: z.string(),
  justification: z.string().trim().min(1, 'Enter your justification').max(2000),
  quoteExceptionReason: z
    .string()
    .trim()
    .refine((v) => !v || v.length >= 10, 'Enter at least 10 characters')
    .pipe(z.string().max(500)),
  lines: z.array(lineSchema).max(100),
});
type RequestForm = z.input<typeof requestSchema>;

function LicenseField({ index, selected }: { index: number; selected?: { value: string; label: string } }) {
  const lookup = useLookup(
    'purchase-licenses',
    (q) => licensesApi.list({ q, pageSize: 25, 'filter[archived]': 'false' }),
    (l) => ({ value: l.id, label: l.name }),
  );
  return <ComboboxField name={`lines.${index}.softwareLicenseId`} label="Software license" selected={selected} required placeholder="Search licenses" {...lookup} />;
}

function RequestLineFields({ index, control, record, onRemove }: { index: number; control: Control<RequestForm>; record?: PurchaseRequest; onRemove?: () => void }) {
  const line = record?.lines[index];
  const kind = useWatch({ control, name: `lines.${index}.kind` });
  return (
    <fieldset className="rounded-control border border-border p-3">
      <legend className="px-1 text-xs font-medium text-fg-muted">Line {index + 1}</legend>
      <div className="flex items-start gap-2">
        <div className="grid min-w-0 flex-1 gap-3 sm:grid-cols-2">
          <SelectField
            name={`lines.${index}.kind`}
            label="Line type"
            options={[
              { value: 'model', label: 'Item model' },
              { value: 'license', label: 'Software license' },
            ]}
          />
          {kind === 'license' ? (
            <LicenseField index={index} selected={line?.softwareLicenseId ? { value: line.softwareLicenseId, label: line.softwareLicense?.name ?? line.description } : undefined} />
          ) : (
            <ModelField
              name={`lines.${index}.itemModelId`}
              label="Item model"
              selected={line?.itemModelId ? { value: line.itemModelId, label: line.itemModel?.name ?? line.description } : undefined}
              required
            />
          )}
          <TextField name={`lines.${index}.description`} label="Description" maxLength={200} required className="sm:col-span-2" />
          <div className="grid gap-3 sm:col-span-2 sm:grid-cols-3">
            <TextField name={`lines.${index}.quantity`} label="Quantity" inputMode="numeric" required />
            <TextField name={`lines.${index}.estimatedUnitCost`} label="Estimated unit cost (PKR)" inputMode="decimal" required />
            <TextField name={`lines.${index}.taxRate`} label="Sales tax (%)" inputMode="decimal" />
          </div>
        </div>
        {onRemove && (
          <IconButton label={`Remove line ${index + 1}`} onClick={onRemove}>
            <Trash2 className="size-4" aria-hidden />
          </IconButton>
        )}
      </div>
    </fieldset>
  );
}

type Source = Pick<RequestBody, 'sourceStockLevelId' | 'requestId' | 'sourceRequestLineId' | 'sourceSoftwareLicenseId'>;

const sourceLabel = (source: Source) => (source.sourceStockLevelId ? 'Replenish low stock' : source.sourceSoftwareLicenseId ? 'Buy additional software seats' : 'Fulfil an outstanding request');

function RequestFormFields({ record, copy, source, departmentId }: { record?: PurchaseRequest; copy?: boolean; source?: Source; departmentId?: string }) {
  const router = useRouter();
  const departments = useDepartments();
  const refresh = usePurchaseRefresh();
  const editing = !!record && !copy;
  const quoteLocked = editing && !!record.selectedQuoteId;
  const form = useApiForm(requestSchema, {
    defaultValues: {
      departmentId: record?.departmentId ?? departmentId ?? '',
      vendorId: record?.vendorId ?? '',
      justification: record?.justification ?? (source ? sourceLabel(source) : ''),
      quoteExceptionReason: editing ? (record.quoteExceptionReason ?? '') : '',
      lines: source
        ? []
        : (record?.lines.map((line): RequestForm['lines'][number] => ({
            kind: line.softwareLicenseId ? 'license' : 'model',
            itemModelId: line.itemModelId ?? '',
            softwareLicenseId: line.softwareLicenseId ?? '',
            description: line.description,
            quantity: String(line.quantity),
            estimatedUnitCost: line.estimatedUnitCost,
            taxRate: line.taxRate,
          })) ?? [blankLine]),
    },
  });
  const { fields, append, remove } = useFieldArray({ control: form.control, name: 'lines' });
  const href = editing ? `/purchases/requests/${record.id}` : '/purchases/requests';
  const title = editing ? 'Edit purchase request' : 'New purchase request';

  return (
    <>
      <PageHeader
        title={title}
        breadcrumbs={[{ label: 'Purchase requests', href: '/purchases/requests' }, ...(editing ? [{ label: purchaseRef('PR', record.number), href }] : []), { label: editing ? 'Edit' : 'New' }]}
      />
      <PurchaseNav />
      <Card className="max-w-3xl">
        <CardBody>
          <Form
            form={form}
            className="space-y-4"
            successMessage={editing ? 'Draft updated' : 'Draft created'}
            onSubmit={async (values) => {
              const lines = values.lines.map((line) => ({
                itemModelId: line.kind === 'model' ? line.itemModelId : undefined,
                softwareLicenseId: line.kind === 'license' ? line.softwareLicenseId : undefined,
                description: line.description,
                quantity: Number(line.quantity),
                estimatedUnitCost: line.estimatedUnitCost,
                taxRate: line.taxRate || undefined,
              }));
              const draft = {
                justification: values.justification,
                quoteExceptionReason: values.quoteExceptionReason || null,
                ...(!quoteLocked ? { vendorId: values.vendorId || null, lines: source ? undefined : lines } : {}),
              };
              const saved = editing
                ? await purchaseRequestsApi.update(record.id, draft)
                : await purchaseRequestsApi.create({ ...draft, departmentId: values.departmentId, currency: 'PKR', ...(source ? { vendorId: values.vendorId || undefined, ...source } : {}) });
              await refresh();
              router.push(`/purchases/requests/${saved.id}${source ? '/edit' : ''}`);
            }}
          >
            <div className="grid gap-3 sm:grid-cols-2">
              {editing ? (
                <div>
                  <p className="text-xs text-fg-muted">Department</p>
                  <p className="mt-1 text-[13px]">{record.department?.name ?? '—'}</p>
                </div>
              ) : (
                <SelectField name="departmentId" label="Department" options={departments.options} required />
              )}
              {!quoteLocked && (
                <VendorField
                  name="vendorId"
                  label="Vendor"
                  selected={record?.vendor ? { value: record.vendor.id, label: record.vendor.name } : undefined}
                  hint="Optional until a purchase order is created."
                />
              )}
            </div>
            <TextareaField name="justification" label="Justification" required rows={3} maxLength={2000} />
            {!source && (
              <TextareaField
                name="quoteExceptionReason"
                label="Quote exception reason"
                rows={2}
                maxLength={500}
                hint="If the required three quotes and a selection are unavailable, explain why in at least 10 characters."
              />
            )}
            {source ? (
              <p className="text-[13px] text-fg-muted">The draft will be populated from the source. Review the quantities and prices before submitting.</p>
            ) : quoteLocked ? (
              <p className="text-[13px] text-fg-muted">The selected quote sets the vendor and pricing. Choose or remove a quote on the purchase detail to change them.</p>
            ) : (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold">Purchase lines</h2>
                  <Button disabled={fields.length >= 100} onClick={() => append(blankLine)}>
                    <Plus className="size-4" aria-hidden />
                    Add line
                  </Button>
                </div>
                {fields.map((line, index) => (
                  <RequestLineFields key={line.id} index={index} control={form.control} record={record} onRemove={fields.length > 1 ? () => remove(index) : undefined} />
                ))}
              </div>
            )}
            <div className="flex flex-wrap justify-end gap-2">
              <LinkButton href={href}>Cancel</LinkButton>
              <Button type="submit" variant="primary" loading={form.formState.isSubmitting}>
                {editing ? 'Save changes' : 'Create draft'}
              </Button>
            </div>
          </Form>
        </CardBody>
      </Card>
    </>
  );
}

export function PurchaseRequestFormScreen({ id }: { id?: string }) {
  const search = useSearchParams();
  const copyId = !id ? search.get('copy') : null;
  const lookupId = id ?? copyId;
  const source = !lookupId
    ? {
        sourceStockLevelId: search.get('sourceStockLevelId') || undefined,
        requestId: search.get('requestId') || undefined,
        sourceRequestLineId: search.get('sourceRequestLineId') || undefined,
        sourceSoftwareLicenseId: search.get('sourceSoftwareLicenseId') || undefined,
      }
    : undefined;
  const { me, isLoading } = useSession();
  const allowed = useCan('purchases.create');
  const row = useQuery({ queryKey: [PURCHASE_PATHS.requests, lookupId], queryFn: () => purchaseRequestsApi.get(lookupId!), enabled: !!lookupId && allowed });
  if (isLoading || (lookupId && row.isLoading)) return <ScreenSkeleton />;
  if (!allowed) return <PurchaseWarning>You need permission to create purchases.</PurchaseWarning>;
  if (row.isError) return <ErrorState error={row.error} onRetry={() => void row.refetch()} />;
  if (id && row.data?.status !== 'DRAFT')
    return (
      <PurchaseWarning>
        Only draft purchase requests can be edited. <LinkButton href={`/purchases/requests/${id}`}>Open purchase request</LinkButton>
      </PurchaseWarning>
    );
  return (
    <RequestFormFields
      key={lookupId ?? 'new'}
      record={row.data}
      copy={!!copyId}
      source={Object.values(source ?? {}).some(Boolean) ? source : undefined}
      departmentId={search.get('departmentId') ?? me?.user.departmentId ?? undefined}
    />
  );
}
