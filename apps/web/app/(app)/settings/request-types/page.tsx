'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, Pencil, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useFieldArray, useFormContext } from 'react-hook-form';
import { z } from 'zod';
import { CheckboxField, Form, SelectField, TextField, TextareaField } from '@/components/forms/form';
import { ClearFilters, DataTable, type Column } from '@/components/data-table';
import { Badge, Button, ConfirmDialog, IconButton, PageHeader, Select, StatusBadge, notify } from '@/components/ui';
import { listOptions } from '@/lib/api';
import { useListParams } from '@/lib/hooks/use-url-state';
import { FORM_FIELD_TYPES, REQUEST_KIND_OPTIONS, requestTypesApi, type FormField, type RequestTypeRow } from '@/lib/api/kits';
import { useApiForm } from '@/lib/forms';
import { useCan } from '@/lib/session';
import { FormDrawer, ViewOnlyBanner, nullIfEmpty } from '../_components/kit';

// Mirrors CreateRequestTypeBody (request-types.dto.ts).
const schema = z.object({
  code: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9_-]{2,40}$/, 'Use 2 to 40 letters, digits, hyphen or underscore'),
  name: z.string().trim().min(2, 'Enter at least 2 characters').max(100, 'At most 100 characters'),
  kind: z.enum(REQUEST_KIND_OPTIONS),
  description: z.string().max(1000, 'At most 1000 characters'),
  requiresApproval: z.boolean(),
  allowUrgent: z.boolean(),
  fields: z
    .array(
      z.object({
        key: z
          .string()
          .trim()
          .regex(/^[a-z][A-Za-z0-9]{0,39}$/, 'Start with a lower case letter, letters and digits only'),
        label: z.string().trim().min(1, 'Enter a label').max(100),
        type: z.enum(FORM_FIELD_TYPES),
        options: z.string(),
        required: z.boolean(),
      }),
    )
    .max(20),
});

const TYPE_LABEL: Record<(typeof FORM_FIELD_TYPES)[number], string> = { text: 'Short text', textarea: 'Long text', number: 'Number', date: 'Date', select: 'Choice list', boolean: 'Yes or no' };

function FieldRows() {
  const { control, watch } = useFormContext<z.input<typeof schema>>();
  const { fields, append, remove } = useFieldArray({ control, name: 'fields' });
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="mb-1 text-[13px] font-medium">Extra questions on the form</legend>
      {fields.length === 0 && <p className="text-[13px] text-fg-muted">None. The requester gives a reason and the lines only.</p>}
      {fields.map((f, i) => (
        <div key={f.id} className="grid grid-cols-[1fr_9rem_auto] items-start gap-2 rounded-control border border-border p-2">
          <TextField name={`fields.${i}.label`} label="Question" maxLength={100} />
          <SelectField name={`fields.${i}.type`} label="Answer" options={FORM_FIELD_TYPES.map((t) => ({ value: t, label: TYPE_LABEL[t] }))} />
          <div className="pt-6">
            <IconButton type="button" size="sm" label={`Remove question ${i + 1}`} onClick={() => remove(i)}>
              <Trash2 className="size-3.5" aria-hidden />
            </IconButton>
          </div>
          <TextField name={`fields.${i}.key`} label="Key" maxLength={40} hint="Used in reports and exports, for example newFloor." />
          {watch(`fields.${i}.type`) === 'select' ? <TextField name={`fields.${i}.options`} label="Choices" hint="Separate with commas." /> : <span />}
          <span />
          <div className="col-span-3">
            <CheckboxField name={`fields.${i}.required`} label="Required" />
          </div>
        </div>
      ))}
      <div>
        <Button type="button" variant="secondary" leftIcon={<Plus className="size-3.5" aria-hidden />} onClick={() => append({ key: '', label: '', type: 'text', options: '', required: false })}>
          Add question
        </Button>
      </div>
    </fieldset>
  );
}

function TypeDrawer({ editing, onClose }: { editing: RequestTypeRow | null; onClose: () => void }) {
  const qc = useQueryClient();
  const form = useApiForm(schema, {
    defaultValues: {
      code: editing?.code ?? '',
      name: editing?.name ?? '',
      kind: (editing?.kind as (typeof REQUEST_KIND_OPTIONS)[number]) ?? 'NEW_ITEM',
      description: editing?.description ?? '',
      requiresApproval: editing?.requiresApproval ?? true,
      allowUrgent: editing?.allowUrgent ?? true,
      fields: (editing?.formSchema ?? []).map((f) => ({ key: f.key, label: f.label, type: f.type, options: (f.options ?? []).join(', '), required: f.required })),
    },
  });
  return (
    <FormDrawer
      open
      onClose={onClose}
      title={editing ? 'Edit request type' : 'Add request type'}
      description="A request type is a form people can raise a request from."
      formId="rt-form"
      className="w-[min(40rem,100vw)]"
      submitting={form.formState.isSubmitting}
      dirty={form.formState.isDirty && !form.formState.isSubmitSuccessful}
    >
      <Form
        id="rt-form"
        form={form}
        guardUnsaved={false}
        successMessage={editing ? 'Request type saved' : 'Request type created'}
        className="flex flex-col gap-3"
        onSubmit={async (v) => {
          const formSchema: FormField[] = v.fields.map((f) => ({
            key: f.key,
            label: f.label,
            type: f.type,
            required: f.required,
            ...(f.type === 'select'
              ? {
                  options: f.options
                    .split(',')
                    .map((o) => o.trim())
                    .filter(Boolean),
                }
              : {}),
          }));
          const body = { code: v.code, name: v.name.trim(), kind: v.kind, description: nullIfEmpty(v.description), requiresApproval: v.requiresApproval, allowUrgent: v.allowUrgent, formSchema };
          if (editing) await requestTypesApi.update(editing.id, body);
          else await requestTypesApi.create(body);
          await qc.invalidateQueries({ queryKey: ['request-types'] });
          onClose();
        }}
      >
        <TextField name="name" label="Name" required maxLength={100} />
        <TextField name="code" label="Code" required maxLength={40} hint="Short and unique among active types." />
        <SelectField
          name="kind"
          label="What it does"
          required
          options={REQUEST_KIND_OPTIONS.map((k) => ({ value: k, label: k.charAt(0) + k.slice(1).toLowerCase().replace('_', ' ') }))}
          hint={editing ? 'Cannot change once requests use this type.' : undefined}
        />
        <TextareaField name="description" label="Description" rows={2} maxLength={1000} />
        <CheckboxField name="requiresApproval" label="Needs approval" hint="Off sends the request straight to fulfilment." />
        <CheckboxField name="allowUrgent" label="Can be marked urgent" />
        <FieldRows />
      </Form>
    </FormDrawer>
  );
}

