'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useFieldArray, useFormContext } from 'react-hook-form';
import { z } from 'zod';
import { CheckboxField, ComboboxField, Form, SelectField, TextField, TextareaField } from '@/components/forms/form';
import { ClearFilters, DataTable, SearchFilter, type Column } from '@/components/data-table';
import { Badge, Button, ConfirmDialog, IconButton, PageHeader, notify } from '@/components/ui';
import { api, listOptions } from '@/lib/api';
import type { Role } from '@/lib/api/admin';
import { departmentsApi, type ItemModel } from '@/lib/api/master';
import { EMPLOYMENT_TYPES, kitsApi, type Kit, type KitBody } from '@/lib/api/kits';
import type { License } from '@/lib/api/licenses';
import type { Page } from '@/lib/api/types';
import { useApiForm } from '@/lib/forms';
import { useListParams } from '@/lib/hooks/use-url-state';
import { useCan } from '@/lib/session';
import { ArchivedFilter, FormDrawer, ViewOnlyBanner, nullIfEmpty } from '../_components/kit';

// Mirrors KitBody (kits.dto.ts).
const schema = z.object({
  name: z.string().trim().min(2, 'Enter at least 2 characters').max(100, 'At most 100 characters'),
  description: z.string().max(1000, 'At most 1000 characters'),
  baseKitId: z.string(),
  departmentId: z.string(),
  roleId: z.string(),
  preApproved: z.boolean(),
  employmentTypes: z.array(z.enum(EMPLOYMENT_TYPES)).min(1, 'Pick at least one'),
  items: z
    .array(
      z.object({
        kind: z.enum(['MODEL', 'LICENSE']),
        refId: z.string().min(1, 'Choose an item'),
        quantity: z.string().regex(/^\d{1,2}$/, 'Enter 1 to 99'),
        deskBound: z.boolean(),
      }),
    )
    .max(60),
});

const TYPE_LABEL: Record<(typeof EMPLOYMENT_TYPES)[number], string> = { EMPLOYEE: 'Employee', INTERN: 'Intern', CONTRACTOR: 'Contractor', CONSULTANT: 'Consultant' };

function ItemRows({ models, licenses, onSearch, loading }: { models: ItemModel[]; licenses: License[]; onSearch: (t: string) => void; loading: boolean }) {
  const { control, watch } = useFormContext<z.input<typeof schema>>();
  const { fields, append, remove } = useFieldArray({ control, name: 'items' });
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="mb-1 text-[13px] font-medium">Items in the kit</legend>
      {fields.length === 0 && <p className="text-[13px] text-fg-muted">No items yet. A kit with no items gives a joiner nothing to receive.</p>}
      {fields.map((f, i) => {
        const kind = watch(`items.${i}.kind`);
        return (
          <div key={f.id} className="grid grid-cols-[8rem_1fr_4rem_auto] items-start gap-2 rounded-control border border-border p-2">
            <SelectField
              name={`items.${i}.kind`}
              label="Type"
              options={[
                { value: 'MODEL', label: 'Item model' },
                { value: 'LICENSE', label: 'License' },
              ]}
            />
            <ComboboxField
              name={`items.${i}.refId`}
              label="Item"
              options={
                kind === 'LICENSE'
                  ? licenses.map((l) => ({ value: l.id, label: l.name }))
                  : models.map((m) => ({ value: m.id, label: `${m.manufacturer ?? ''} ${m.name}`.trim(), description: m.categoryName ?? undefined }))
              }
              onSearch={onSearch}
              loading={loading}
            />
            <TextField name={`items.${i}.quantity`} label="Qty" inputMode="numeric" maxLength={2} />
            <div className="flex flex-col gap-1 pt-6">
              <IconButton type="button" size="sm" label={`Remove item ${i + 1}`} onClick={() => remove(i)}>
                <Trash2 className="size-3.5" aria-hidden />
              </IconButton>
            </div>
            <div className="col-span-4">
              <CheckboxField name={`items.${i}.deskBound`} label="Stays with the desk" hint="Moves with the desk, not the person, when they change seat." />
            </div>
          </div>
        );
      })}
      <div>
        <Button type="button" variant="secondary" leftIcon={<Plus className="size-3.5" aria-hidden />} onClick={() => append({ kind: 'MODEL', refId: '', quantity: '1', deskBound: false })}>
          Add item
        </Button>
      </div>
    </fieldset>
  );
}

