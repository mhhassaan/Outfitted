'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, Lock, Plus, Power, Search, Trash2, Users } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useMemo, useState } from 'react';
import { z } from 'zod';
import { RequireAccess } from '@/components/domain/require-access';
import { Form, TextField, TextareaField } from '@/components/forms/form';
import { Badge, Button, Card, CardBody, CardHeader, CardTitle, Dialog, EmptyState, ErrorState, Field, PageHeader, ReasonDialog, Select, Skeleton, Textarea, notify, LinkButton } from '@/components/ui';
import { Checkbox } from '@/components/ui/checkbox';
import { rolesApi, type Grant, type PermissionDef, type Role } from '@/lib/api/admin';
import type { Scope } from '@/lib/api/types';
import { UnsavedChangesGuard } from '@/components/forms/form';
import { errorMessage } from '@/lib/api/errors';
import { useApiForm } from '@/lib/forms';
import { useCan } from '@/lib/session';
import { cn, plural, sentenceCase } from '@/lib/utils';
import { ViewOnlyBanner } from '../_components/kit';

const SUPER = 'SUPER_ADMIN';

const newRole = z.object({
  name: z.string().trim().min(2, 'Enter at least 2 characters').max(80, 'At most 80 characters'),
  code: z
    .string()
    .trim()
    .refine((v) => v === '' || /^[A-Z][A-Z0-9_]{1,39}$/.test(v), 'Capital letters, digits and underscore, starting with a letter'),
  description: z.string().max(1000, 'At most 1,000 characters'),
  reason: z.string().trim().min(10, 'Give a reason of at least 10 characters').max(1000, 'At most 1,000 characters'),
});

function NewRoleDialog({ source, onClose, onDone }: { source: Role | null; onClose: () => void; onDone: (r: Role) => void }) {
  const form = useApiForm(newRole, { defaultValues: { name: source ? `${source.name} copy` : '', code: '', description: source?.description ?? '', reason: '' } });
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={source ? `Clone ${source.name}` : 'New role'}
      description={source ? 'Copies the permissions. Protected permissions are not copied.' : 'Starts with no permissions. Choose them after it is created.'}
    >
      <Form
        form={form}
        guardUnsaved={false}
        successMessage={source ? 'Role cloned' : 'Role created'}
        className="flex flex-col gap-3"
        onSubmit={async (v) => {
          const r = source
            ? await rolesApi.clone(source.id, { name: v.name.trim(), ...(v.description ? { description: v.description } : {}), reason: v.reason.trim() })
            : await rolesApi.create({ name: v.name.trim(), ...(v.code ? { code: v.code } : {}), ...(v.description ? { description: v.description } : {}), permissions: [], reason: v.reason.trim() });
          onDone(r);
        }}
      >
        <TextField name="name" label="Name" required maxLength={80} />
        {!source && <TextField name="code" label="Code" maxLength={40} hint="Capital letters and underscore. Made from the name when empty." />}
        <TextareaField name="description" label="Description" rows={2} maxLength={1000} />
        <TextareaField name="reason" label="Reason" required rows={2} maxLength={1000} hint="At least 10 characters. Kept in the audit log." />
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" loading={form.formState.isSubmitting}>
            {source ? 'Clone role' : 'Create role'}
          </Button>
        </div>
      </Form>
    </Dialog>
  );
}

function grantsMap(g: Grant[]): Record<string, Scope> {
  return Object.fromEntries(g.map((x) => [x.code, x.scope]));
}
const same = (a: Record<string, Scope>, b: Record<string, Scope>) => {
  const ka = Object.keys(a);
  return ka.length === Object.keys(b).length && ka.every((k) => b[k] === a[k]);
};

