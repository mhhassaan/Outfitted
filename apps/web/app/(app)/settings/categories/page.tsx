'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, MoreHorizontal, Pencil, Plus, RotateCcw, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { z } from 'zod';
import { CheckboxField, ComboboxField, Form, SelectField, TextField } from '@/components/forms/form';
import { Badge, Button, Card, CardBody, DropdownMenu, EmptyState, ErrorState, IconButton, PageHeader, Skeleton } from '@/components/ui';
import { categoriesApi, CATEGORY_KINDS, type CategoryNode } from '@/lib/api/master';
import { rolesApi } from '@/lib/api/admin';
import { useApiForm } from '@/lib/forms';
import { useCan } from '@/lib/session';
import { plural, sentenceCase } from '@/lib/utils';
import { ArchivedFilter, FormDrawer, ViewOnlyBanner, useArchiveFlow } from '../_components/kit';
import { filterTree, flatten, TreeList } from '../_components/tree';
import { useListParams } from '@/lib/hooks/use-url-state';

const num = (label: string, min: number, max: number, int = true) =>
  z
    .string()
    .trim()
    .refine(
      (v) => v === '' || (!Number.isNaN(Number(v)) && Number(v) >= min && Number(v) <= max && (!int || Number.isInteger(Number(v)))),
      `${label} must be ${int ? 'a whole number' : 'a number'} from ${min} to ${max}`,
    );

// Mirrors CreateCategoryBody (apps/api/src/master/categories/categories.dto.ts).
const schema = z
  .object({
    name: z.string().trim().min(2, 'Enter at least 2 characters').max(100, 'At most 100 characters'),
    kind: z.enum(CATEGORY_KINDS),
    parentId: z.string().optional(),
    usefulLifeMonths: num('Useful life', 1, 600),
    tagPrefix: z
      .string()
      .trim()
      .toUpperCase()
      .refine((v) => v === '' || /^[A-Z0-9]{2,6}$/.test(v), 'Use 2 to 6 letters or digits'),
    salvagePercent: num('Salvage percent', 0, 100, false),
    managedByRoleId: z.string().optional(),
    requiresDataWipe: z.boolean(),
    isLoanPoolEligible: z.boolean(),
    isDeskBound: z.boolean(),
    sortOrder: num('Sort order', 0, 100000),
  })
  .superRefine((v, ctx) => {
    if (v.kind === 'ASSET') {
      if (v.usefulLifeMonths === '') ctx.addIssue({ code: 'custom', path: ['usefulLifeMonths'], message: 'Enter the useful life in months' });
      if (v.tagPrefix === '') ctx.addIssue({ code: 'custom', path: ['tagPrefix'], message: 'Enter a tag prefix' });
    }
  });
type Values = z.input<typeof schema>;

const blank: Values = {
  name: '',
  kind: 'ASSET',
  parentId: '',
  usefulLifeMonths: '',
  tagPrefix: '',
  salvagePercent: '',
  managedByRoleId: '',
  requiresDataWipe: false,
  isLoanPoolEligible: false,
  isDeskBound: false,
  sortOrder: '',
};

