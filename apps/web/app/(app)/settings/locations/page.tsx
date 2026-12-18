'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, FolderInput, MoreHorizontal, Pencil, Plus, RotateCcw, Search, Upload } from 'lucide-react';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { z } from 'zod';
import { Combobox } from '@/components/ui/combobox';
import { ComboboxField, Form, SelectField, TextField } from '@/components/forms/form';
import { Badge, Button, Card, CardBody, Dialog, DropdownMenu, EmptyState, ErrorState, IconButton, PageHeader, Skeleton, notify } from '@/components/ui';
import { LOCATION_TYPES, locationsApi, type LocationNode, type LocationType } from '@/lib/api/master';
import { errorMessage } from '@/lib/api/errors';
import { useApiForm } from '@/lib/forms';
import { useCan } from '@/lib/session';
import { plural, sentenceCase } from '@/lib/utils';
import { FormDrawer, ViewOnlyBanner, nullIfEmpty, useArchiveFlow } from '../_components/kit';
import { filterTree, flatten, TreeList } from '../_components/tree';

const CHILD_TYPE: Record<LocationType, LocationType> = { SITE: 'BUILDING', BUILDING: 'FLOOR', FLOOR: 'ROOM', ROOM: 'DESK', AREA: 'DESK', DESK: 'DESK' };

// Mirrors CreateLocationBody (locations.dto.ts).
const schema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Enter at least 2 characters')
    .max(100, 'At most 100 characters')
    .refine((v) => !v.includes('/'), 'The name must not contain "/"'),
  type: z.enum(LOCATION_TYPES),
  parentId: z.string(),
  code: z.string().max(30, 'At most 30 characters'),
  site: z.string().max(60, 'At most 60 characters'),
  floorNumber: z.string().refine((v) => v.trim() === '' || (/^-?\d+$/.test(v.trim()) && Number(v) >= -5 && Number(v) <= 200), 'Whole number from -5 to 200'),
});

function parentOptions(nodes: LocationNode[], excludeId?: string) {
  const blocked = new Set<string>();
  if (excludeId) {
    const self = flatten(nodes).find((x) => x.node.id === excludeId);
    if (self) for (const x of flatten([self.node])) blocked.add(x.node.id);
  }
  return flatten(nodes)
    .filter((x) => !blocked.has(x.node.id) && x.node.type !== 'DESK' && !x.node.archivedAt)
    .map((x) => ({ value: x.node.id, label: x.node.path, description: sentenceCase(x.node.type) }));
}