function KitDrawer({ editing, onClose }: { editing: Kit | null; onClose: () => void }) {
  const qc = useQueryClient();
  const [text, setText] = useState('');
  const models = useQuery({
    queryKey: ['item-models', 'kit-picker', text],
    queryFn: () => api.get<Page<ItemModel>>('/item-models', { q: text, pageSize: 30, 'filter[archived]': 'false' }),
    placeholderData: (p) => p,
    staleTime: 30_000,
  });
  const licenses = useQuery({
    queryKey: ['licenses', 'kit-picker', text],
    queryFn: () => api.get<Page<License>>('/licenses', { q: text, pageSize: 30 }),
    placeholderData: (p) => p,
    staleTime: 30_000,
  });
  const depts = useQuery({ queryKey: ['departments', 'all'], queryFn: departmentsApi.all, staleTime: 60_000 });
  const roles = useQuery({ queryKey: ['roles', 'all'], queryFn: () => api.get<Page<Role>>('/roles', { pageSize: 100 }), staleTime: 60_000 });
  const kits = useQuery({ queryKey: ['kits', 'all'], queryFn: kitsApi.all, staleTime: 30_000 });
  const form = useApiForm(schema, {
    defaultValues: {
      name: editing?.name ?? '',
      description: editing?.description ?? '',
      baseKitId: editing?.baseKitId ?? '',
      departmentId: editing?.departmentId ?? '',
      roleId: editing?.roleId ?? '',
      preApproved: editing?.preApproved ?? true,
      employmentTypes: editing?.employmentTypes ?? [...EMPLOYMENT_TYPES],
      items: (editing?.items ?? []).map((i) => ({
        kind: i.softwareLicenseId ? ('LICENSE' as const) : ('MODEL' as const),
        refId: i.softwareLicenseId ?? i.itemModelId ?? '',
        quantity: String(i.quantity),
        deskBound: i.deskBound,
      })),
    },
  });
  const types = form.watch('employmentTypes');
  // Keep the saved item visible in the picker even when the search no longer lists it.
  const modelList = [
    ...(models.data?.items ?? []),
    ...(editing?.items.filter((i) => i.itemModelId).map((i) => ({ id: i.itemModelId as string, name: i.name, manufacturer: null, categoryName: null }) as ItemModel) ?? []),
  ];
  const licenseList = [...(licenses.data?.items ?? []), ...(editing?.items.filter((i) => i.softwareLicenseId).map((i) => ({ id: i.softwareLicenseId as string, name: i.name }) as License) ?? [])];
  return (
    <FormDrawer
      open
      onClose={onClose}
      title={editing ? 'Edit kit' : 'Add kit'}
      description="What a joiner receives. A kit with a base kit also gets the base kit's items."
      formId="kit-form"
      className="w-[min(40rem,100vw)]"
      submitting={form.formState.isSubmitting}
      dirty={form.formState.isDirty && !form.formState.isSubmitSuccessful}
    >
      <Form
        id="kit-form"
        form={form}
        guardUnsaved={false}
        successMessage={editing ? 'Kit saved' : 'Kit created'}
        className="flex flex-col gap-3"
        onSubmit={async (v) => {
          const body: KitBody = {
            name: v.name.trim(),
            description: nullIfEmpty(v.description),
            baseKitId: v.baseKitId || null,
            departmentId: v.departmentId || null,
            roleId: v.roleId || null,
            preApproved: v.preApproved,
            employmentTypes: v.employmentTypes,
            items: v.items.map((i) => ({ ...(i.kind === 'LICENSE' ? { softwareLicenseId: i.refId } : { itemModelId: i.refId }), quantity: Number(i.quantity), deskBound: i.deskBound })),
          };
          if (editing) await kitsApi.update(editing.id, body);
          else await kitsApi.create(body);
          await qc.invalidateQueries({ queryKey: ['kits'] });
          onClose();
        }}
      >
        <TextField name="name" label="Name" required maxLength={100} />
        <TextareaField name="description" label="Description" rows={2} maxLength={1000} />
        <ComboboxField
          name="baseKitId"
          label="Base kit"
          options={(kits.data?.items ?? []).filter((k) => k.id !== editing?.id).map((k) => ({ value: k.id, label: k.name }))}
          selected={editing?.baseKitId && editing.baseKitName ? { value: editing.baseKitId, label: editing.baseKitName } : undefined}
          loading={kits.isLoading}
          placeholder="None"
          hint="Items of the base kit are inherited. An item listed here replaces the same item of the base."
        />
        <div className="grid grid-cols-2 gap-3">
          <ComboboxField
            name="departmentId"
            label="Department"
            options={(depts.data?.items ?? []).map((d) => ({ value: d.id, label: d.name }))}
            selected={editing?.departmentId && editing.departmentName ? { value: editing.departmentId, label: editing.departmentName } : undefined}
            loading={depts.isLoading}
            placeholder="Any"
          />
          <ComboboxField
            name="roleId"
            label="Role"
            options={(roles.data?.items ?? []).map((r) => ({ value: r.id, label: r.name }))}
            selected={editing?.roleId && editing.roleName ? { value: editing.roleId, label: editing.roleName } : undefined}
            loading={roles.isLoading}
            placeholder="Any"
          />
        </div>
        <CheckboxField name="preApproved" label="Pre-approved" hint="The joiner request skips approval. Turn off to route it through the approval rules." />
        <fieldset className="flex flex-col gap-1">
          <legend className="mb-1 text-[13px] font-medium">Applies to</legend>
          <div className="flex flex-wrap gap-3">
            {EMPLOYMENT_TYPES.map((t) => (
              <label key={t} className="flex items-center gap-2 text-[13px]">
                <input
                  type="checkbox"
                  checked={types.includes(t)}
                  onChange={(e) => form.setValue('employmentTypes', e.target.checked ? [...types, t] : types.filter((x) => x !== t), { shouldDirty: true, shouldValidate: true })}
                />
                {TYPE_LABEL[t]}
              </label>
            ))}
          </div>
          {form.formState.errors.employmentTypes && <p className="text-[12px] text-danger-fg">{form.formState.errors.employmentTypes.message}</p>}
        </fieldset>
        <ItemRows models={modelList} licenses={licenseList} onSearch={setText} loading={models.isFetching || licenses.isFetching} />
      </Form>
    </FormDrawer>
  );
}

