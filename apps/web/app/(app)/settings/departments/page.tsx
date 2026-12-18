'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, Pencil, Plus, RotateCcw } from 'lucide-react';
import { useState } from 'react';
import { z } from 'zod';
import { CheckboxField, ComboboxField, Form, TextField } from '@/components/forms/form';
import { ClearFilters, DataTable, SearchFilter, type Column } from '@/components/data-table';
import { Badge, Button, PageHeader } from '@/components/ui';
import { api, listOptions } from '@/lib/api';
import { departmentsApi, type Department } from '@/lib/api/master';
import type { UserRow } from '@/lib/api/admin';
import type { Page } from '@/lib/api/types';
import { useApiForm } from '@/lib/forms';
import { useListParams } from '@/lib/hooks/use-url-state';
import { useCan } from '@/lib/session';
import { ArchivedFilter, FormDrawer, ViewOnlyBanner, useArchiveFlow } from '../_components/kit';

// Mirrors CreateDepartmentBody (departments.dto.ts).
const schema = z.object({
  name: z.string().trim().min(2, 'Enter at least 2 characters').max(100, 'At most 100 characters'),
  code: z
    .string()
    .trim()
    .refine((v) => v === '' || /^[A-Za-z0-9_-]{2,20}$/.test(v), 'Use 2 to 20 letters, digits, hyphen or underscore'),
  headId: z.string(),
  parentId: z.string(),
  isProductTeam: z.boolean(),
});

function DepartmentDrawer({ editing, onClose }: { editing: Department | null; onClose: () => void }) {
  const qc = useQueryClient();
  const [text, setText] = useState('');
  const users = useQuery({
    queryKey: ['users', 'heads', text],
    queryFn: () => api.get<Page<UserRow>>('/users', { q: text, status: 'ACTIVE', pageSize: 20 }),
    placeholderData: (p) => p,
    staleTime: 30_000,
  });
  const depts = useQuery({ queryKey: ['departments', 'all'], queryFn: departmentsApi.all, staleTime: 60_000 });
  const form = useApiForm(schema, {
    defaultValues: { name: editing?.name ?? '', code: editing?.code ?? '', headId: editing?.headId ?? '', parentId: editing?.parentId ?? '', isProductTeam: editing?.isProductTeam ?? false },
  });
  return (
    <FormDrawer
      open
      onClose={onClose}
      title={editing ? 'Edit department' : 'Add department'}
      formId="dept-form"
      submitting={form.formState.isSubmitting}
      dirty={form.formState.isDirty && !form.formState.isSubmitSuccessful}
    >
      <Form
        id="dept-form"
        form={form}
        guardUnsaved={false}
        successMessage={editing ? 'Department saved' : 'Department created'}
        className="flex flex-col gap-3"
        onSubmit={async (v) => {
          const body = { name: v.name.trim(), ...(v.code.trim() ? { code: v.code.trim() } : {}), headId: v.headId || null, parentId: v.parentId || null, isProductTeam: v.isProductTeam };
          if (editing) await departmentsApi.update(editing.id, body);
          else await departmentsApi.create(body);
          await qc.invalidateQueries({ queryKey: ['departments'] });
          onClose();
        }}
      >
        <TextField name="name" label="Name" required maxLength={100} />
        <TextField name="code" label="Code" maxLength={20} hint="Short and unique. Made from the name when left empty." />
        <ComboboxField
          name="headId"
          label="Head"
          options={(users.data?.items ?? []).map((u) => ({ value: u.id, label: u.name, description: u.employeeCode }))}
          onSearch={setText}
          loading={users.isFetching}
          selected={editing?.headId && editing.headName ? { value: editing.headId, label: editing.headName } : undefined}
          hint="An active user."
        />
        <ComboboxField
          name="parentId"
          label="Parent department"
          options={(depts.data?.items ?? []).filter((d) => d.id !== editing?.id).map((d) => ({ value: d.id, label: d.name }))}
          loading={depts.isLoading}
          placeholder="None"
        />
        <CheckboxField name="isProductTeam" label="Product team" hint="Product team members can request pool assets for project work." />
      </Form>
    </FormDrawer>
  );
}

export default function DepartmentsPage() {
  const manage = useCan('settings.manage');
  const list = useListParams({ sort: { field: 'name', direction: 'asc' } });
  const query = useQuery(listOptions<Department>(['departments'], '/departments', list.params));
  const [drawer, setDrawer] = useState<{ editing: Department | null } | null>(null);
  const flow = useArchiveFlow<Department>({
    noun: 'department',
    nameOf: (d) => d.name,
    archive: departmentsApi.archive,
    restore: departmentsApi.restore,
    invalidate: ['departments'],
    description: (d) =>
      d.activeUserCount
        ? `${d.name} still has ${d.activeUserCount} active ${d.activeUserCount === 1 ? 'person' : 'people'}. Move them first or the archive is refused.`
        : 'Archived departments are hidden from forms.',
  });
  const columns: Column<Department>[] = [
    {
      key: 'name',
      header: 'Name',
      sortable: true,
      primary: true,
      cell: (r) => (
        <span className="block max-w-72 truncate font-medium" title={r.name}>
          {r.name}
        </span>
      ),
    },
    { key: 'code', header: 'Code', sortable: true, cell: (r) => <span className="font-mono text-xs">{r.code}</span> },
    { key: 'head', header: 'Head', cell: (r) => r.headName ?? <span className="text-fg-subtle">—</span> },
    { key: 'people', header: 'People', align: 'right', cell: (r) => <span className="tnum">{r.activeUserCount}</span> },
    {
      key: 'flags',
      header: 'Flags',
      hideOnCard: !0,
      cell: (r) => (
        <span className="flex gap-1">
          {r.isProductTeam && <Badge tone="info">Product team</Badge>}
          {r.archivedAt && <Badge>Archived</Badge>}
        </span>
      ),
    },
  ];
  return (
    <>
      <PageHeader
        title="Departments"
        description="Who heads each department and how many people are in it."
        actions={
          manage && (
            <Button variant="primary" leftIcon={<Plus className="size-3.5" aria-hidden />} onClick={() => setDrawer({ editing: null })}>
              Add department
            </Button>
          )
        }
      />
      <ViewOnlyBanner manage="settings.manage" />
      <DataTable
        caption="Departments"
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
          title: 'No departments yet',
          description: 'Add the departments people belong to.',
          action: manage ? (
            <Button variant="primary" onClick={() => setDrawer({ editing: null })}>
              Add department
            </Button>
          ) : undefined,
        }}
        toolbar={
          <>
            <SearchFilter list={list} placeholder="Search departments" />
            <ArchivedFilter list={list} />
            <ClearFilters list={list} />
          </>
        }
      />
      {drawer && <DepartmentDrawer key={drawer.editing?.id ?? 'new'} editing={drawer.editing} onClose={() => setDrawer(null)} />}
      {flow.dialog}
    </>
  );
}
