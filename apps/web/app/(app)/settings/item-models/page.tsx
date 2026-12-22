'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, Pencil, Plus, RotateCcw } from 'lucide-react';
import { useState } from 'react';
import { z } from 'zod';
import { CheckboxField, ComboboxField, Form, TextField } from '@/components/forms/form';
import { ClearFilters, DataTable, SearchFilter, type Column } from '@/components/data-table';
import { CustomFieldsBlock, useEffectiveFields, validateCustomFields, type CustomFieldValues } from '@/components/domain';
import { Badge, Button, DateText, Money, PageHeader, Select, notify } from '@/components/ui';
import { listOptions } from '@/lib/api';
import { isApiError } from '@/lib/api/errors';
import { itemModelsApi, type ItemModel } from '@/lib/api/master';
import { useApiForm } from '@/lib/forms';
import { useListParams } from '@/lib/hooks/use-url-state';
import { useCan } from '@/lib/session';
import { ArchivedFilter, FormDrawer, ViewOnlyBanner, nullIfEmpty, useArchiveFlow, useCategoryOptions, useVendorOptions } from '../_components/kit';

const intStr = (label: string, min: number, max: number) =>
  z.string().refine((v) => v.trim() === '' || (/^\d+$/.test(v.trim()) && Number(v) >= min && Number(v) <= max), `${label} must be a whole number from ${min} to ${max}`);

// Mirrors CreateItemModelBody (item-models.dto.ts).
const schema = z.object({
  categoryId: z.string().min(1, 'Choose a category'),
  manufacturer: z.string().max(80, 'At most 80 characters'),
  name: z.string().trim().min(2, 'Enter at least 2 characters').max(150, 'At most 150 characters'),
  modelNumber: z.string().max(60, 'At most 60 characters'),
  sku: z.string().max(60, 'At most 60 characters'),
  unit: z.string().trim().min(1, 'Enter a unit').max(20, 'At most 20 characters'),
  packSize: intStr('Pack size', 1, 100000),
  purchaseUnit: z.string().max(20, 'At most 20 characters'),
  reorderPoint: intStr('Reorder point', 0, 1000000),
  reorderQuantity: intStr('Reorder quantity', 0, 1000000),
  defaultUnitCost: z.string().refine((v) => v.trim() === '' || /^\d{1,12}(\.\d{1,2})?$/.test(v.trim()), 'Enter an amount with up to two decimals'),
  currency: z.string().regex(/^[A-Z]{3}$/, 'Three capital letters, for example PKR'),
  preferredVendorId: z.string(),
  isSerialised: z.boolean(),
  isRequestable: z.boolean(),
  isLoanPoolModel: z.boolean(),
});