function CategoryDrawer({ editing, parentId, nodes, onClose }: { editing: CategoryNode | null; parentId: string | null; nodes: CategoryNode[]; onClose: () => void }) {
  const qc = useQueryClient();
  const roles = useQuery({ queryKey: ['roles', 'all'], queryFn: rolesApi.list, staleTime: 60_000 });
  const flat = useMemo(() => flatten(nodes), [nodes]);
  const blocked = useMemo(() => {
    const s = new Set<string>();
    if (editing) for (const x of flatten([editing])) s.add(x.node.id);
    return s;
  }, [editing]);
  const parentOptions = flat.filter((x) => !blocked.has(x.node.id) && !x.node.archivedAt).map((x) => ({ value: x.node.id, label: `${'— '.repeat(x.depth)}${x.node.name}` }));
  const form = useApiForm(schema, {
    defaultValues: editing
      ? {
          name: editing.name,
          kind: editing.kind,
          parentId: editing.parentId ?? '',
          usefulLifeMonths: editing.usefulLifeMonths?.toString() ?? '',
          tagPrefix: editing.tagPrefix ?? '',
          salvagePercent: editing.salvagePercent ? String(Number(editing.salvagePercent)) : '',
          managedByRoleId: editing.managedByRoleId ?? '',
          requiresDataWipe: editing.requiresDataWipe,
          isLoanPoolEligible: editing.isLoanPoolEligible,
          isDeskBound: editing.isDeskBound,
          sortOrder: String(editing.sortOrder),
        }
      : { ...blank, parentId: parentId ?? '' },
  });
  const kind = form.watch('kind');
  const formId = 'category-form';
  return (
    <FormDrawer
      open
      onClose={onClose}
      title={editing ? 'Edit category' : parentId ? 'Add subcategory' : 'Add category'}
      formId={formId}
      submitting={form.formState.isSubmitting}
      dirty={form.formState.isDirty && !form.formState.isSubmitSuccessful}
    >
      <Form
        id={formId}
        form={form}
        guardUnsaved={false}
        successMessage={editing ? 'Category saved' : 'Category created'}
        className="flex flex-col gap-3"
        onSubmit={async (v) => {
          const asset = v.kind === 'ASSET';
          const body = {
            name: v.name.trim(),
            kind: v.kind,
            parentId: v.parentId || null,
            usefulLifeMonths: v.usefulLifeMonths === '' ? null : Number(v.usefulLifeMonths),
            tagPrefix: asset && v.tagPrefix ? v.tagPrefix.toUpperCase() : null,
            ...(v.salvagePercent !== '' ? { salvagePercent: Number(v.salvagePercent) } : {}),
            managedByRoleId: v.managedByRoleId || null,
            requiresDataWipe: v.requiresDataWipe,
            isLoanPoolEligible: v.isLoanPoolEligible,
            isDeskBound: v.isDeskBound,
            ...(v.sortOrder !== '' ? { sortOrder: Number(v.sortOrder) } : {}),
          };
          if (editing) await categoriesApi.update(editing.id, body);
          else await categoriesApi.create(body);
          await qc.invalidateQueries({ queryKey: ['categories'] });
          onClose();
        }}
      >
        <TextField name="name" label="Name" required maxLength={100} />
        <SelectField
          name="kind"
          label="Kind"
          required
          options={CATEGORY_KINDS.map((k) => ({ value: k, label: sentenceCase(k) }))}
          hint={editing ? 'Cannot change once item models or licenses exist.' : undefined}
        />
        <ComboboxField name="parentId" label="Parent category" options={parentOptions} placeholder="None (top level)" />
        {kind === 'ASSET' && (
          <>
            <div className="grid grid-cols-2 gap-3">
              <TextField name="usefulLifeMonths" label="Useful life (months)" required inputMode="numeric" hint="1 to 600" />
              <TextField name="salvagePercent" label="Salvage percent" inputMode="decimal" hint="0 to 100" />
            </div>
            <TextField name="tagPrefix" label="Tag prefix" required maxLength={6} hint="2 to 6 letters or digits, unique. Tags look like OFT-PRE-00001." />
            <p className="text-xs text-fg-subtle">Depreciation method: straight line.</p>
          </>
        )}
        <ComboboxField
          name="managedByRoleId"
          label="Managed by role"
          options={(roles.data?.items ?? []).filter((r) => !r.archived).map((r) => ({ value: r.id, label: r.name }))}
          loading={roles.isLoading}
          placeholder="Nobody in particular"
        />
        <TextField name="sortOrder" label="Sort order" inputMode="numeric" hint="Lower numbers come first." />
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-[13px] font-medium">Flags</legend>
          <CheckboxField name="isLoanPoolEligible" label="Shared pool eligible (can be loaned)" />
          <CheckboxField name="isDeskBound" label="Desk-bound" />
          <CheckboxField name="requiresDataWipe" label="Requires data wipe on return" />
        </fieldset>
      </Form>
    </FormDrawer>
  );
}

