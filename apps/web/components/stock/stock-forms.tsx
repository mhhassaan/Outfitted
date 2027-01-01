'use client';

import { useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import type { ReactNode } from 'react';
import { useFieldArray, useFormContext, useWatch, type FieldValues } from 'react-hook-form';
import { z } from 'zod';
import { UserField } from '@/components/assets/pickers';
import { Form, SelectField, TextField, TextareaField } from '@/components/forms/form';
import { ConsumableField, useStockLocations } from '@/components/workflow/shared';
import { Button, Card, CardBody, IconButton, PageHeader, notify } from '@/components/ui';
import { stockApi } from '@/lib/api/stock';
import { useApiForm } from '@/lib/forms';
import { StockNav } from './stock-nav';

const qty = z.coerce.number({ message: 'Enter a quantity' }).int('Use a whole number').min(1, 'At least 1').max(1_000_000, 'Too large');
const requiredId = (m: string) => z.string().min(1, m);

function useDone() {
  const router = useRouter();
  const qc = useQueryClient();
  return async (message: string) => {
    await qc.invalidateQueries({ queryKey: ['stock'] });
    notify.success(message);
    router.push('/stock');
  };
}

function Shell({ title, children }: { title: string; children: ReactNode }) {
  return (
    <>
      <PageHeader title={title} breadcrumbs={[{ label: 'Stock', href: '/stock' }, { label: title }]} />
      <StockNav />
      <Card className="max-w-2xl">
        <CardBody>{children}</CardBody>
      </Card>
    </>
  );
}

/** Repeating item and quantity rows. `extra` adds a column per line (unit, cost). */
function Lines({ extra, addLabel = 'Add line', defaults }: { extra?: (i: number) => ReactNode; addLabel?: string; defaults: Record<string, unknown> }) {
  const { control } = useFormContext<FieldValues>();
  const { fields, append, remove } = useFieldArray({ control, name: 'lines' });
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="mb-1 text-[13px] font-medium">Items</legend>
      {fields.map((f, i) => (
        <div key={f.id} className="grid grid-cols-[1fr_auto] items-start gap-2 rounded-control border border-border p-3 sm:grid-cols-[1fr_6rem_auto]">
          <ConsumableField name={`lines.${i}.itemModelId`} label="Item" required />
          <TextField name={`lines.${i}.quantity`} label="Quantity" type="number" inputMode="numeric" required />
          <div className="pt-6">
            <IconButton label={`Remove line ${i + 1}`} onClick={() => remove(i)} disabled={fields.length === 1}>
              <Trash2 className="size-4" aria-hidden />
            </IconButton>
          </div>
          {extra && <div className="col-span-full grid gap-3 sm:grid-cols-2">{extra(i)}</div>}
        </div>
      ))}
      <div>
        <Button size="sm" leftIcon={<Plus className="size-3.5" aria-hidden />} onClick={() => append(defaults)}>
          {addLabel}
        </Button>
      </div>
    </fieldset>
  );
}

// ---- receive ------------------------------------------------------------------------------------------------------

const receiveSchema = z.object({
  stockLocationId: requiredId('Choose where the stock arrives'),
  reference: z.string().trim().min(1, 'Enter a reference such as the delivery note').max(200),
  lines: z
    .array(
      z.object({
        itemModelId: requiredId('Choose an item'),
        quantity: qty,
        unit: z.enum(['PACK', 'PIECE']),
        unitCost: z.string().regex(/^\d{1,12}(\.\d{1,2})?$/, 'Use digits with up to two decimals'),
      }),
    )
    .min(1, 'Add at least one line'),
});

export function ReceiveScreen() {
  const done = useDone();
  const stores = useStockLocations();
  const form = useApiForm(receiveSchema, { defaultValues: { stockLocationId: '', reference: '', lines: [{ itemModelId: '', quantity: 1, unit: 'PIECE', unitCost: '' }] } });
  return (
    <Shell title="Receive stock">
      <Form
        form={form}
        className="flex flex-col gap-4"
        onSubmit={async (v) => {
          await stockApi.receive(v as never);
          await done('Stock received');
        }}
      >
        <SelectField name="stockLocationId" label="Receive into" required placeholder="Choose a store" options={stores.options} />
        <TextField name="reference" label="Reference" required hint="Delivery note, invoice or purchase order." maxLength={200} />
        <Lines
          defaults={{ itemModelId: '', quantity: 1, unit: 'PIECE', unitCost: '' }}
          extra={(i) => (
            <>
              <SelectField
                name={`lines.${i}.unit`}
                label="Counted in"
                options={[
                  { value: 'PIECE', label: 'Pieces' },
                  { value: 'PACK', label: 'Packs' },
                ]}
              />
              <TextField name={`lines.${i}.unitCost`} label="Unit cost (PKR)" inputMode="decimal" required />
            </>
          )}
        />
        <div className="flex justify-end">
          <Button type="submit" variant="primary" loading={form.formState.isSubmitting}>
            Receive stock
          </Button>
        </div>
      </Form>
    </Shell>
  );
}

// ---- issue --------------------------------------------------------------------------------------------------------

const issueSchema = z
  .object({
    stockLocationId: requiredId('Choose where to issue from'),
    itemModelId: requiredId('Choose an item'),
    quantity: qty,
    recipientKind: z.enum(['PERSON', 'FLOOR']),
    recipientUserId: z.string().optional(),
    recipientStockLocationId: z.string().optional(),
    reference: z.string().trim().min(1, 'Enter a reference, for example a request number').max(200),
  })
  .superRefine((v, ctx) => {
    if (v.recipientKind === 'PERSON' && !v.recipientUserId) ctx.addIssue({ code: 'custom', path: ['recipientUserId'], message: 'Choose who receives the stock' });
    if (v.recipientKind === 'FLOOR' && !v.recipientStockLocationId) ctx.addIssue({ code: 'custom', path: ['recipientStockLocationId'], message: 'Choose the floor pantry' });
  });