function Editor({ role, perms, canEdit, onChanged, onDeleted }: { role: Role; perms: PermissionDef[]; canEdit: boolean; onChanged: (r?: Role) => void; onDeleted: () => void }) {
  const original = useMemo(() => grantsMap(role.permissions), [role]);
  const [draft, setDraft] = useState<Record<string, Scope>>(original);
  const [name, setName] = useState(role.name);
  const [description, setDescription] = useState(role.description ?? '');
  const [filter, setFilter] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<'save' | 'clone' | 'deactivate' | 'delete' | null>(null);
  const isSuper = role.code === SUPER;
  const dirty = !same(draft, original) || name !== role.name || description !== (role.description ?? '');
  const editable = canEdit && !role.archived;

  useEffect(() => {
    setDraft(original);
    setName(role.name);
    setDescription(role.description ?? '');
    setError(null);
  }, [role, original]);

  const visible = perms.filter((p) => !p.protected || isSuper);
  const q = filter.trim().toLowerCase();
  const modules = useMemo(() => {
    const m = new Map<string, PermissionDef[]>();
    for (const p of visible) {
      if (q && !p.code.toLowerCase().includes(q) && !p.description.toLowerCase().includes(q) && !p.module.toLowerCase().includes(q)) continue;
      m.set(p.module, [...(m.get(p.module) ?? []), p]);
    }
    return [...m.entries()];
  }, [visible, q]);

  const toggle = (p: PermissionDef, on: boolean) =>
    setDraft((d) => {
      const n = { ...d };
      if (on) n[p.code] = p.scopesAllowed.includes('ALL') ? 'ALL' : p.scopesAllowed[p.scopesAllowed.length - 1];
      else delete n[p.code];
      return n;
    });

  const save = async (reason: string) => {
    setSaving(true);
    setError(null);
    try {
      const updated = await rolesApi.update(role.id, {
        ...(role.isSystem ? {} : { name: name.trim(), description }),
        permissions: Object.entries(draft).map(([code, scope]) => ({ code, scope })),
        reason,
      });
      notify.success('Role saved');
      setDialog(null);
      onChanged(updated);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  const act = useMutation({
    mutationFn: async ({ kind, reason }: { kind: 'deactivate' | 'delete'; reason: string }) => (kind === 'deactivate' ? rolesApi.deactivate(role.id, reason) : rolesApi.remove(role.id, reason)),
    onSuccess: (_d, v) => {
      notify.success(v.kind === 'delete' ? 'Role deleted' : 'Role deactivated');
      setDialog(null);
      if (v.kind === 'delete') onDeleted();
      else onChanged();
    },
    onError: (e) => setError(errorMessage(e)),
  });

  return (
    <Card>
      <UnsavedChangesGuard dirty={dirty} />
      <CardHeader className="flex-wrap">
        <div className="min-w-0">
          <CardTitle className="flex flex-wrap items-center gap-2 break-words">
            {role.name}
            <span className="font-mono text-xs font-normal text-fg-subtle">{role.code}</span>
            {role.isSystem && <Badge>System role</Badge>}
            {role.archived && <Badge tone="warning">Deactivated</Badge>}
          </CardTitle>
        </div>
        <div className="flex flex-wrap gap-2">
          <LinkButton href={`/settings/users?role=${encodeURIComponent(role.code)}`} size="sm" leftIcon={<Users className="size-3.5" aria-hidden />}>
            {plural(role.userCount, 'person', 'people')}
          </LinkButton>
          {canEdit && (
            <Button size="sm" leftIcon={<Copy className="size-3.5" aria-hidden />} onClick={() => setDialog('clone')}>
              Clone
            </Button>
          )}
          {canEdit && !role.isSystem && !role.archived && (
            <Button variant="caution" size="sm" leftIcon={<Power className="size-3.5" aria-hidden />} onClick={() => setDialog('deactivate')}>
              Deactivate
            </Button>
          )}
          {canEdit && !role.isSystem && (
            <Button size="sm" variant="danger" leftIcon={<Trash2 className="size-3.5" aria-hidden />} onClick={() => setDialog('delete')}>
              Delete
            </Button>
          )}
        </div>
      </CardHeader>
      <CardBody className="flex flex-col gap-4">
        {error && (
          <p role="alert" className="rounded-control border border-danger-border bg-danger-bg p-3 text-[13px] text-danger-fg">
            {error}
          </p>
        )}
        {role.isSystem && !isSuper && <p className="text-[13px] text-fg-muted">A system role keeps its name. Its permissions can be changed. Protected permissions stay with the Super Admin.</p>}
        {isSuper && (
          <p className="flex items-center gap-2 text-[13px] text-fg-muted">
            <Lock className="size-4" aria-hidden />
            The protected permissions are locked on this role.
          </p>
        )}
        {!role.isSystem && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Name" required>
              {({ id }) => (
                <input
                  id={id}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  disabled={!editable}
                  maxLength={80}
                  className="h-8 w-full rounded-control border border-border-strong bg-surface px-2.5 text-[13px] disabled:bg-surface-2 disabled:opacity-60"
                />
              )}
            </Field>
            <Field label="Description">{({ id }) => <Textarea id={id} rows={1} value={description} onChange={(e) => setDescription(e.target.value)} disabled={!editable} maxLength={1000} />}</Field>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-48 flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-fg-subtle" aria-hidden />
            <input
              type="search"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Find a permission"
              aria-label="Find a permission"
              className="h-8 w-full rounded-control border border-border-strong bg-surface pr-2 pl-8 text-[13px] placeholder:text-fg-subtle"
            />
          </div>
          <span className="tnum text-xs text-fg-muted">{plural(Object.keys(draft).length, 'permission')} granted</span>
        </div>
        {modules.length === 0 ? (
          <EmptyState title="No permissions match" description="Try a different search." />
        ) : (
          modules.map(([mod, list]) => {
            const granted = list.filter((p) => draft[p.code]).length;
            const grantable = list.filter((p) => !p.protected);
            return (
              <fieldset key={mod} className="rounded-card border border-border">
                <legend className="sr-only">{mod}</legend>
                <div className="flex items-center justify-between gap-2 border-b border-border bg-surface-2 px-3 py-1.5">
                  <h3 className="text-[13px] font-semibold">{mod}</h3>
                  <div className="flex items-center gap-3">
                    <span className="tnum text-xs text-fg-muted">
                      {granted} of {list.length}
                    </span>
                    {editable && grantable.length > 0 && (
                      <Checkbox
                        aria-label={`Grant all in ${mod}`}
                        checked={granted === grantable.length && grantable.length > 0}
                        indeterminate={granted > 0 && granted < grantable.length}
                        onCheckedChange={(on) => grantable.forEach((p) => toggle(p, on))}
                      />
                    )}
                  </div>
                </div>
                <ul className="divide-y divide-border">
                  {list.map((p) => {
                    const on = !!draft[p.code];
                    const locked = p.protected;
                    return (
                      <li key={p.code} className={cn('flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2', locked && 'bg-surface-2/60')}>
                        <Checkbox aria-label={`${p.code}: ${p.description}`} checked={on} onCheckedChange={(v) => toggle(p, v)} disabled={!editable || locked} />
                        <div className="min-w-0 flex-1">
                          <p className="flex flex-wrap items-center gap-1.5 text-[13px]">
                            <code className="font-mono text-xs font-medium">{p.code}</code>
                            {locked && <Badge icon={<Lock className="size-3" aria-hidden />}>Protected</Badge>}
                          </p>
                          <p className="max-w-[65ch] text-xs text-fg-muted">{p.description}</p>
                        </div>
                        {p.supportsScope && on && (
                          <Select
                            aria-label={`Scope of ${p.code}`}
                            className="w-28"
                            disabled={!editable}
                            value={draft[p.code]}
                            onValueChange={(v) => v && setDraft((d) => ({ ...d, [p.code]: v as Scope }))}
                            options={p.scopesAllowed.map((s) => ({ value: s, label: sentenceCase(s) }))}
                          />
                        )}
                      </li>
                    );
                  })}
                </ul>
              </fieldset>
            );
          })
        )}
        {editable && (
          <div className="sticky bottom-0 -mx-4 -mb-4 flex flex-wrap items-center gap-2 rounded-b-card border-t border-border bg-surface px-4 py-3">
            <Button variant="primary" disabled={!dirty || (!role.isSystem && name.trim().length < 2)} onClick={() => setDialog('save')}>
              Save changes
            </Button>
            <Button
              disabled={!dirty}
              onClick={() => {
                setDraft(original);
                setName(role.name);
                setDescription(role.description ?? '');
                setError(null);
              }}
            >
              Discard
            </Button>
            {dirty && <span className="text-xs text-fg-muted">Unsaved changes</span>}
          </div>
        )}
      </CardBody>
      <ReasonDialog
        open={dialog === 'save'}
        onOpenChange={(o) => !o && setDialog(null)}
        destructive={false}
        title={`Save changes to ${role.name}?`}
        description={`Affects ${plural(role.userCount, 'person', 'people')} holding this role, at once. The change is written to the audit log.`}
        confirmLabel="Save changes"
        loading={saving}
        onConfirm={save}
      />
      <ReasonDialog
        open={dialog === 'deactivate'}
        onOpenChange={(o) => !o && setDialog(null)}
        title={`Deactivate ${role.name}?`}
        description={`The role stops granting permissions to ${plural(role.userCount, 'person', 'people')}. People and history stay.`}
        confirmLabel="Deactivate role"
        loading={act.isPending}
        onConfirm={(reason) => act.mutate({ kind: 'deactivate', reason })}
      />
      <ReasonDialog
        open={dialog === 'delete'}
        onOpenChange={(o) => !o && setDialog(null)}
        title={`Delete ${role.name}?`}
        description={`Only a role nobody holds and nothing refers to can be deleted. Held by ${plural(role.userCount, 'person', 'people')} now. This cannot be undone.`}
        confirmLabel="Delete role"
        loading={act.isPending}
        onConfirm={(reason) => act.mutate({ kind: 'delete', reason })}
      />
      {dialog === 'clone' && (
        <NewRoleDialog
          source={role}
          onClose={() => setDialog(null)}
          onDone={(r) => {
            setDialog(null);
            onChanged(r);
          }}
        />
      )}
    </Card>
  );
}

function RolesInner() {
  const router = useRouter();
  const params = useSearchParams();
  const qc = useQueryClient();
  const canEdit = useCan('roles.manage');
  const roles = useQuery({ queryKey: ['roles', 'all'], queryFn: rolesApi.list });
  const perms = useQuery({ queryKey: ['permissions'], queryFn: rolesApi.permissions, staleTime: 5 * 60_000 });
  const [creating, setCreating] = useState(false);
  const items = roles.data?.items ?? [];
  const selectedId = params.get('role') ?? items[0]?.id ?? null;
  const selected = items.find((r) => r.id === selectedId) ?? null;
  const select = (id: string) => router.replace(`/settings/roles?role=${id}`, { scroll: false });
  const refresh = async (r?: Role) => {
    await qc.invalidateQueries({ queryKey: ['roles'] });
    if (r) select(r.id);
  };
  return (
    <>
      <PageHeader
        title="Roles and permissions"

        actions={
          canEdit && (
            <Button variant="primary" leftIcon={<Plus className="size-3.5" aria-hidden />} onClick={() => setCreating(true)}>
              New role
            </Button>
          )
        }
      />
      <ViewOnlyBanner manage="roles.manage" />
      {roles.error || perms.error ? (
        <ErrorState
          error={roles.error ?? perms.error}
          onRetry={() => {
            void roles.refetch();
            void perms.refetch();
          }}
        />
      ) : roles.isLoading || perms.isLoading ? (
        <div className="grid gap-4 lg:grid-cols-[16rem_1fr]">
          <Skeleton className="h-64" />
          <Skeleton className="h-96" />
        </div>
      ) : (
        <div className="flex flex-col gap-4 lg:grid lg:grid-cols-[16rem_minmax(0,1fr)] lg:items-start">
          <nav aria-label="Roles">
            <ul className="flex gap-1 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible">
              {items.map((r) => (
                <li key={r.id} className="shrink-0 lg:shrink">
                  <button
                    type="button"
                    onClick={() => select(r.id)}
                    aria-current={r.id === selected?.id ? 'true' : undefined}
                    className={cn(
                      'press flex w-full min-w-40 items-center justify-between gap-2 rounded-control border px-2.5 py-1.5 text-left transition-colors duration-100',
                      r.id === selected?.id ? 'border-accent bg-accent-soft' : 'border-border bg-surface hover:bg-surface-2',
                    )}
                  >
                    <span className="min-w-0">
                      <span className={cn('block truncate text-[13px] font-medium', r.archived && 'text-fg-muted line-through')}>{r.name}</span>
                      <span className="block truncate font-mono text-[11px] text-fg-subtle">{r.code}</span>
                    </span>
                    <span className="tnum shrink-0 text-xs text-fg-muted">{r.userCount}</span>
                  </button>
                </li>
              ))}
            </ul>
          </nav>
          {selected && perms.data ? (
            <Editor
              key={selected.id}
              role={selected}
              perms={perms.data}
              canEdit={canEdit}
              onChanged={(r) => void refresh(r)}
              onDeleted={() => {
                void refresh();
                router.replace('/settings/roles');
              }}
            />
          ) : (
            <EmptyState title="Choose a role" />
          )}
        </div>
      )}
      {creating && (
        <NewRoleDialog
          source={null}
          onClose={() => setCreating(false)}
          onDone={(r) => {
            setCreating(false);
            void refresh(r);
          }}
        />
      )}
    </>
  );
}

export default function RolesPage() {
  return (
    <RequireAccess perm={['roles.manage', 'settings.read']} title="Roles">
      <Suspense fallback={<Skeleton className="h-96 w-full" />}>
        <RolesInner />
      </Suspense>
    </RequireAccess>
  );
}
