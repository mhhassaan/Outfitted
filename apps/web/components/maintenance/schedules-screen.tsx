'use client';

import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pause, Pencil, Play, Plus } from 'lucide-react';
import { Suspense, useState } from 'react';
import { useFormContext, useWatch } from 'react-hook-form';
import { z } from 'zod';
import { DialogForm, optionsOf } from '@/components/assets/dialog-form';
import { useLookup } from '@/components/assets/pickers';
import { ClearFilters, DataTable, SearchFilter, type Column } from '@/components/data-table';
import { SelectFilter } from '@/components/domain/people/shared';
import { ComboboxField, SelectField, TextField, TextareaField } from '@/components/forms/form';
import { Badge, Button, DateText, PageHeader, StatusBadge, notify } from '@/components/ui';
import { listQuery } from '@/lib/api';
import { assetsApi } from '@/lib/api/assets';
import { api } from '@/lib/api/client';
import { rec, text, toPage } from '@/lib/api/normalize';
import { PRIORITIES, schedulesApi, ticketsApi, type Schedule } from '@/lib/api/tickets';
import { useListParams } from '@/lib/hooks/use-url-state';
import { Can } from '@/lib/session';
import { plural } from '@/lib/utils';
import { MaintenanceNav } from './maintenance-nav';

const schema = z
  .object({
    target: z.enum(['ASSET', 'CATEGORY']),
    assetId: z.string(),
    categoryId: z.string(),
    title: z.string().trim().min(1, 'Enter a title').max(150),
    checklist: z.string().trim().max(4000),
    intervalDays: z.coerce.number({ message: 'Enter the interval in days' }).int('Use whole days').min(1, 'At least 1 day').max(3650),
    nextDueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date'),
    leadDays: z.coerce.number({ message: 'Enter the lead days' }).int().min(0).max(365),
    priority: z.enum(PRIORITIES),
    assigneeId: z.string(),
  })
  .superRefine((v, ctx) => {
    if (v.target === 'ASSET' && !v.assetId) ctx.addIssue({ code: 'custom', path: ['assetId'], message: 'Choose the asset' });
    if (v.target === 'CATEGORY' && !v.categoryId) ctx.addIssue({ code: 'custom', path: ['categoryId'], message: 'Choose the category' });
  });

function ScheduleDialog({ schedule, open, onOpenChange }: { schedule: Schedule | null; open: boolean; onOpenChange: (o: boolean) => void }) {
  const qc = useQueryClient();
  const editing = !!schedule;
  const assignees = useQuery({ queryKey: ['tickets', 'assignees'], queryFn: ticketsApi.assignees, staleTime: 60_000, enabled: open });
  const categories = useQuery({ queryKey: ['lookup', 'asset-categories'], queryFn: () => assetsApiCategories(), staleTime: 60_000, enabled: open });
  const assets = useLookup(
    'schedule-assets',
    async (q) => toPage(await assetsApi.list({ q, page: 1, pageSize: 20 }), (r) => ({ id: text(r.id), tag: text(r.tag), model: text(rec(r.itemModel).name) })),
    (a) => ({ value: a.id, label: a.tag, description: a.model }),
    open && !editing,
  );
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Karachi' });
  return (
    <DialogForm
      open={open}
      onOpenChange={onOpenChange}
      title={editing ? 'Edit schedule' : 'New schedule'}
      description="A ticket is raised this many days before each due date. When the work is done, the next due date is the completion date plus the interval."
      schema={schema}
      defaultValues={{
        target: schedule?.target.type ?? ('ASSET' as const),
        assetId: schedule?.assetId ?? '',
        categoryId: schedule?.categoryId ?? '',
        title: schedule?.title ?? '',
        checklist: schedule?.checklist ?? '',
        intervalDays: schedule?.intervalDays ?? 90,
        nextDueDate: schedule?.nextDueDate ?? today,
        leadDays: schedule?.leadDays ?? 3,
        priority: schedule?.priority ?? ('LOW' as const),
        assigneeId: schedule?.assignee?.id ?? '',
      }}
      submitLabel={editing ? 'Save schedule' : 'Create schedule'}
      successMessage={editing ? 'Schedule saved' : 'Schedule created'}
      onSubmit={async (v) => {
        const common = { title: v.title, checklist: v.checklist || undefined, intervalDays: v.intervalDays, nextDueDate: v.nextDueDate, leadDays: v.leadDays, priority: v.priority };
        if (schedule) await schedulesApi.update(schedule.id, { ...common, checklist: v.checklist || null, assigneeId: v.assigneeId || null });
        else await schedulesApi.create({ ...common, ...(v.target === 'ASSET' ? { assetId: v.assetId } : { categoryId: v.categoryId }), assigneeId: v.assigneeId || undefined });
        await qc.invalidateQueries({ queryKey: ['schedules'] });
      }}
    >
      {editing ? (
        <p className="rounded-control bg-surface-2 px-3 py-2 text-[13px]">
          {schedule.target.type === 'ASSET' ? 'Asset' : 'Category'}: <span className="font-medium">{schedule.target.label}</span>
        </p>
      ) : (
        <>
          <SelectField
            name="target"
            label="Applies to"
            required
            options={[
              { value: 'ASSET', label: 'One asset' },
              { value: 'CATEGORY', label: 'Every asset of a category' },
            ]}
            className="max-w-60"
          />
          <TargetFields assets={assets} categories={categories.data ?? []} />
        </>
      )}
      <TextField name="title" label="Title" required maxLength={150} placeholder="Quarterly air conditioner service" />
      <TextareaField name="checklist" label="Checklist" rows={4} maxLength={4000} hint="One step per line. It is copied onto every ticket the schedule raises." />
      <div className="grid gap-3 sm:grid-cols-3">
        <TextField name="intervalDays" label="Every (days)" type="number" inputMode="numeric" required />
        <TextField name="nextDueDate" label="Next due" type="date" required />
        <TextField name="leadDays" label="Lead days" type="number" inputMode="numeric" required hint="Ticket raised this early." />
      </div>
      <SelectField name="priority" label="Priority" required options={optionsOf(PRIORITIES)} className="max-w-48" />
      <SelectField
        name="assigneeId"
        label="Assignee"
        placeholder="Unassigned"
        options={[{ value: '', label: 'Unassigned' }, ...(assignees.data?.items ?? []).map((u) => ({ value: u.id, label: u.name }))]}
      />
    </DialogForm>
  );
}

