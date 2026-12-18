'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import type { FieldValues, UseFormReturn } from 'react-hook-form';
import { useWatch } from 'react-hook-form';
import { z } from 'zod';
import { CheckboxField, Form, SelectField, TextField, TextareaField } from '@/components/forms/form';
import { Button, Card, CardBody, CardHeader, CardTitle, notify } from '@/components/ui';
import { ApiError } from '@/lib/api/errors';
import { ASSET_CONDITIONS, assetsApi, lookupsApi, type Asset, type CreateAssetInput, type UpdateAssetInput } from '@/lib/api/assets';
import { useApiForm } from '@/lib/forms';
import { useCan } from '@/lib/session';
import { CustomFieldsBlock, customFieldDefaults, customFieldsPayload, useCustomFieldDefs } from './custom-fields';
import { optionsOf } from './dialog-form';
import { LocationField, ModelField, VendorField, modelOption } from './pickers';
import { DATE_RE, MONEY_RE, SERIAL_RE, optionalDate, optionalMoney, optionalText, todayIso } from './schema-parts';

/** Mirrors CreateAssetBody and UpdateAssetBody (apps/api/src/assets/assets.dto.ts). */
const schema = z
  .object({
    itemModelId: z.string().min(1, 'Choose an item model'),
    serial: z.string().regex(SERIAL_RE, 'Letters, digits, hyphen and slash only, up to 80 characters').or(z.literal('')).optional(),
    status: z.enum(['ORDERED', 'IN_STOCK']),
    condition: z.enum(ASSET_CONDITIONS),
    locationId: z.string().min(1, 'Choose a location'),
    purchaseDate: optionalDate,
    purchaseCost: optionalMoney,
    currency: z.string().regex(/^[A-Z]{3}$/, 'Three capital letters, for example PKR'),
    taxAmount: optionalMoney,
    vendorId: z.string().optional(),
    invoiceRef: optionalText(60),
    warrantyEnd: optionalDate,
    inServiceDate: optionalDate,
    salvageValue: optionalMoney,
    usefulLifeMonthsOverride: z
      .string()
      .regex(/^\d{1,3}$/, 'Whole months, 1 to 600')
      .refine((v) => Number(v) >= 1 && Number(v) <= 600, 'Whole months, 1 to 600')
      .or(z.literal(''))
      .optional(),
    isLoanPool: z.boolean().optional(),
    notes: optionalText(2000),
    reason: optionalText(1000),
    customFields: z.record(z.string(), z.unknown()).optional(),
  })
  .superRefine((v, ctx) => {
    const bad = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message });
    if (v.purchaseDate && DATE_RE.test(v.purchaseDate) && v.purchaseDate > todayIso()) bad('purchaseDate', 'The purchase date cannot be in the future');
    if (v.warrantyEnd && v.purchaseDate && v.warrantyEnd < v.purchaseDate) bad('warrantyEnd', 'Warranty end must be on or after the purchase date');
    if (v.inServiceDate && v.purchaseDate && v.inServiceDate < v.purchaseDate) bad('inServiceDate', 'In-service date must be on or after the purchase date');
    if (v.inServiceDate && v.status === 'ORDERED') bad('inServiceDate', 'An ordered asset is not in service yet');
    if (v.salvageValue && v.purchaseCost && MONEY_RE.test(v.salvageValue) && MONEY_RE.test(v.purchaseCost) && Number(v.salvageValue) > Number(v.purchaseCost))
      bad('salvageValue', 'Salvage value cannot be above the purchase cost');
  });

type Values = z.input<typeof schema>;

const statusOptions = [
  { value: 'IN_STOCK', label: 'In stock' },
  { value: 'ORDERED', label: 'Ordered (not received yet)' },
];

function defaults(a?: Asset): Values {
  return {
    itemModelId: a?.itemModel.id ?? '',
    serial: a?.serial ?? '',
    status: 'IN_STOCK',
    condition: a?.condition ?? 'NEW',
    locationId: a?.location?.id ?? '',
    purchaseDate: a?.purchaseDate ?? '',
    purchaseCost: a?.purchaseCost ?? '',
    currency: a?.currency ?? 'PKR',
    taxAmount: a?.taxAmount ?? '',
    vendorId: a?.vendor?.id ?? '',
    invoiceRef: a?.invoiceRef ?? '',
    warrantyEnd: a?.warrantyEnd ?? '',
    inServiceDate: a?.inServiceDate ?? '',
    salvageValue: a?.salvageValue ?? '',
    usefulLifeMonthsOverride: a?.usefulLifeMonthsOverride ? String(a.usefulLifeMonthsOverride) : '',
    isLoanPool: a?.isLoanPool ?? false,
    notes: a?.notes ?? '',
    reason: '',
    customFields: {},
  };
}

