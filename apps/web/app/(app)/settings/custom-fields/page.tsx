'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, Pencil, Plus } from 'lucide-react';
import { useState } from 'react';
import { z } from 'zod';
import { CheckboxField, ComboboxField, Form, SelectField, TextField, TextareaField } from '@/components/forms/form';
import { ClearFilters, DataTable, SearchFilter, type Column } from '@/components/data-table';
import { Badge, Button, PageHeader, Select } from '@/components/ui';
import { listOptions } from '@/lib/api';
import { FIELD_TARGETS, FIELD_TYPES, customFieldsApi, type CustomFieldDef } from '@/lib/api/master';
import { useApiForm } from '@/lib/forms';
import { useListParams } from '@/lib/hooks/use-url-state';
import { useCan } from '@/lib/session';
import { sentenceCase } from '@/lib/utils';
import { ArchivedFilter, FormDrawer, ViewOnlyBanner, nullIfEmpty, useArchiveFlow, useCategoryOptions } from '../_components/kit';

// Mirrors CreateCustomFieldBody (custom-fields.dto.ts).
const schema = z
  .object({
    categoryId: z.string().min(1, 'Choose a category'),
    target: z.enum(FIELD_TARGETS),
    key: z.string().regex(/^[a-z][a-z0-9_]{1,39}$/, 'Use lowercase letters, digits and underscore, 2 to 40 characters, starting with a letter'),
    label: z.string().trim().min(1, 'Enter a label').max(80, 'At most 80 characters'),
    type: z.enum(FIELD_TYPES),
    options: z.string(),
    required: z.boolean(),
    helpText: z.string().max(200, 'At most 200 characters'),
    sortOrder: z.string().refine((v) => v.trim() === '' || (/^\d+$/.test(v.trim()) && Number(v) <= 100000), 'Whole number from 0 to 100000'),
  })
  .superRefine((v, ctx) => {
    if (v.type !== 'DROPDOWN') return;
    const opts = v.options
      .split('\n')
      .map((o) => o.trim())
      .filter(Boolean);
    if (opts.length < 1) ctx.addIssue({ code: 'custom', path: ['options'], message: 'Add at least one option' });
    else if (opts.length > 50) ctx.addIssue({ code: 'custom', path: ['options'], message: 'At most 50 options' });
    else if (opts.some((o) => o.length > 60)) ctx.addIssue({ code: 'custom', path: ['options'], message: 'Each option is at most 60 characters' });
    else if (new Set(opts.map((o) => o.toLowerCase())).size !== opts.length) ctx.addIssue({ code: 'custom', path: ['options'], message: 'Options must be different from each other' });
  });

function FieldDrawer({ editing, defaultCategory, onClose }: { editing: CustomFieldDef | null; defaultCategory: string; onClose: () => void }) {
  const qc = useQueryClient();
  const cats = useCategoryOptions();
  const form = useApiForm(schema, {
    defaultValues: editing
      ? {
          categoryId: editing.categoryId,
          target: editing.target,
          key: editing.key,
          label: editing.label,
          type: editing.type,
          options: (editing.options ?? []).join('\n'),
          required: editing.required,
          helpText: editing.helpText ?? '',
          sortOrder: String(editing.sortOrder),
        }
      : { categoryId: defaultCategory, target: 'ASSET', key: '', label: '', type: 'TEXT', options: '', required: false, helpText: '', sortOrder: '' },
  });
  const type = form.watch('type');
  return (
    <FormDrawer
      open
      onClose={onClose}
      title={editing ? 'Edit custom field' : 'Add custom field'}
      formId="field-form"
      submitting={form.formState.isSubmitting}
      dirty={form.formState.isDirty && !form.formState.isSubmitSuccessful}
    >
      <Form
        id="field-form"
        form={form}
        guardUnsaved={false}
        successMessage={editing ? 'Field saved' : 'Field created'}
        className="flex flex-col gap-3"
        onSubmit={async (v) => {
          const options =
            v.type === 'DROPDOWN'
              ? v.options
                  .split('\n')
                  .map((o) => o.trim())
                  .filter(Boolean)
              : undefined;
          const common = {
            label: v.label.trim(),
            type: v.type,
            ...(options ? { options } : {}),
            required: v.required,
            helpText: nullIfEmpty(v.helpText),
            ...(v.sortOrder.trim() !== '' ? { sortOrder: Number(v.sortOrder) } : {}),
          };
          if (editing) await customFieldsApi.update(editing.id, { ...common, key: v.key });
          else await customFieldsApi.create({ ...common, categoryId: v.categoryId, target: v.target, key: v.key });
          await qc.invalidateQueries({ queryKey: ['custom-fields'] });
          onClose();
        }}
      >
        {editing ? (
          <p className="rounded-control bg-surface-2 p-2 text-[13px]">
            Category: <strong>{cats.options.find((o) => o.value === editing.categoryId)?.label.replace(/^(— )+/, '') ?? '—'}</strong>
          </p>
        ) : (
          <ComboboxField name="categoryId" label="Category" required options={cats.options} loading={cats.query.isLoading} hint="Child categories inherit the field." />
        )}
        {!editing && (
          <SelectField name="target" label="Used on" required options={FIELD_TARGETS.map((t) => ({ value: t, label: t === 'ITEM_MODEL' ? 'Item models' : t === 'ASSET' ? 'Assets' : 'Licenses' }))} />
        )}
        <TextField name="label" label="Label" required maxLength={80} />
        <TextField name="key" label="Key" required maxLength={40} hint="Used in imports and exports. The key and type cannot change once values exist." />
        <SelectField name="type" label="Type" required options={FIELD_TYPES.map((t) => ({ value: t, label: sentenceCase(t) }))} />
        {type === 'DROPDOWN' && <TextareaField name="options" label="Options" required rows={5} hint="One option per line, up to 50. An option in use cannot be removed." />}
        <TextField name="helpText" label="Help text" maxLength={200} />
        <TextField name="sortOrder" label="Order" inputMode="numeric" hint="Lower numbers come first on forms." />
        <CheckboxField name="required" label="Required on forms" />
      </Form>
    </FormDrawer>
  );
}

