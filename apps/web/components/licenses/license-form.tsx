'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useWatch } from 'react-hook-form';
import { z } from 'zod';
import { CheckboxField, Form, SelectField, TextField, TextareaField } from '@/components/forms/form';
import { UserField, VendorField } from '@/components/assets/pickers';
import { optionalText, reason, DATE_RE } from '@/components/assets/schema-parts';
import { optionsOf } from '@/components/assets/dialog-form';
import { CustomFieldsBlock, useEffectiveFields, validateCustomFields } from '@/components/domain';
import { Button, Card, CardBody, CardHeader, CardTitle, notify } from '@/components/ui';
import { BILLING_CYCLES, LICENSE_TYPES, licensesApi, lookups, type License, type LicenseInput } from '@/lib/api/licenses';
import { settingsApi } from '@/lib/api/admin';
import { departmentsApi } from '@/lib/api/master';
import { useApiForm } from '@/lib/forms';
import { useCan } from '@/lib/session';
import { sentenceCase } from '@/lib/utils';

const money = z.string().regex(/^\d{1,12}(\.\d{1,2})?$/, 'Digits with up to two decimals, for example 100.00');
/** Mirrors CreateLicenseBody and UpdateLicenseBody (apps/api/src/licenses/licenses.dto.ts). */
const schema = z
  .object({
    name: z.string().trim().min(1, 'Enter a name').max(120),
    categoryId: z.string().min(1, 'Choose a category'),
    vendorId: z.string().optional(),
    licenseType: z.enum(LICENSE_TYPES),
    seatsBought: z.string().regex(/^\d{1,6}$/, 'Whole seats, 0 or more'),
    costPerSeat: money,
    currency: z.enum(['PKR', 'USD']),
    exchangeRateToPkr: z
      .string()
      .regex(/^\d{1,6}(\.\d{1,6})?$/, 'Digits with up to six decimals')
      .or(z.literal(''))
      .optional(),
    billingCycle: z.enum(BILLING_CYCLES),
    startDate: z.string().regex(DATE_RE, 'Use a date'),
    renewalDate: z.string().regex(DATE_RE, 'Use a date').or(z.literal('')).optional(),
    autoRenew: z.boolean().optional(),
    ownerId: z.string().optional(),
    costDepartmentId: z.string().optional(),
    adminAccount: optionalText(150),
    notes: optionalText(2000),
    reason: z.union([reason(), z.literal('')]).optional(),
  })
  .superRefine((v, ctx) => {
    if (v.billingCycle !== 'ONE_TIME' && !v.renewalDate) ctx.addIssue({ code: 'custom', path: ['renewalDate'], message: 'Enter the renewal date' });
    if (v.renewalDate && v.renewalDate < v.startDate) ctx.addIssue({ code: 'custom', path: ['renewalDate'], message: 'The renewal date cannot be before the start date' });
  });
type Values = z.input<typeof schema>;

function defaults(l?: License, rate?: string): Values {
  return {
    name: l?.name ?? '',
    categoryId: l?.category.id ?? '',
    vendorId: l?.vendor?.id ?? '',
    licenseType: l?.licenseType ?? 'PER_SEAT',
    seatsBought: String(l?.seatsBought ?? 1),
    costPerSeat: l?.costPerSeat ?? '0.00',
    currency: l?.currency ?? 'PKR',
    exchangeRateToPkr: l ? (l.currency === 'USD' ? (l.exchangeRateToPkr ?? '') : '') : (rate ?? ''),
    billingCycle: l?.billingCycle ?? 'YEARLY',
    startDate: l?.startDate ?? new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Karachi' }),
    renewalDate: l?.renewalDate ?? '',
    autoRenew: l?.autoRenew ?? true,
    ownerId: l?.owner?.id ?? '',
    costDepartmentId: l?.costDepartment?.id ?? '',
    adminAccount: l?.adminAccount ?? '',
    notes: l?.notes ?? '',
    reason: '',
  };
}