/** Tag preview (read-only): the prefix of the category and the next number when settings.read lets us see it. */
function TagPreview({ categoryId }: { categoryId?: string }) {
  const canSeq = useCan(['settings.read', 'settings.manage']);
  const cats = useQuery({ queryKey: ['lookup', 'categories'], queryFn: lookupsApi.categories, staleTime: 5 * 60_000 });
  const seqs = useQuery({ queryKey: ['lookup', 'tag-sequences'], queryFn: lookupsApi.tagSequences, staleTime: 30_000, retry: false, enabled: canSeq });
  const cat = cats.data?.items.find((c) => c.id === categoryId);
  const prefix = cat?.tagPrefix;
  const next = prefix ? seqs.data?.find((s) => s.prefix.toUpperCase() === prefix.toUpperCase())?.nextValue : undefined;
  const text = !categoryId ? 'Choose an item model' : prefix ? `OFT-${prefix}-${next ? next.padStart(5, '0') : '#####'}` : '—';
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-[13px] font-medium">Asset tag</span>
      <div className="flex h-8 items-center rounded-control border border-dashed border-border-strong bg-surface-2 px-2.5 font-mono text-[13px] text-fg-muted" aria-live="polite">
        {text}
      </div>
      <p className="text-xs text-fg-subtle">Issued when you save. The tag never changes.</p>
    </div>
  );
}