async function assetsApiCategories() {
  const page = await api.get<unknown>('/categories', { pageSize: 100, 'filter[kind]': 'ASSET' });
  return toPage(page, (r) => ({ id: text(r.id), name: text(r.name) })).items;
}

function TargetFields({ assets, categories }: { assets: ReturnType<typeof useLookup<{ id: string; tag: string; model: string }>>; categories: { id: string; name: string }[] }) {
  const { control } = useFormContext();
  const target = useWatch({ control, name: 'target' });
  return target === 'CATEGORY' ? (
    <SelectField name="categoryId" label="Category" required placeholder="Choose a category" options={categories.map((c) => ({ value: c.id, label: c.name }))} />
  ) : (
    <ComboboxField name="assetId" label="Asset" required {...assets} placeholder="Search by tag or serial" />
  );
}

/** SCR-46: preventive maintenance plans per asset or category. A schedule is paused, never deleted. */
function Screen() {
  const qc = useQueryClient();
  const list = useListParams({ sort: { field: 'nextDueDate', direction: 'asc' } });
  const [editing, setEditing] = useState<Schedule | null | 'new'>(null);
  const query = useQuery({ queryKey: ['schedules', list.params], queryFn: () => schedulesApi.list(listQuery(list.params)), placeholderData: keepPreviousData });
  const toggle = async (s: Schedule) => {
    try {
      await schedulesApi.update(s.id, { active: !s.active });
      notify.success(s.active ? 'Schedule paused' : 'Schedule resumed');
      await qc.invalidateQueries({ queryKey: ['schedules'] });
    } catch (e) {
      notify.error(e);
    }
  };
  const columns: Column<Schedule>[] = [
    { key: 'title', header: 'Schedule', sortable: true, primary: true, cell: (r) => <span className="font-medium">{r.title}</span> },
    {
      key: 'target',
      header: 'Applies to',
      cell: (r) => (
        <span className="flex flex-col">
          <span>{r.target.label}</span>
          <span className="text-xs text-fg-muted">{r.target.type === 'ASSET' ? 'One asset' : 'Category'}</span>
        </span>
      ),
    },
    { key: 'intervalDays', header: 'Every', sortable: true, align: 'right', cell: (r) => <span className="tnum">{plural(r.intervalDays, 'day')}</span> },
    {
      key: 'nextDueDate',
      header: 'Next due',
      sortable: true,
      cell: (r) => (
        <span className="flex flex-col">
          <DateText value={r.nextDueDate} />
          <span className="text-xs text-fg-muted">
            Ticket on <DateText value={r.raiseOn} />
          </span>
        </span>
      ),
    },
    { key: 'lastRunDate', header: 'Last raised', hideOnCard: true, cell: (r) => <DateText value={r.lastRunDate} /> },
    { key: 'priority', header: 'Priority', cell: (r) => <StatusBadge value={r.priority} /> },
    { key: 'assignee', header: 'Assignee', hideOnCard: true, cell: (r) => r.assignee?.name ?? <span className="text-fg-subtle">Unassigned</span> },
    { key: 'active', header: 'State', cell: (r) => (r.active ? <Badge tone="success">Active</Badge> : <Badge>Paused</Badge>) },
  ];
  return (
    <>
      <PageHeader
        title="Maintenance schedules"
        description="Preventive plans. The daily job raises a ticket in the lead days before each due date."
        actions={
          <Can perm="tickets.manage">
            <Button variant="primary" leftIcon={<Plus className="size-3.5" aria-hidden />} onClick={() => setEditing('new')}>
              New schedule
            </Button>
          </Can>
        }
      />
      <MaintenanceNav />
      <DataTable
        caption="Maintenance schedules"
        columns={columns}
        query={query}
        list={list}
        rowKey={(r) => r.id}
        rowActions={(r) => [
          { key: 'edit', label: 'Edit', icon: <Pencil />, onSelect: () => setEditing(r) },
          { key: 'toggle', label: r.active ? 'Pause' : 'Resume', icon: r.active ? <Pause /> : <Play />, onSelect: () => void toggle(r) },
        ]}
        empty={{ title: 'No schedules', description: 'Add a plan to have preventive tickets raised for you.' }}
        toolbar={
          <>
            <SearchFilter list={list} placeholder="Search title, tag or category" />
            <SelectFilter
              list={list}
              name="active"
              label="State"
              options={[
                { value: 'true', label: 'Active' },
                { value: 'false', label: 'Paused' },
              ]}
            />
            <ClearFilters list={list} />
          </>
        }
      />
      <ScheduleDialog schedule={editing === 'new' ? null : editing} open={editing !== null} onOpenChange={(o) => !o && setEditing(null)} />
    </>
  );
}

export function SchedulesScreen() {
  return (
    <Suspense>
      <Screen />
    </Suspense>
  );
}
