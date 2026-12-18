'use client';

import { useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { CheckboxField, Form, TextField, TextareaField } from '@/components/forms/form';
import { Button, Card, CardBody } from '@/components/ui';
import { vendorsApi, type Vendor } from '@/lib/api/master';
import { useApiForm } from '@/lib/forms';
import { nullIfEmpty } from '../_components/kit';

// Mirrors CreateVendorBody (vendors.dto.ts).
const schema = z.object({
  name: z.string().trim().min(2, 'Enter at least 2 characters').max(150, 'At most 150 characters'),
  contactName: z.string().max(100, 'At most 100 characters'),
  phone: z.string().refine((v) => v.trim() === '' || /^[0-9 +-]{7,20}$/.test(v.trim()), 'Use 7 to 20 digits, spaces, plus or hyphen'),
  email: z
    .string()
    .max(150, 'At most 150 characters')
    .refine((v) => v.trim() === '' || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim()), 'Enter a valid email'),
  address: z.string().max(1000, 'At most 1,000 characters'),
  taxNumber: z.string().max(30, 'At most 30 characters'),
  strn: z.string().max(30, 'At most 30 characters'),
  withholdingRate: z.string().refine((v) => v.trim() === '' || /^(100(\.0{1,2})?|\d{1,2}(\.\d{1,2})?)$/.test(v.trim()), 'A percent from 0 to 100 with up to two decimals'),
  paymentTerms: z.string().max(100, 'At most 100 characters'),
  notes: z.string().max(2000, 'At most 2,000 characters'),
  isRepairShop: z.boolean(),
});

export function VendorForm({ vendor, onSaved, onCancel, extraActions }: { vendor?: Vendor; onSaved: (v: Vendor) => void; onCancel: () => void; extraActions?: React.ReactNode }) {
  const qc = useQueryClient();
  const form = useApiForm(schema, {
    defaultValues: {
      name: vendor?.name ?? '',
      contactName: vendor?.contactName ?? '',
      phone: vendor?.phone ?? '',
      email: vendor?.email ?? '',
      address: vendor?.address ?? '',
      taxNumber: vendor?.taxNumber ?? '',
      strn: vendor?.strn ?? '',
      withholdingRate: vendor?.withholdingRate ?? '0.00',
      paymentTerms: vendor?.paymentTerms ?? '',
      notes: vendor?.notes ?? '',
      isRepairShop: vendor?.isRepairShop ?? false,
    },
  });
  const archived = !!vendor?.archivedAt;
  return (
    <Card>
      <CardBody>
        <Form
          form={form}
          successMessage={vendor ? 'Vendor saved' : 'Vendor created'}
          className="flex max-w-2xl flex-col gap-3"
          onSubmit={async (v) => {
            const body = {
              name: v.name.trim(),
              contactName: nullIfEmpty(v.contactName),
              phone: nullIfEmpty(v.phone),
              email: nullIfEmpty(v.email),
              address: nullIfEmpty(v.address),
              taxNumber: nullIfEmpty(v.taxNumber),
              strn: nullIfEmpty(v.strn),
              withholdingRate: v.withholdingRate.trim() === '' ? '0.00' : v.withholdingRate.trim(),
              paymentTerms: nullIfEmpty(v.paymentTerms),
              notes: nullIfEmpty(v.notes),
              isRepairShop: v.isRepairShop,
            };
            const saved = vendor ? await vendorsApi.update(vendor.id, body) : await vendorsApi.create(body);
            await qc.invalidateQueries({ queryKey: ['vendors'] });
            onSaved(saved);
          }}
        >
          <TextField name="name" label="Name" required maxLength={150} />
          <div className="grid gap-3 sm:grid-cols-2">
            <TextField name="contactName" label="Contact person" maxLength={100} />
            <TextField name="phone" label="Phone" type="tel" inputMode="text" autoComplete="off" maxLength={20} />
            <TextField name="email" label="Email" type="email" maxLength={150} />
            <TextField name="paymentTerms" label="Payment terms" maxLength={100} />
            <TextField name="taxNumber" label="NTN" maxLength={30} />
            <TextField name="strn" label="STRN" maxLength={30} />
            <TextField name="withholdingRate" label="Withholding rate (%)" inputMode="decimal" />
          </div>
          <TextareaField name="address" label="Address" rows={2} maxLength={1000} />
          <TextareaField name="notes" label="Notes" rows={3} maxLength={2000} />
          <CheckboxField name="isRepairShop" label="This is a repair shop" />
          <div className="flex flex-wrap gap-2 pt-1">
            <Button type="submit" variant="primary" loading={form.formState.isSubmitting} disabled={archived}>
              {vendor ? 'Save changes' : 'Create vendor'}
            </Button>
            <Button onClick={onCancel}>{vendor ? 'Back to vendors' : 'Cancel'}</Button>
            {extraActions}
          </div>
          {archived && <p className="text-xs text-fg-subtle">This vendor is archived. Restore it to edit.</p>}
        </Form>
      </CardBody>
    </Card>
  );
}