function ModelDrawer({ editing, onClose }: { editing: ItemModel | null; onClose: () => void }) {
  const qc = useQueryClient();
  const cats = useCategoryOptions();
  const vendors = useVendorOptions();
  const [cf, setCf] = useState<CustomFieldValues>(editing?.customFields ?? {});
  const [cfErrors, setCfErrors] = useState<Record<string, string>>({});
  const [cfDirty, setCfDirty] = useState(false);
  const form = useApiForm(schema, {
    defaultValues: {
      categoryId: editing?.categoryId ?? '',
      manufacturer: editing?.manufacturer ?? '',
      name: editing?.name ?? '',
      modelNumber: editing?.modelNumber ?? '',
      sku: editing?.sku ?? '',
      unit: editing?.unit ?? 'pcs',
      packSize: String(editing?.packSize ?? 1),
      purchaseUnit: editing?.purchaseUnit ?? '',
      reorderPoint: editing?.reorderPoint?.toString() ?? '',
      reorderQuantity: editing?.reorderQuantity?.toString() ?? '',
      defaultUnitCost: editing?.defaultUnitCost ? String(editing.defaultUnitCost) : '',
      currency: editing?.currency ?? 'PKR',
      preferredVendorId: editing?.preferredVendorId ?? '',
      isSerialised: editing?.isSerialised ?? false,
      isRequestable: editing?.isRequestable ?? true,
      isLoanPoolModel: editing?.isLoanPoolModel ?? false,
    },
  });
  const categoryId = form.watch('categoryId');
  const kind = cats.options.find((o) => o.value === categoryId)?.kind ?? editing?.categoryKind ?? null;
  const defs = useEffectiveFields(categoryId, 'ITEM_MODEL');
  return (
    <FormDrawer
      open
      onClose={onClose}
      title={editing ? 'Edit item model' : 'Add item model'}
      formId="model-form"
      submitting={form.formState.isSubmitting}
      dirty={(form.formState.isDirty || cfDirty) && !form.formState.isSubmitSuccessful}
    >
      <Form
        id="model-form"
        form={form}
        guardUnsaved={false}
        successMessage={editing ? 'Item model saved' : 'Item model created'}
        className="flex flex-col gap-3"
        onSubmit={async (v) => {
          const errs = validateCustomFields(defs.data ?? [], cf);
          setCfErrors(errs);
          if (Object.keys(errs).length) throw new Error('Some custom fields need attention.');
          const body = {
            categoryId: v.categoryId,
            manufacturer: nullIfEmpty(v.manufacturer),
            name: v.name.trim(),
            modelNumber: nullIfEmpty(v.modelNumber),
            sku: nullIfEmpty(v.sku),
            unit: v.unit.trim(),
            packSize: v.packSize.trim() === '' ? 1 : Number(v.packSize),
            purchaseUnit: nullIfEmpty(v.purchaseUnit),
            ...(kind === 'CONSUMABLE'
              ? { reorderPoint: v.reorderPoint.trim() === '' ? null : Number(v.reorderPoint), reorderQuantity: v.reorderQuantity.trim() === '' ? null : Number(v.reorderQuantity) }
              : {}),
            ...(editing?.costMasked ? {} : { defaultUnitCost: nullIfEmpty(v.defaultUnitCost) }),
            currency: v.currency,
            preferredVendorId: v.preferredVendorId || null,
            isSerialised: v.isSerialised,
            isRequestable: v.isRequestable,
            isLoanPoolModel: v.isLoanPoolModel,
            customFields: cf,
          };
          try {
            const saved = editing ? await itemModelsApi.update(editing.id, body) : await itemModelsApi.create(body);
            // FR-AST-005: the server says when the category kind does not fit a serial number or the asset threshold.
            if (saved.kindSuggestion) notify.info(`${saved.name}: ${saved.kindSuggestion.message}`);
          } catch (e) {
            if (isApiError(e)) {
              const mine = e.fields.filter((f) => f.field.startsWith('customFields'));
              if (mine.length) {
                setCfErrors(Object.fromEntries(mine.map((f) => [f.field.replace(/^customFields\.?/, ''), f.message])));
                if (mine.length === e.fields.length) throw new Error('Some custom fields need attention.', { cause: e });
              }
            }
            throw e;
          }
          await qc.invalidateQueries({ queryKey: ['item-models'] });
          onClose();
        }}
      >
        <ComboboxField name="categoryId" label="Category" required options={cats.options} loading={cats.query.isLoading} hint={editing ? 'Cannot change once assets or stock exist.' : undefined} />
        <TextField name="name" label="Model name" required maxLength={150} />
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField name="manufacturer" label="Manufacturer" maxLength={80} />
          <TextField name="modelNumber" label="Model number" maxLength={60} />
          <TextField name="sku" label="SKU" maxLength={60} hint="Unique among active models." />
          <TextField name="unit" label="Unit" required maxLength={20} />
          <TextField name="packSize" label="Pack size" inputMode="numeric" hint="Units per pack: receive in boxes, issue in pieces." />
          <TextField name="purchaseUnit" label="Purchase unit" maxLength={20} hint="For example box." />
        </div>
        {kind === 'CONSUMABLE' && (
          <div className="grid gap-3 sm:grid-cols-2">
            <TextField name="reorderPoint" label="Reorder point" inputMode="numeric" />
            <TextField name="reorderQuantity" label="Reorder quantity" inputMode="numeric" />
          </div>
        )}
        {!editing?.costMasked && (
          <div className="grid gap-3 sm:grid-cols-2">
            <TextField name="defaultUnitCost" label="Default unit cost" inputMode="decimal" />
            <TextField name="currency" label="Currency" maxLength={3} />
          </div>
        )}
        {editing && (
          <p className="text-[13px] text-fg-muted">
            Last unit price: <Money value={editing.lastUnitPrice} currency={editing.currency} restricted={editing.costMasked} />
            {editing.lastUnitPriceAt && (
              <>
                {' '}
                on <DateText value={editing.lastUnitPriceAt} />
              </>
            )}{' '}
            (read-only, from purchases)
          </p>
        )}
        <ComboboxField
          name="preferredVendorId"
          label="Preferred vendor"
          options={vendors.options}
          onSearch={vendors.onSearch}
          loading={vendors.loading}
          selected={editing?.preferredVendorId ? { value: editing.preferredVendorId, label: 'Current vendor' } : undefined}
        />
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-[13px] font-medium">Flags</legend>
          <CheckboxField name="isSerialised" label="Serialised (each unit has a serial number)" />
          <CheckboxField name="isRequestable" label="Requestable in the catalogue" />
          <CheckboxField name="isLoanPoolModel" label="Shared loan pool model" />
        </fieldset>
        <CustomFieldsBlock
          categoryId={categoryId}
          target="ITEM_MODEL"
          value={cf}
          errors={cfErrors}
          onChange={(n) => {
            setCf(n);
            setCfDirty(true);
          }}
        />
      </Form>
    </FormDrawer>
  );
}