function LocationDrawer({ editing, parent, nodes, onClose }: { editing: LocationNode | null; parent: LocationNode | null; nodes: LocationNode[]; onClose: () => void }) {
  const qc = useQueryClient();
  const detail = useQuery({ queryKey: ['locations', 'one', editing?.id], queryFn: () => locationsApi.get(editing!.id), enabled: !!editing });
  const form = useApiForm(schema, {
    defaultValues: editing
      ? { name: editing.name, type: editing.type, parentId: editing.parentId ?? '', code: editing.code ?? '', site: editing.site, floorNumber: editing.floorNumber?.toString() ?? '' }
      : { name: '', type: parent ? CHILD_TYPE[parent.type] : 'SITE', parentId: parent?.id ?? '', code: '', site: '', floorNumber: parent?.floorNumber?.toString() ?? '' },
  });
  const type = form.watch('type');
  return (
    <FormDrawer
      open
      onClose={onClose}
      title={editing ? 'Edit location' : parent ? `Add inside ${parent.name}` : 'Add location'}
      formId="location-form"
      submitting={form.formState.isSubmitting}
      dirty={form.formState.isDirty && !form.formState.isSubmitSuccessful}
    >
      <Form
        id="location-form"
        form={form}
        guardUnsaved={false}
        successMessage={editing ? 'Location saved' : 'Location created'}
        className="flex flex-col gap-3"
        onSubmit={async (v) => {
          if (v.type !== 'SITE' && !v.parentId) {
            form.setError('parentId', { type: 'validate', message: 'Choose where this location sits. Only a site has no parent.' });
            throw new Error('Choose a parent location.');
          }
          const common = { name: v.name.trim(), type: v.type, parentId: v.parentId || null };
          if (editing) {
            await locationsApi.update(editing.id, {
              ...common,
              code: nullIfEmpty(v.code),
              ...(v.site.trim() ? { site: v.site.trim() } : {}),
              floorNumber: v.floorNumber.trim() === '' ? null : Number(v.floorNumber),
            });
          } else {
            await locationsApi.create({
              ...common,
              ...(v.code.trim() ? { code: v.code.trim() } : {}),
              ...(v.site.trim() ? { site: v.site.trim() } : {}),
              ...(v.floorNumber.trim() !== '' ? { floorNumber: Number(v.floorNumber) } : {}),
            });
          }
          await qc.invalidateQueries({ queryKey: ['locations'] });
          onClose();
        }}
      >
        <TextField name="name" label="Name" required maxLength={100} />
        <SelectField name="type" label="Type" required options={LOCATION_TYPES.map((t) => ({ value: t, label: sentenceCase(t) }))} />
        <ComboboxField
          name="parentId"
          label="Inside"
          required={type !== 'SITE'}
          options={parentOptions(nodes, editing?.id)}
          placeholder={type === 'SITE' ? 'None (a site is a top level place)' : 'Search places'}
          hint={editing ? 'Change this to move the location with everything inside it.' : undefined}
        />
        <div className="grid grid-cols-2 gap-3">
          <TextField name="code" label="Code" maxLength={30} />
          <TextField name="floorNumber" label="Floor number" inputMode="numeric" />
        </div>
        <TextField name="site" label="Site name" maxLength={60} hint="Defaults to the site it sits in." />
        {editing && (
          <div className="rounded-control bg-surface-2 p-2 text-[13px]">
            <p className="font-medium">Linked stock locations</p>
            {detail.isLoading ? (
              <p className="text-fg-subtle">Loading…</p>
            ) : detail.data?.stockLocations.length ? (
              <ul className="mt-1 list-disc pl-4">
                {detail.data.stockLocations.map((s) => (
                  <li key={s.id}>
                    {s.name} <span className="text-fg-subtle">({sentenceCase(s.kind)})</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-fg-subtle">None.</p>
            )}
          </div>
        )}
      </Form>
    </FormDrawer>
  );
}

function MoveDialog({ node, nodes, onClose }: { node: LocationNode; nodes: LocationNode[]; onClose: () => void }) {
  const qc = useQueryClient();
  const options = parentOptions(nodes, node.id);
  const [value, setValue] = useState<{ value: string; label: string } | null>(options.find((o) => o.value === node.parentId) ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Move ${node.name}`}
      description="Everything inside moves with it. Paths and the site name are updated."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            loading={busy}
            disabled={!value || value.value === node.parentId}
            onClick={async () => {
              setBusy(true);
              setError(null);
              try {
                await locationsApi.update(node.id, { parentId: value!.value });
                notify.success(`${node.name} moved`);
                await qc.invalidateQueries({ queryKey: ['locations'] });
                onClose();
              } catch (e) {
                setError(errorMessage(e));
              } finally {
                setBusy(false);
              }
            }}
          >
            Move
          </Button>
        </>
      }
    >
      <span className="mb-1 block text-[13px] font-medium">New parent</span>
      <Combobox aria-label="New parent" value={value} onValueChange={setValue} options={options} clearable={false} placeholder="Search places" />
      {error && (
        <p role="alert" className="mt-2 rounded-control bg-danger-bg p-2 text-[13px] text-danger-fg">
          {error}
        </p>
      )}
    </Dialog>
  );
}

export default function LocationsPage() {
  const manage = useCan('settings.manage');
  const q = useQuery({ queryKey: ['locations', 'tree'], queryFn: () => locationsApi.tree() });
  const [drawer, setDrawer] = useState<{ editing: LocationNode | null; parent: LocationNode | null } | null>(null);
  const [moving, setMoving] = useState<LocationNode | null>(null);
  const [search, setSearch] = useState('');
  const flow = useArchiveFlow<LocationNode>({
    noun: 'location',
    nameOf: (l) => l.path,
    archive: locationsApi.archive,
    restore: locationsApi.restore,
    invalidate: ['locations'],
    description: () => 'Locations with assets, open assignments, stock, users or active locations inside cannot be archived.',
  });
  const nodes = q.data ?? [];
  const total = flatten(nodes).length;
  const filtered = useMemo(
    () => (search.trim() ? filterTree(nodes, (n) => n.name.toLowerCase().includes(search.trim().toLowerCase()) || (n.code ?? '').toLowerCase().includes(search.trim().toLowerCase())) : nodes),
    [nodes, search],
  );
  const sliced = search.trim() ? filtered : nodes;

  return (
    <>
      <PageHeader
        title="Locations"
        description="Sites, buildings, floors, rooms and desks, up to six levels. Archived places are hidden from this tree."
        actions={
          manage && (
            <>
              <Link href="/imports/new?entity=locations">
                <Button leftIcon={<Upload className="size-3.5" aria-hidden />}>Import CSV</Button>
              </Link>
              <Button variant="primary" leftIcon={<Plus className="size-3.5" aria-hidden />} onClick={() => setDrawer({ editing: null, parent: null })}>
                Add location
              </Button>
            </>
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
            placeholder="Search by name or code"
            aria-label="Search locations"
            className="h-8 w-full rounded-control border border-border-strong bg-surface pr-2 pl-8 text-[13px] placeholder:text-fg-subtle"
          />
        </div>
        {q.data && <span className="text-xs text-fg-muted">{plural(total, 'location')}</span>}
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
          ) : sliced.length === 0 ? (
            <EmptyState
              title={search ? 'No locations match' : 'No locations yet'}
              description={search ? 'Try a different search.' : manage ? 'Add a site, then the buildings and floors inside it.' : undefined}
              action={
                manage && !search ? (
                  <Button variant="primary" onClick={() => setDrawer({ editing: null, parent: null })}>
                    Add location
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <TreeList
              label="Locations"
              nodes={sliced}
              openDepth={2}
              forceOpen={!!search.trim()}
              render={(l) => (
                <>
                  <span className="min-w-0 truncate text-[13px] font-medium" title={l.path}>
                    {l.name}
                  </span>
                  <Badge>{sentenceCase(l.type)}</Badge>
                  {l.code && <span className="hidden font-mono text-xs text-fg-muted sm:inline">{l.code}</span>}
                  {l.floorNumber !== null && l.type !== 'DESK' && <span className="tnum hidden text-xs text-fg-subtle md:inline">Floor {l.floorNumber}</span>}
                  {l.archivedAt && <Badge>Archived</Badge>}
                  <span className="flex-1" />
                  {manage && (
                    <DropdownMenu
                      trigger={
                        <IconButton label={`Actions for ${l.name}`} size="sm">
                          <MoreHorizontal className="size-4" aria-hidden />
                        </IconButton>
                      }
                      entries={
                        l.archivedAt
                          ? [{ key: 'restore', label: 'Restore', icon: <RotateCcw className="size-3.5" aria-hidden />, onSelect: () => flow.restore(l) }]
                          : [
                              { key: 'edit', label: 'Edit', icon: <Pencil className="size-3.5" aria-hidden />, onSelect: () => setDrawer({ editing: l, parent: null }) },
                              ...(l.type !== 'DESK'
                                ? [{ key: 'add', label: 'Add inside', icon: <Plus className="size-3.5" aria-hidden />, onSelect: () => setDrawer({ editing: null, parent: l }) }]
                                : []),
                              ...(l.type !== 'SITE' ? [{ key: 'move', label: 'Move…', icon: <FolderInput className="size-3.5" aria-hidden />, onSelect: () => setMoving(l) }] : []),
                              'separator' as const,
                              { key: 'archive', label: 'Archive', danger: true, icon: <Archive className="size-3.5" aria-hidden />, onSelect: () => flow.ask(l) },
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
      {drawer && <LocationDrawer key={drawer.editing?.id ?? `new-${drawer.parent?.id}`} editing={drawer.editing} parent={drawer.parent} nodes={nodes} onClose={() => setDrawer(null)} />}
      {moving && <MoveDialog node={moving} nodes={nodes} onClose={() => setMoving(null)} />}
      {flow.dialog}
    </>
  );
}