export default function CategoriesPage() {
  const manage = useCan('settings.manage');
  const list = useListParams();
  const archived = list.params.filters.archived?.[0] ?? 'false';
  const q = useQuery({ queryKey: ['categories', 'tree', archived], queryFn: () => categoriesApi.tree(archived === 'false' ? 'false' : 'all') });
  const [drawer, setDrawer] = useState<{ editing: CategoryNode | null; parentId: string | null } | null>(null);
  const [search, setSearch] = useState('');
  const flow = useArchiveFlow<CategoryNode>({
    noun: 'category',
    nameOf: (c) => c.name,
    archive: categoriesApi.archive,
    restore: categoriesApi.restore,
    invalidate: ['categories'],
    description: () => 'A category with active subcategories, item models or licenses cannot be archived.',
  });
  const nodes = q.data ?? [];
  const shown = useMemo(() => (archived === 'true' ? filterTree(nodes, (n) => !!n.archivedAt) : nodes), [nodes, archived]);
  const filtered = useMemo(
    () => (search.trim() ? filterTree(shown, (n) => n.name.toLowerCase().includes(search.trim().toLowerCase()) || (n.tagPrefix ?? '').toLowerCase() === search.trim().toLowerCase()) : shown),
    [shown, search],
  );
  const total = flatten(nodes).length;

  return (
    <>
      <PageHeader
        title="Categories"
        description="The category tree drives tags, depreciation, custom fields and who manages the stock."
        actions={
          manage && (
            <Button variant="primary" leftIcon={<Plus className="size-3.5" aria-hidden />} onClick={() => setDrawer({ editing: null, parentId: null })}>
              Add category
            </Button>
          )
        }
      />
      <ViewOnlyBanner manage="settings.manage" />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="relative min-w-48 flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-fg-subtle" aria-hidden />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search categories"
            aria-label="Search categories"
            className="h-8 w-full rounded-control border border-border-strong bg-surface pr-2 pl-8 text-[13px] placeholder:text-fg-subtle"
          />
        </div>
        <ArchivedFilter list={list} />
        {q.data && <span className="text-xs text-fg-muted">{plural(total, 'category', 'categories')}</span>}
      </div>
      <Card>
        <CardBody className="p-2">
          {q.isLoading ? (
            <div className="flex flex-col gap-2 p-2">
              {Array.from({ length: 8 }).map((_, i) => (
                <Skeleton key={i} className="h-7 w-full" />
              ))}
            </div>
          ) : q.error ? (
            <ErrorState error={q.error} onRetry={() => void q.refetch()} />
          ) : filtered.length === 0 ? (
            <EmptyState
              title={search ? 'No categories match' : archived === 'true' ? 'No archived categories' : 'No categories yet'}
              description={search ? 'Try a different search.' : manage ? 'Add the first category.' : undefined}
              action={
                manage && !search && archived !== 'true' ? (
                  <Button variant="primary" onClick={() => setDrawer({ editing: null, parentId: null })}>
                    Add category
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <TreeList
              label="Categories"
              nodes={filtered}
              forceOpen={!!search.trim()}
              render={(c) => (
                <>
                  <span className={c.archivedAt ? 'min-w-0 truncate text-[13px] text-fg-muted line-through' : 'min-w-0 truncate text-[13px] font-medium'} title={c.name}>
                    {c.name}
                  </span>
                  <Badge>{sentenceCase(c.kind)}</Badge>
                  {c.tagPrefix && <span className="hidden font-mono text-xs text-fg-muted sm:inline">{c.tagPrefix}</span>}
                  {c.isLoanPoolEligible && (
                    <Badge tone="info" className="hidden md:inline-flex">
                      Shared pool
                    </Badge>
                  )}
                  {c.isDeskBound && <Badge className="hidden md:inline-flex">Desk-bound</Badge>}
                  {c.archivedAt && <Badge tone="neutral">Archived</Badge>}
                  <span className="flex-1" />
                  {manage && (
                    <DropdownMenu
                      trigger={
                        <IconButton label={`Actions for ${c.name}`} size="sm">
                          <MoreHorizontal className="size-4" aria-hidden />
                        </IconButton>
                      }
                      entries={
                        c.archivedAt
                          ? [{ key: 'restore', label: 'Restore', icon: <RotateCcw className="size-3.5" aria-hidden />, onSelect: () => flow.restore(c) }]
                          : [
                              { key: 'edit', label: 'Edit', icon: <Pencil className="size-3.5" aria-hidden />, onSelect: () => setDrawer({ editing: c, parentId: null }) },
                              { key: 'add', label: 'Add subcategory', icon: <Plus className="size-3.5" aria-hidden />, onSelect: () => setDrawer({ editing: null, parentId: c.id }) },
                              'separator',
                              { key: 'archive', label: 'Archive', danger: true, icon: <Archive className="size-3.5" aria-hidden />, onSelect: () => flow.ask(c) },
                            ]
                      }
                    />
                  )}
                </>
              )}
            />
          )}
        </CardBody>
      </Card>
      {drawer && <CategoryDrawer key={drawer.editing?.id ?? `new-${drawer.parentId}`} editing={drawer.editing} parentId={drawer.parentId} nodes={nodes} onClose={() => setDrawer(null)} />}
      {flow.dialog}
    </>
  );
}