export default function CustomFieldsPage() {
  const manage = useCan('settings.manage');
  const list = useListParams({ sort: { field: 'sortOrder', direction: 'asc' } });
  const query = useQuery(listOptions<CustomFieldDef>(['custom-fields'], '/custom-fields', list.params));
  const cats = useCategoryOptions();
  const [drawer, setDrawer] = useState<{ editing: CustomFieldDef | null } | null>(null);
  const flow = useArchiveFlow<CustomFieldDef>({
    noun: 'field',
    nameOf: (f) => f.label,
    archive: customFieldsApi.archive,
    invalidate: ['custom-fields'],
    description: () => 'Saved values are kept but the field disappears from forms.',
  });
  const catName = (id: string) => cats.options.find((o) => o.value === id)?.label.replace(/^(— )+/, '') ?? '…';
  const category = list.params.filters.categoryId?.[0] ?? '';

  const columns: Column<CustomFieldDef>[] = [
    { key: 'label', header: 'Label', sortable: true, primary: true, cell: (r) => <span className="font-medium">{r.label}</span> },
    { key: 'key', header: 'Key', sortable: true, cell: (r) => <span className="font-mono text-xs">{r.key}</span> },
    { key: 'category', header: 'Category', cell: (r) => catName(r.categoryId) },
    { key: 'target', header: 'Used on', cell: (r) => sentenceCase(r.target) },
    { key: 'type', header: 'Type', cell: (r) => (r.type === 'DROPDOWN' ? `Dropdown (${r.options?.length ?? 0})` : sentenceCase(r.type)) },
    { key: 'required', header: 'Required', cell: (r) => (r.required ? <Badge tone="warning">Required</Badge> : <span className="text-fg-subtle">Optional</span>) },
    { key: 'sortOrder', header: 'Order', sortable: true, align: 'right', cell: (r) => <span className="tnum">{r.sortOrder}</span> },
    { key: 'status', header: 'Status', hideOnCard: !0, cell: (r) => (r.archivedAt ? <Badge>Archived</Badge> : null) },
  ];
  return (
    <>
      <PageHeader
        title="Custom fields"
        description="Extra fields that appear on asset, item model and license forms for a category and its children."
        actions={
          manage && (
            <Button variant="primary" leftIcon={<Plus className="size-3.5" aria-hidden />} onClick={() => setDrawer({ editing: null })}>
              Add field
            </Button>
          )
        }
      />
      <ViewOnlyBanner manage="settings.manage" />
      <DataTable
        caption="Custom field definitions"
        columns={columns}
        query={query}
        list={list}
        rowKey={(r) => r.id}
        rowActions={(r) =>
          manage && !r.archivedAt
            ? [
                { key: 'edit', label: 'Edit', icon: <Pencil className="size-3.5" aria-hidden />, onSelect: () => setDrawer({ editing: r }) },
                { key: 'archive', label: 'Archive', danger: true, icon: <Archive className="size-3.5" aria-hidden />, onSelect: () => flow.ask(r) },
              ]
            : []
        }
        empty={{
          title: 'No custom fields yet',
          description: 'Add a field to collect extra details, for example warranty vendor or IMEI.',
          action: manage ? (
            <Button variant="primary" onClick={() => setDrawer({ editing: null })}>
              Add field
            </Button>
          ) : undefined,
        }}
        toolbar={
          <>
            <SearchFilter list={list} placeholder="Search fields" />
            <Select aria-label="Category" className="w-52" value={category || null} placeholder="All categories" onValueChange={(v) => list.setFilter('categoryId', v)} options={cats.options} />
            <Select
              aria-label="Used on"
              className="w-36"
              value={list.params.filters.target?.[0] ?? null}
              placeholder="Used on: any"
              onValueChange={(v) => list.setFilter('target', v)}
              options={FIELD_TARGETS.map((t) => ({ value: t, label: sentenceCase(t) }))}
            />
            <ArchivedFilter list={list} />
            <ClearFilters list={list} />
          </>
        }
      />
      {drawer && <FieldDrawer key={drawer.editing?.id ?? 'new'} editing={drawer.editing} defaultCategory={category} onClose={() => setDrawer(null)} />}
      {flow.dialog}
    </>
  );
}