/** SCR-34: new license and edit. The USD rate starts from Setting fx.usdToPkr and can be overridden (FR-LIC-027). */
export function LicenseForm({ mode, license }: { mode: 'create' | 'edit'; license?: License }) {
  const router = useRouter();
  const qc = useQueryClient();
  const canCost = useCan(['licenses.manage', 'licenses.renew', 'reports.finance', 'assets.cost.read']);
  const showCost = mode === 'create' || canCost;
  const canSettings = useCan('settings.read');
  const cats = useQuery({ queryKey: ['lookup', 'categories', 'LICENSE'], queryFn: lookups.categories, staleTime: 5 * 60_000 });
  const depts = useQuery({ queryKey: ['lookup', 'departments'], queryFn: departmentsApi.all, staleTime: 5 * 60_000 });
  const fx = useQuery({
    queryKey: ['settings', 'fx.usdToPkr'],
    queryFn: () => settingsApi.list().then((r) => String(r.items.find((s) => s.key === 'fx.usdToPkr')?.value ?? '')),
    staleTime: 60_000,
    retry: false,
    enabled: canSettings,
  });
  const form = useApiForm(schema, { defaultValues: defaults(license, fx.data) });
  const [custom, setCustom] = useState<Record<string, unknown>>(license?.customFields ?? {});
  const [customErrors, setCustomErrors] = useState<Record<string, string>>({});
  const w = useWatch({ control: form.control });
  const defs = useEffectiveFields(w.categoryId, 'LICENSE').data ?? [];
  const usd = w.currency === 'USD';
  const needReason =
    mode === 'edit' &&
    !!license &&
    (w.seatsBought !== String(license.seatsBought) || w.costPerSeat !== license.costPerSeat || w.currency !== license.currency || (usd && w.exchangeRateToPkr !== license.exchangeRateToPkr));

  const submit = async (v: z.output<typeof schema>) => {
    const errs = validateCustomFields(defs, custom);
    setCustomErrors(errs);
    if (Object.keys(errs).length) throw new Error('Fix the custom fields');
    if (needReason && !v.reason) {
      form.setError('reason', { type: 'required', message: 'Give a reason of at least 10 characters for this change' });
      throw new Error('Reason required');
    }
    const body: LicenseInput = {
      name: v.name,
      categoryId: v.categoryId,
      licenseType: v.licenseType,
      seatsBought: Number(v.seatsBought),
      costPerSeat: v.costPerSeat,
      currency: v.currency,
      billingCycle: v.billingCycle,
      startDate: v.startDate,
      autoRenew: !!v.autoRenew,
      ...(v.currency === 'USD' && v.exchangeRateToPkr ? { exchangeRateToPkr: v.exchangeRateToPkr } : {}),
      ...(v.renewalDate ? { renewalDate: v.renewalDate } : mode === 'edit' ? { renewalDate: null } : {}),
      ...(v.vendorId ? { vendorId: v.vendorId } : mode === 'edit' ? { vendorId: null } : {}),
      ...(v.ownerId ? { ownerId: v.ownerId } : mode === 'edit' ? { ownerId: null } : {}),
      ...(v.costDepartmentId ? { costDepartmentId: v.costDepartmentId } : mode === 'edit' ? { costDepartmentId: null } : {}),
      ...(v.adminAccount ? { adminAccount: v.adminAccount } : mode === 'edit' ? { adminAccount: null } : {}),
      ...(v.notes ? { notes: v.notes } : mode === 'edit' ? { notes: null } : {}),
      customFields: custom,
      ...(v.reason ? { reason: v.reason } : {}),
    };
    if (mode === 'edit' && license && !showCost) {
      delete (body as Partial<LicenseInput>).costPerSeat;
      delete (body as Partial<LicenseInput>).currency;
    }
    const saved = mode === 'create' ? await licensesApi.create(body) : await licensesApi.update(license!.id, body);
    notify.success(mode === 'create' ? `${saved.name} added` : 'License saved');
    await qc.invalidateQueries({ queryKey: ['licenses'] });
    router.push(`/licenses/${saved.id}`);
  };

  return (
    <Form form={form} onSubmit={(v) => submit(v as z.output<typeof schema>)} className="flex max-w-4xl flex-col gap-4">
      <Card>
        <CardHeader>
          <CardTitle>License</CardTitle>
        </CardHeader>
        <CardBody className="grid gap-3 sm:grid-cols-2">
          <TextField name="name" label="Name" required maxLength={120} />
          <SelectField name="categoryId" label="Category" required placeholder="Choose" options={(cats.data?.items ?? []).map((c) => ({ value: c.id, label: c.name }))} />
          <VendorField name="vendorId" label="Vendor" selected={license?.vendor ? { value: license.vendor.id, label: license.vendor.name } : undefined} />
          <SelectField name="licenseType" label="Type" required options={optionsOf(LICENSE_TYPES)} />
          <TextField name="seatsBought" label="Seats bought" required inputMode="numeric" hint={license ? `${license.seatsAssigned} assigned` : undefined} />
          <TextField name="adminAccount" label="Admin account" maxLength={150} hint="A label such as it-admin@company.com. Never a password or key." />
        </CardBody>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Cost and renewal</CardTitle>
        </CardHeader>
        <CardBody className="grid gap-3 sm:grid-cols-2">
          {showCost && (
            <>
              <TextField name="costPerSeat" label={w.licenseType === 'USAGE_BASED' ? 'Monthly usage amount' : 'Cost per seat'} required inputMode="decimal" />
              <SelectField
                name="currency"
                label="Currency"
                required
                options={[
                  { value: 'PKR', label: 'PKR' },
                  { value: 'USD', label: 'USD' },
                ]}
              />
              {usd && (
                <TextField
                  name="exchangeRateToPkr"
                  label="USD to PKR rate"
                  inputMode="decimal"
                  hint={fx.data ? `Company rate today: ${fx.data}. Change it only if you were billed at another rate.` : 'Empty uses the company rate of today.'}
                />
              )}
            </>
          )}
          <SelectField name="billingCycle" label="Billing cycle" required options={optionsOf(BILLING_CYCLES)} />
          <TextField name="startDate" label="Start date" type="date" required />
          {w.billingCycle !== 'ONE_TIME' && <TextField name="renewalDate" label="Renewal date" type="date" required />}
          {w.billingCycle !== 'ONE_TIME' && <CheckboxField name="autoRenew" label="Renews automatically" hint="When off, the license expires on the renewal date unless renewed." />}
        </CardBody>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Ownership</CardTitle>
        </CardHeader>
        <CardBody className="grid gap-3 sm:grid-cols-2">
          <UserField
            name="ownerId"
            label="Owner"
            selected={license?.owner ? { value: license.owner.id, label: license.owner.name, description: license.owner.employeeCode ?? undefined } : undefined}
          />
          <SelectField name="costDepartmentId" label="Cost department" placeholder="Department of the owner" options={(depts.data?.items ?? []).map((d) => ({ value: d.id, label: d.name }))} />
          <TextareaField name="notes" label="Notes" rows={3} maxLength={2000} className="sm:col-span-2" />
        </CardBody>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Custom fields</CardTitle>
        </CardHeader>
        <CardBody>
          <CustomFieldsBlock categoryId={w.categoryId} target="LICENSE" value={custom} onChange={setCustom} errors={customErrors} title="Extra details" />
        </CardBody>
      </Card>
      {needReason && (
        <Card>
          <CardBody>
            <TextareaField name="reason" label="Reason for the change" required rows={2} maxLength={1000} hint="Seats, cost and rate changes are recorded with a reason." />
          </CardBody>
        </Card>
      )}
      <div className="flex gap-2">
        <Button type="submit" variant="primary" loading={form.formState.isSubmitting}>
          {mode === 'create' ? 'Add license' : 'Save changes'}
        </Button>
        <Button onClick={() => router.back()}>Cancel</Button>
      </div>
    </Form>
  );
}

export const typeLabel = (t: string) => sentenceCase(t);