export default function KitsPage() {
  const manage = useCan('settings.manage');
  const qc = useQueryClient();
  const list = useListParams({ sort: { field: 'name', direction: 'asc' } });
  const query = useQuery(listOptions<Kit>(['kits'], '/kits', list.params));
  const [drawer, setDrawer] = useState<{ editing: Kit | null } | null>(null);
  const [target, setTarget] = useState<Kit | null>(null);
  const [blocked, setBlocked] = useState<string | null>(null);
  const archive = useMutation({
    mutationFn: (id: string) => kitsApi.archive(id),
    onSuccess: () => {
      notify.success('Kit archived');
      setTarget(null);
      void qc.invalidateQueries({ queryKey: ['kits'] });
    },
    onError: (e) => {
      setBlocked(e instanceof Error ? e.message : 'The kit could not be archived');
      notify.error(e);
    },
  });
  const columns: Column<Kit>[] = [
    {
      key: 'name',
      header: 'Name',
      sortable: true,
      primary: true,
      cell: (r) => (
        <span className="block max-w-64 truncate font-medium" title={r.name}>
          {r.name}
        </span>
      ),
    },
    { key: 'dept', header: 'Department', cell: (r) => r.departmentName ?? <span className="text-fg-subtle">Any</span> },
    { key: 'base', header: 'Base kit', cell: (r) => r.baseKitName ?? <span className="text-fg-subtle">—</span> },
    {
      key: 'items',
      header: 'Items',
      cell: (r) => (
        <span className="block max-w-80 truncate" title={r.items.map((i) => `${i.quantity} × ${i.name}`).join(', ')}>
          {r.items.map((i) => `${i.quantity} × ${i.name}`).join(', ') || '—'}
        </span>
      ),
    },
    {
      key: 'flags',
      header: 'Flags',
      hideOnCard: !0,
      cell: (r) => (
        <span className="flex gap-1">
          {r.preApproved && <Badge tone="info">Pre-approved</Badge>}
          {r.archivedAt && <Badge>Archived</Badge>}
        </span>
      ),
    },
  ];
  return (
    <>
      <PageHeader
        title="Kits"
        description="What each joiner receives, by department or role."
        actions={
          manage && (
            <Button variant="primary" leftIcon={<Plus className="size-3.5" aria-hidden />} onClick={() => setDrawer({ editing: null })}>
              Add kit
            </Button>
          )
        }
      />
      <ViewOnlyBanner manage="settings.manage" />
      <DataTable
        caption="Kits"
        columns={columns}
        query={query}
        list={list}
        rowKey={(r) => r.id}
        rowActions={(r) =>
          !manage || r.archivedAt
            ? []
            : [
                { key: 'edit', label: 'Edit', icon: <Pencil className="size-3.5" aria-hidden />, onSelect: () => setDrawer({ editing: r }) },
                {
                  key: 'archive',
                  label: 'Archive',
                  danger: true,
                  icon: <Archive className="size-3.5" aria-hidden />,
                  onSelect: () => {
                    setBlocked(null);
                    setTarget(r);
                  },
                },
              ]
        }
        empty={{
          title: 'No kits yet',
          description: 'Add a kit to give joiners their equipment automatically.',
          action: manage ? (
            <Button variant="primary" onClick={() => setDrawer({ editing: null })}>
              Add kit
            </Button>
          ) : undefined,
        }}
        toolbar={
          <>
            <SearchFilter list={list} placeholder="Search kits" />
            <ArchivedFilter list={list} />
            <ClearFilters list={list} />
          </>
        }
      />
      {drawer && <KitDrawer key={drawer.editing?.id ?? 'new'} editing={drawer.editing} onClose={() => setDrawer(null)} />}
      <ConfirmDialog
        open={!!target}
        onOpenChange={(o) => {
          if (!o) {
            setTarget(null);
            setBlocked(null);
          }
        }}
        title={target ? `Archive ${target.name}?` : 'Archive kit?'}
        description={
          <>
            Past joiner requests keep their kit. An archived kit cannot be picked for new joiners.
            {blocked && (
              <span role="alert" className="mt-2 block rounded-control bg-danger-bg p-2 text-danger-fg">
                {blocked}
              </span>
            )}
          </>
        }
        confirmLabel="Archive kit"
        destructive
        loading={archive.isPending}
        onConfirm={async () => {
          if (target) await archive.mutateAsync(target.id).catch(() => undefined);
        }}
      />
    </>
  );
}