const RECIPIENT_KINDS = [
  { value: 'PERSON', label: 'A person' },
  { value: 'FLOOR', label: 'A floor pantry' },
];

export function IssueScreen() {
  const done = useDone();
  const stores = useStockLocations();
  const pantries = useStockLocations('PANTRY');
  const form = useApiForm(issueSchema, {
    defaultValues: { stockLocationId: '', itemModelId: '', quantity: 1, recipientKind: 'PERSON', recipientUserId: '', recipientStockLocationId: '', reference: '' },
  });
  const kind = useWatch({ control: form.control, name: 'recipientKind' });
  return (
    <Shell title="Issue stock">
      <Form
        form={form}
        className="flex flex-col gap-3"
        onSubmit={async (v) => {
          const { recipientKind, recipientUserId, recipientStockLocationId, ...rest } = v;
          await stockApi.issue({
            ...rest,
            ...(recipientKind === 'PERSON' ? { recipientUserId: recipientUserId || undefined } : { recipientStockLocationId: recipientStockLocationId || undefined }),
          } as never);
          await done('Stock issued');
        }}
      >
        <SelectField name="stockLocationId" label="Issue from" required placeholder="Choose a store" options={stores.options} />
        <ConsumableField name="itemModelId" label="Item" required />
        <TextField name="quantity" label="Quantity" type="number" inputMode="numeric" required className="max-w-32" />
        <SelectField name="recipientKind" label="Issue to" required options={RECIPIENT_KINDS} />
        {kind === 'FLOOR' ? (
          <SelectField name="recipientStockLocationId" label="Floor pantry" required placeholder="Choose a pantry" options={pantries.options} />
        ) : (
          <UserField name="recipientUserId" label="Person" required />
        )}
        <TextField name="reference" label="Reference" required maxLength={200} />
        <div className="flex justify-end">
          <Button type="submit" variant="primary" loading={form.formState.isSubmitting}>
            Issue stock
          </Button>
        </div>
      </Form>
    </Shell>
  );
}

// ---- bulk issue to a floor pantry --------------------------------------------------------------------------------

const bulkSchema = z.object({
  fromStockLocationId: requiredId('Choose the store'),
  toPantryId: requiredId('Choose the pantry'),
  recipientName: z.string().trim().min(2, 'Enter who received it').max(120),
  lines: z.array(z.object({ itemModelId: requiredId('Choose an item'), quantity: qty })).min(1, 'Add at least one line'),
});

export function BulkIssueScreen() {
  const done = useDone();
  const stores = useStockLocations('STORE');
  const pantries = useStockLocations('PANTRY');
  const form = useApiForm(bulkSchema, { defaultValues: { fromStockLocationId: '', toPantryId: '', recipientName: '', lines: [{ itemModelId: '', quantity: 1 }] } });
  return (
    <Shell title="Bulk issue to floor">
      <Form
        form={form}
        className="flex flex-col gap-4"
        onSubmit={async (v) => {
          await stockApi.bulkIssue(v as never);
          await done('Bulk issue recorded');
        }}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <SelectField name="fromStockLocationId" label="From store" required placeholder="Choose a store" options={stores.options} />
          <SelectField name="toPantryId" label="To floor pantry" required placeholder="Choose a pantry" options={pantries.options} />
        </div>
        <TextField name="recipientName" label="Received by (office boy)" required maxLength={120} />
        <Lines defaults={{ itemModelId: '', quantity: 1 }} />
        <div className="flex justify-end">
          <Button type="submit" variant="primary" loading={form.formState.isSubmitting}>
            Issue to pantry
          </Button>
        </div>
      </Form>
    </Shell>
  );
}

// ---- transfer -----------------------------------------------------------------------------------------------------

const transferSchema = z
  .object({
    fromStockLocationId: requiredId('Choose where it leaves from'),
    toStockLocationId: requiredId('Choose where it goes'),
    reason: z.string().trim().min(3, 'Give a short reason').max(500),
    lines: z.array(z.object({ itemModelId: requiredId('Choose an item'), quantity: qty })).min(1, 'Add at least one line'),
  })
  .superRefine((v, ctx) => {
    if (v.fromStockLocationId && v.fromStockLocationId === v.toStockLocationId) ctx.addIssue({ code: 'custom', path: ['toStockLocationId'], message: 'Choose a different location' });
  });

export function TransferScreen() {
  const done = useDone();
  const all = useStockLocations();
  const form = useApiForm(transferSchema, { defaultValues: { fromStockLocationId: '', toStockLocationId: '', reason: '', lines: [{ itemModelId: '', quantity: 1 }] } });
  return (
    <Shell title="Transfer stock">
      <Form
        form={form}
        className="flex flex-col gap-4"
        onSubmit={async (v) => {
          await stockApi.transfer(v as never);
          await done('Transfer recorded');
        }}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <SelectField name="fromStockLocationId" label="From" required placeholder="Choose a location" options={all.options} />
          <SelectField name="toStockLocationId" label="To" required placeholder="Choose a location" options={all.options} />
        </div>
        <TextareaField name="reason" label="Reason" required rows={2} maxLength={500} />
        <Lines defaults={{ itemModelId: '', quantity: 1 }} />
        <div className="flex justify-end">
          <Button type="submit" variant="primary" loading={form.formState.isSubmitting}>
            Transfer
          </Button>
        </div>
      </Form>
    </Shell>
  );
}