export function AssetForm({ mode, asset }: { mode: 'create' | 'edit'; asset?: Asset }) {
  const router = useRouter();
  const qc = useQueryClient();
  const canCost = useCan(['assets.cost.read', 'reports.finance']);
  const canPool = useCan('loans.manage');
  const showCost = mode === 'create' || canCost;
  const form = useApiForm(schema, { defaultValues: defaults(asset) });
  const [dupe, setDupe] = useState<{ tag: string; id: string | null } | null>(null);
  const [stale, setStale] = useState(false);

  const modelId = useWatch({ control: form.control, name: 'itemModelId' });
  const model = useQuery({ queryKey: ['lookup', 'model', modelId], queryFn: () => lookupsApi.model(modelId as string), enabled: !!modelId, staleTime: 60_000 });
  const categoryId = model.data?.categoryId ?? asset?.itemModel.categoryId;
  const defs = useCustomFieldDefs(categoryId);
  const customReady = defs.data !== undefined;

  // Values of the custom fields follow the category: set them once the definitions arrive.
  useEffect(() => {
    if (defs.data) form.setValue('customFields', customFieldDefaults(defs.data, asset?.customFields), { shouldDirty: false });
  }, [defs.data]);

  const watch = useWatch({ control: form.control });
  const reasonNeeded =
    mode === 'edit' &&
    !!asset &&
    (watch.condition !== asset.condition ||
      !!watch.isLoanPool !== asset.isLoanPool ||
      (watch.usefulLifeMonthsOverride ?? '') !== (asset.usefulLifeMonthsOverride ? String(asset.usefulLifeMonthsOverride) : '') ||
      (canCost && ((watch.purchaseCost ?? '') !== (asset.purchaseCost ?? '') || (watch.taxAmount ?? '') !== (asset.taxAmount ?? '') || (watch.salvageValue ?? '') !== (asset.salvageValue ?? ''))));

  const submit = async (v: z.output<typeof schema>) => {
    setDupe(null);
    setStale(false);
    const f = form as unknown as UseFormReturn<FieldValues>;
    const cf = defs.data ? customFieldsPayload(defs.data, v.customFields as Record<string, unknown>, f, mode === 'edit' ? asset?.customFields : undefined) : {};
    if (cf === null) throw new Error('Fix the custom fields');
    if (model.data?.isSerialised && !v.serial && mode === 'create') {
      form.setError('serial', { type: 'required', message: 'A serial is required for this item model' });
      throw new Error('Serial is required');
    }
    try {
      if (mode === 'create') {
        const body: CreateAssetInput = {
          itemModelId: v.itemModelId,
          status: v.status,
          condition: v.condition,
          locationId: v.locationId,
          currency: v.currency,
          ...(v.serial ? { serial: v.serial } : {}),
          ...(v.purchaseDate ? { purchaseDate: v.purchaseDate } : {}),
          ...(v.purchaseCost ? { purchaseCost: v.purchaseCost } : {}),
          ...(v.taxAmount ? { taxAmount: v.taxAmount } : {}),
          ...(v.vendorId ? { vendorId: v.vendorId } : {}),
          ...(v.invoiceRef ? { invoiceRef: v.invoiceRef } : {}),
          ...(v.warrantyEnd ? { warrantyEnd: v.warrantyEnd } : {}),
          ...(v.inServiceDate ? { inServiceDate: v.inServiceDate } : {}),
          ...(v.salvageValue ? { salvageValue: v.salvageValue } : {}),
          ...(v.usefulLifeMonthsOverride ? { usefulLifeMonthsOverride: Number(v.usefulLifeMonthsOverride) } : {}),
          ...(v.isLoanPool ? { isLoanPool: true } : {}),
          ...(v.notes ? { notes: v.notes } : {}),
          ...(Object.keys(cf).length ? { customFields: cf } : {}),
        };
        const created = await assetsApi.create(body);
        notify.success(`${created.tag} registered`);
        await qc.invalidateQueries({ queryKey: ['assets'] });
        router.push(`/assets/${created.id}`);
      } else if (asset) {
        const a = asset;
        const body: UpdateAssetInput = {};
        const set = <K extends keyof UpdateAssetInput>(k: K, next: UpdateAssetInput[K], prev: unknown) => {
          if ((next ?? null) !== (prev ?? null)) body[k] = next;
        };
        set('serial', v.serial || null, a.serial);
        set('condition', v.condition, a.condition);
        set('purchaseDate', v.purchaseDate || null, a.purchaseDate);
        set('vendorId', v.vendorId || null, a.vendor?.id);
        set('invoiceRef', v.invoiceRef || null, a.invoiceRef);
        set('warrantyEnd', v.warrantyEnd || null, a.warrantyEnd);
        set('inServiceDate', v.inServiceDate || null, a.inServiceDate);
        set('notes', v.notes || null, a.notes);
        set('usefulLifeMonthsOverride', v.usefulLifeMonthsOverride ? Number(v.usefulLifeMonthsOverride) : null, a.usefulLifeMonthsOverride);
        if (canCost) {
          if (v.purchaseCost && v.purchaseCost !== a.purchaseCost) body.purchaseCost = v.purchaseCost;
          if (v.taxAmount && v.taxAmount !== a.taxAmount) body.taxAmount = v.taxAmount;
          if (v.salvageValue && v.salvageValue !== a.salvageValue) body.salvageValue = v.salvageValue;
          if (v.currency !== a.currency) body.currency = v.currency;
        }
        if (canPool && !!v.isLoanPool !== a.isLoanPool) body.isLoanPool = !!v.isLoanPool;
        if (Object.keys(cf).length && JSON.stringify(cf) !== JSON.stringify(a.customFields)) {
          const changed = Object.fromEntries(Object.entries(cf).filter(([k, val]) => JSON.stringify(val) !== JSON.stringify(a.customFields[k])));
          if (Object.keys(changed).length) body.customFields = changed;
        }
        if (Object.keys(body).length === 0) {
          notify.info('Nothing changed');
          router.push(`/assets/${a.id}`);
          return;
        }
        if (reasonNeeded || v.reason) {
          if ((v.reason ?? '').trim().length < 10) {
            form.setError('reason', { type: 'required', message: 'Give a reason of at least 10 characters' });
            throw new Error('Reason is required');
          }
          body.reason = v.reason?.trim();
        }
        await assetsApi.update(a.id, body, a.version);
        notify.success(`${a.tag} saved`);
        await qc.invalidateQueries({ queryKey: ['assets'] });
        router.push(`/assets/${a.id}`);
      }
    } catch (e) {
      if (e instanceof ApiError && e.code === 'CONFLICT') {
        if (e.details.field === 'serial' && e.details.existingTag) {
          const t = String(e.details.existingTag);
          setDupe({ tag: t, id: typeof e.details.existingAssetId === 'string' ? e.details.existingAssetId : null });
          form.setError('serial', { type: 'server', message: `This serial already exists on ${t}` });
          return;
        }
        if (e.details.currentVersion !== undefined) setStale(true);
      }
      throw e;
    }
  };

  return (
    <Form form={form as unknown as UseFormReturn<FieldValues>} onSubmit={(v) => submit(v as z.output<typeof schema>)} className="flex max-w-4xl flex-col gap-4">
      {stale && (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-control border border-warning-border bg-warning-bg p-3 text-[13px] text-warning-fg">
          Someone else changed this asset while you were editing.
          <Button size="sm" onClick={() => window.location.reload()}>
            Reload the current values
          </Button>
        </div>
      )}
      <Card>
        <CardHeader>
          <CardTitle>What it is</CardTitle>
        </CardHeader>
        <CardBody className="grid gap-3 sm:grid-cols-2">
          {mode === 'create' ? (
            <ModelField
              name="itemModelId"
              label="Item model"
              required
              selected={asset ? modelOption({ ...asset.itemModel, categoryKind: 'ASSET', isLoanPoolModel: false }) : undefined}
              className="sm:col-span-2"
            />
          ) : (
            <div className="sm:col-span-2">
              <p className="text-[13px] font-medium">Item model</p>
              <p className="text-[13px]">
                {asset?.itemModel.manufacturer} {asset?.itemModel.name} <span className="text-fg-muted">({asset?.itemModel.categoryName})</span>
              </p>
            </div>
          )}
          <TagPreview categoryId={categoryId} />
          <div className="flex flex-col gap-1">
            <TextField
              name="serial"
              label="Serial"
              required={!!model.data?.isSerialised}
              maxLength={80}
              hint={model.data?.isSerialised ? 'Required for this item model.' : 'Letters, digits, hyphen and slash.'}
            />
            {dupe && (
              <p role="alert" className="text-xs text-danger-fg">
                That serial belongs to{' '}
                {dupe.id ? (
                  <Link href={`/assets/${dupe.id}`} className="font-mono underline">
                    {dupe.tag}
                  </Link>
                ) : (
                  <span className="font-mono">{dupe.tag}</span>
                )}
                . Open it instead of registering it twice.
              </p>
            )}
          </div>
          {mode === 'create' && <SelectField name="status" label="Status" options={statusOptions} required />}
          <SelectField name="condition" label="Condition" options={optionsOf(ASSET_CONDITIONS)} required />
          {mode === 'create' && <LocationField name="locationId" label="Location" required hint="Where the asset physically is." />}
        </CardBody>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Purchase and warranty</CardTitle>
        </CardHeader>
        <CardBody className="grid gap-3 sm:grid-cols-2">
          <TextField name="purchaseDate" type="date" label="Purchase date" hint="Not in the future." />
          <VendorField name="vendorId" label="Vendor" selected={asset?.vendor ? { value: asset.vendor.id, label: asset.vendor.name } : undefined} />
          {showCost ? (
            <>
              <TextField name="purchaseCost" label="Purchase cost" inputMode="decimal" hint="For example 125000.00" />
              <TextField name="currency" label="Currency" maxLength={3} />
              <TextField name="taxAmount" label="Tax amount" inputMode="decimal" />
              <TextField name="salvageValue" label="Salvage value" inputMode="decimal" hint="Defaults from the category when empty." />
            </>
          ) : (
            <p className="text-[13px] text-fg-muted sm:col-span-2">Cost, tax and salvage value are restricted to people with cost access.</p>
          )}
          <TextField name="invoiceRef" label="Invoice reference" maxLength={60} />
          <TextField name="warrantyEnd" type="date" label="Warranty end" hint="On or after the purchase date." />
          <TextField name="inServiceDate" type="date" label="In-service date" hint="Set at the first assignment when empty." />
          <TextField name="usefulLifeMonthsOverride" label="Useful life override (months)" inputMode="numeric" hint="Leave empty to use the category life." />
        </CardBody>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Custom fields</CardTitle>
        </CardHeader>
        <CardBody>
          {!categoryId ? (
            <p className="text-[13px] text-fg-muted">Choose an item model to see the fields of its category.</p>
          ) : (
            <CustomFieldsBlock defs={defs.data} loading={!customReady && defs.isPending} />
          )}
        </CardBody>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Notes</CardTitle>
        </CardHeader>
        <CardBody className="flex flex-col gap-3">
          <TextareaField name="notes" label="Notes" rows={3} maxLength={2000} />
          {(mode === 'create' ? canPool : canPool) && <CheckboxField name="isLoanPool" label="Shared loan pool asset" hint="Loaned out, never assigned. Only for eligible categories." />}
          {reasonNeeded && (
            <TextareaField
              name="reason"
              label="Reason for the change"
              required
              rows={2}
              maxLength={1000}
              hint="At least 10 characters. Needed when the condition, cost, loan pool flag or useful life changes."
            />
          )}
        </CardBody>
      </Card>

      <div className="sticky bottom-0 -mx-1 flex items-center gap-2 border-t border-border bg-bg/90 px-1 py-3 backdrop-blur">
        <Button type="submit" variant="primary" loading={form.formState.isSubmitting}>
          {mode === 'create' ? 'Register asset' : 'Save changes'}
        </Button>
        <Button onClick={() => router.back()} disabled={form.formState.isSubmitting}>
          Cancel
        </Button>
      </div>
    </Form>
  );
}