export default function RequestTypesPage() {
  const manage = useCan('settings.manage');
  const qc = useQueryClient();
  const list = useListParams({});
  const query = useQuery(listOptions<RequestTypeRow>(['request-types', 'settings'], '/request-types', list.params));
  const show = list.params.filters.active?.[0] ?? 'true';
  const [drawer, setDrawer] = useState<{ editing: RequestTypeRow | null } | null>(null);
  const [target, setTarget] = useState<RequestTypeRow | null>(null);
  const done = () => void qc.invalidateQueries({ queryKey: ['request-types'] });
  const toggle = useMutation({
    mutationFn: ({ id, active }: { id: string; active: boolean }) => requestTypesApi.update(id, { active }),
    onSuccess: (_r, v) => {
      notify.success(v.active ? 'Request type restored' : 'Request type archived');
      setTarget(null);
      done();
    },
    onError: (e) => notify.error(e),
  });
  const columns: Column<RequestTypeRow>[] = [
    {
      key: 'name',
      header: 'Name',
      primary: true,
      cell: (r) => (
        <span className="block max-w-64 truncate font-medium" title={r.name}>
          {r.name}
        </span>
      ),
    },
    { key: 'code', header: 'Code', cell: (r) => <span className="font-mono text-xs">{r.code}</span> },
    { key: 'kind', header: 'Does', cell: (r) => <StatusBadge value={r.kind} /> },
    { key: 'fields', header: 'Questions', align: 'right', cell: (r) => <span className="tnum">{r.formSchema.length}</span> },
    {
      key: 'flags',
      header: 'Flags',
      hideOnCard: !0,
      cell: (r) => (
        <span className="flex gap-1">
          {!r.requiresApproval && <Badge tone="info">No approval</Badge>}
          {!r.allowUrgent && <Badge>No urgent</Badge>}
          {!r.active && <Badge>Archived</Badge>}
        </span>
      ),
    },
  ];
  return (
    <>
      <PageHeader
        title="Request types"
        description="The forms people raise requests from."
        actions={
          manage && (
            <Button variant="primary" leftIcon={<Plus className="size-3.5" aria-hidden />} onClick={() => setDrawer({ editing: null })}>
              Add request type
            </Button>
          )
        }
      />
      <ViewOnlyBanner manage="settings.manage" />
      <DataTable
        caption="Request types"
        columns={columns}
        query={query}
        list={list}
        rowKey={(r) => r.id}
        rowActions={(r) =>
          !manage
            ? []
            : !r.active
              ? [{ key: 'restore', label: 'Restore', icon: <RotateCcw className="size-3.5" aria-hidden />, onSelect: () => toggle.mutate({ id: r.id, active: true }) }]
              : [
                  { key: 'edit', label: 'Edit', icon: <Pencil className="size-3.5" aria-hidden />, onSelect: () => setDrawer({ editing: r }) },
                  { key: 'archive', label: 'Archive', danger: true, icon: <Archive className="size-3.5" aria-hidden />, onSelect: () => setTarget(r) },
                ]
        }
        empty={{ title: 'No request types', description: 'Add the first form.' }}
        toolbar={
          <>
            <Select
              aria-label="Show"
              className="w-32"
              value={show}
              onValueChange={(v) => list.setFilter('active', v === 'false' ? 'false' : null)}
              options={[
                { value: 'true', label: 'Active' },
                { value: 'false', label: 'Archived' },
              ]}
            />
            <ClearFilters list={list} />
          </>
        }
      />
      {drawer && <TypeDrawer key={drawer.editing?.id ?? 'new'} editing={drawer.editing} onClose={() => setDrawer(null)} />}
      <ConfirmDialog
        open={!!target}
        onOpenChange={(o) => !o && setTarget(null)}
        title={target ? `Archive ${target.name}?` : 'Archive request type?'}
        description="Existing requests keep their type. People can no longer start a new request from it."
        confirmLabel="Archive request type"
        destructive
        loading={toggle.isPending}
        onConfirm={async () => {
          if (target) await toggle.mutateAsync({ id: target.id, active: false }).catch(() => undefined);
        }}
      />
    </>
  );
}