export default function ItemModelsPage() {
  const manage = useCan('catalogue.manage');
  const list = useListParams({ sort: { field: 'name', direction: 'asc' } });
  const query = useQuery(listOptions<ItemModel>(['item-models'], '/item-models', list.params));
  const cats = useCategoryOptions();
  const [drawer, setDrawer] = useState<{ editing: ItemModel | null } | null>(null);
  const flow = useArchiveFlow<ItemModel>({
    noun: 'item model',
    nameOf: (m) => m.name,
    archive: itemModelsApi.archive,
    restore: itemModelsApi.restore,
    invalidate: ['item-models'],
    description: () => 'Existing assets and stock keep the reference.',
  });
  const columns: Column<ItemModel>[] = [
    {
      key: 'name',
      header: 'Model',
      sortable: true,
      primary: true,
      cell: (r) => (
        <div className="min-w-0 max-w-72">
          <p className="truncate font-medium" title={r.name}>
            {r.name}
          </p>
          {r.modelNumber && <p className="truncate font-mono text-xs text-fg-subtle">{r.modelNumber}</p>}
        </div>
      ),
    },
    { key: 'manufacturer', header: 'Manufacturer', sortable: true, cell: (r) => r.manufacturer ?? <span className="text-fg-subtle">—</span> },
    { key: 'category', header: 'Category', cell: (r) => r.categoryName ?? '—' },
    { key: 'sku', header: 'SKU', sortable: true, cell: (r) => (r.sku ? <span className="font-mono text-xs">{r.sku}</span> : <span className="text-fg-subtle">—</span>) },
    { key: 'unit', header: 'Unit', cell: (r) => <span className="tnum">{r.packSize > 1 ? `${r.packSize} ${r.unit} per ${r.purchaseUnit ?? 'pack'}` : r.unit}</span> },
    { key: 'price', header: 'Last price', align: 'right', cell: (r) => <Money value={r.lastUnitPrice ?? null} currency={r.currency} restricted={r.costMasked} /> },
    {
      key: 'flags',
      header: 'Flags',
      hideOnCard: !0,
      cell: (r) => (
        <span className="flex gap-1">
          {r.isRequestable && <Badge tone="info">Requestable</Badge>}
          {r.isSerialised && <Badge>Serialised</Badge>}
          {r.archivedAt && <Badge>Archived</Badge>}
        </span>
      ),
    },
  ];
  return (
    <>
      <PageHeader
        title="Item models"
        description="The catalogue of things the company buys, assigns and stocks."
        actions={
          manage && (
            <Button variant="primary" leftIcon={<Plus className="size-3.5" aria-hidden />} onClick={() => setDrawer({ editing: null })}>
              Add item model
            </Button>
          )
        }
      />
      <ViewOnlyBanner manage="catalogue.manage" />
      <DataTable
        caption="Item models"
        columns={columns}
        query={query}
        list={list}
        rowKey={(r) => r.id}
        rowActions={(r) =>
          !manage
            ? []
            : r.archivedAt
              ? [{ key: 'restore', label: 'Restore', icon: <RotateCcw className="size-3.5" aria-hidden />, onSelect: () => flow.restore(r) }]
              : [
                  { key: 'edit', label: 'Edit', icon: <Pencil className="size-3.5" aria-hidden />, onSelect: () => setDrawer({ editing: r }) },
                  { key: 'archive', label: 'Archive', danger: true, icon: <Archive className="size-3.5" aria-hidden />, onSelect: () => flow.ask(r) },
                ]
        }
        empty={{
          title: 'No item models yet',
          description: 'Add the models you buy so requests and stock can refer to them.',
          action: manage ? (
            <Button variant="primary" onClick={() => setDrawer({ editing: null })}>
              Add item model
            </Button>
          ) : undefined,
        }}
        toolbar={
          <>
            <SearchFilter list={list} placeholder="Search models" />
            <Select
              aria-label="Category"
              className="w-52"
              value={list.params.filters.categoryId?.[0] ?? null}
              placeholder="All categories"
              onValueChange={(v) => list.setFilter('categoryId', v)}
              options={cats.options}
            />
            <Select
              aria-label="Requestable"
              className="w-40"
              value={list.params.filters.isRequestable?.[0] ?? null}
              placeholder="Requestable: any"
              onValueChange={(v) => list.setFilter('isRequestable', v)}
              options={[
                { value: 'true', label: 'Requestable' },
                { value: 'false', label: 'Not requestable' },
              ]}
            />
            <ArchivedFilter list={list} />
            <ClearFilters list={list} />
          </>
        }
      />
      {drawer && <ModelDrawer key={drawer.editing?.id ?? 'new'} editing={drawer.editing} onClose={() => setDrawer(null)} />}
      {flow.dialog}
    </>
  );
}
