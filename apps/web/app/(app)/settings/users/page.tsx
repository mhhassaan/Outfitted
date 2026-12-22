'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { KeyRound, LogOut, Plus, ShieldCheck, Unlock, UserX, Upload } from 'lucide-react';
import Link from 'next/link';
import { Suspense, useState } from 'react';
import { z } from 'zod';
import { ComboboxField, Form, SelectField, TextField } from '@/components/forms/form';
import { ClearFilters, DataTable, SearchFilter, type Column } from '@/components/data-table';
import { TempPasswordDialog } from '@/components/domain';
import { Badge, Button, DateText, PageHeader, ReasonDialog, Select, Skeleton, StatusBadge, notify } from '@/components/ui';
import { api, listOptions } from '@/lib/api';
import { EMPLOYMENT_TYPES, rolesApi, usersApi, type UserRow } from '@/lib/api/admin';
import { departmentsApi, type Location } from '@/lib/api/master';
import { errorMessage } from '@/lib/api/errors';
import type { Page } from '@/lib/api/types';
import { useApiForm } from '@/lib/forms';
import { useListParams, useUrlState } from '@/lib/hooks/use-url-state';
import { useCan } from '@/lib/session';
import { sentenceCase } from '@/lib/utils';
import { FormDrawer, nullIfEmpty } from '../_components/kit';
import { RolesDialog } from './roles-dialog';

const ADMIN_ROLES = ['SYSTEM_ADMIN', 'SUPER_ADMIN'];

// Mirrors CreateUserBody (users.dto.ts).
const schema = z
  .object({
    name: z.string().trim().min(2, 'Enter at least 2 characters').max(100, 'At most 100 characters'),
    email: z.string().trim().min(1, 'Enter an email').max(254, 'At most 254 characters').email('Enter a valid email'),
    employeeCode: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9-]{3,20}$/, '3 to 20 letters, digits or hyphen'),
    departmentId: z.string(),
    managerId: z.string(),
    floorLocationId: z.string().min(1, 'Choose the floor'),
    jobTitle: z.string().max(120, 'At most 120 characters'),
    phone: z.string().refine((v) => v.trim() === '' || /^[0-9 +-]{7,20}$/.test(v.trim()), 'Use 7 to 20 digits, spaces, plus or hyphen'),
    joinedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose the start date'),
    employmentType: z.enum(EMPLOYMENT_TYPES),
    contractEndsAt: z.string(),
    roleIds: z.array(z.string()),
  })
  .superRefine((v, ctx) => {
    if (v.employmentType !== 'EMPLOYEE') {
      if (!v.contractEndsAt) ctx.addIssue({ code: 'custom', path: ['contractEndsAt'], message: 'Enter the contract end date' });
      else if (v.joinedAt && v.contractEndsAt < v.joinedAt) ctx.addIssue({ code: 'custom', path: ['contractEndsAt'], message: 'The end date must be on or after the start date' });
    }
  });

function CreateDrawer({ onClose, onCreated }: { onClose: () => void; onCreated: (u: UserRow, password?: string) => void }) {
  const qc = useQueryClient();
  const canRoles = useCan('users.manage');
  const [mtext, setMtext] = useState('');
  const depts = useQuery({ queryKey: ['departments', 'all'], queryFn: departmentsApi.all, staleTime: 60_000 });
  const floors = useQuery({ queryKey: ['locations', 'floors'], queryFn: () => api.get<Page<Location>>('/locations', { 'filter[type]': 'FLOOR', pageSize: 100, sort: 'path:asc' }), staleTime: 60_000 });
  const managers = useQuery({
    queryKey: ['users', 'managers', mtext],
    queryFn: () => api.get<Page<UserRow>>('/users', { q: mtext, status: 'ACTIVE', pageSize: 20 }),
    placeholderData: (p) => p,
    staleTime: 30_000,
  });
  const roles = useQuery({ queryKey: ['roles', 'all'], queryFn: rolesApi.list, enabled: canRoles, staleTime: 60_000 });
  const form = useApiForm(schema, {
    defaultValues: {
      name: '',
      email: '',
      employeeCode: '',
      departmentId: '',
      managerId: '',
      floorLocationId: '',
      jobTitle: '',
      phone: '',
      joinedAt: new Date().toISOString().slice(0, 10),
      employmentType: 'EMPLOYEE',
      contractEndsAt: '',
      roleIds: [],
    },
  });
  const type = form.watch('employmentType');
  const chosen = form.watch('roleIds');
  const grantable = (roles.data?.items ?? []).filter((r) => !r.archived && !ADMIN_ROLES.includes(r.code));
  return (
    <FormDrawer
      open
      onClose={onClose}
      title="Create user"
      description="A one-time temporary password is generated. The person must change it at first sign-in."
      submitLabel="Create user"
      formId="user-form"
      submitting={form.formState.isSubmitting}
      dirty={form.formState.isDirty && !form.formState.isSubmitSuccessful}
    >
      <Form
        id="user-form"
        form={form}
        guardUnsaved={false}
        className="flex flex-col gap-3"
        onSubmit={async (v) => {
          const r = await usersApi.create({
            name: v.name.trim(),
            email: v.email.trim(),
            employeeCode: v.employeeCode.trim(),
            floorLocationId: v.floorLocationId,
            joinedAt: v.joinedAt,
            employmentType: v.employmentType,
            ...(v.departmentId ? { departmentId: v.departmentId } : {}),
            ...(v.managerId ? { managerId: v.managerId } : {}),
            ...(nullIfEmpty(v.jobTitle) ? { jobTitle: v.jobTitle.trim() } : {}),
            ...(nullIfEmpty(v.phone) ? { phone: v.phone.trim() } : {}),
            ...(v.employmentType !== 'EMPLOYEE' && v.contractEndsAt ? { contractEndsAt: v.contractEndsAt } : {}),
            ...(canRoles && v.roleIds.length ? { roleIds: v.roleIds } : {}),
          });
          await qc.invalidateQueries({ queryKey: ['users'] });
          onCreated(r.user, r.temporaryPassword);
        }}
      >
        <TextField name="name" label="Full name" required maxLength={100} autoComplete="off" />
        <TextField name="email" label="Email" type="email" required maxLength={254} autoComplete="off" />
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField name="employeeCode" label="Employee code" required maxLength={20} hint="For example E-1042" />
          <TextField name="jobTitle" label="Job title" maxLength={120} />
          <TextField name="phone" label="Phone" maxLength={20} autoComplete="off" />
          <TextField name="joinedAt" label="Start date" type="date" required />
        </div>
        <SelectField name="employmentType" label="Employment type" required options={EMPLOYMENT_TYPES.map((t) => ({ value: t, label: sentenceCase(t) }))} />
        {type !== 'EMPLOYEE' && <TextField name="contractEndsAt" label="Contract ends" type="date" required />}
        <ComboboxField name="departmentId" label="Department" options={(depts.data?.items ?? []).map((d) => ({ value: d.id, label: d.name }))} loading={depts.isLoading} />
        <ComboboxField
          name="managerId"
          label="Manager"
          options={(managers.data?.items ?? []).map((u) => ({ value: u.id, label: u.name, description: u.employeeCode }))}
          onSearch={setMtext}
          loading={managers.isFetching}
          hint="An active user."
        />
        <ComboboxField name="floorLocationId" label="Floor" required options={(floors.data?.items ?? []).map((f) => ({ value: f.id, label: f.path }))} loading={floors.isLoading} />
        {canRoles && (
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-[13px] font-medium">Roles</legend>
            {roles.isLoading ? (
              <Skeleton className="h-16 w-full" />
            ) : (
              <div className="grid gap-1.5 sm:grid-cols-2">
                {grantable.map((r) => (
                  <label key={r.id} className="flex cursor-pointer items-center gap-2 text-[13px]">
                    <input
                      type="checkbox"
                      className="size-4 accent-[var(--accent)]"
                      checked={chosen.includes(r.id)}
                      onChange={(e) => form.setValue('roleIds', e.target.checked ? [...chosen, r.id] : chosen.filter((x) => x !== r.id), { shouldDirty: true })}
                    />
                    {r.name}
                  </label>
                ))}
              </div>
            )}
            <p className="text-xs text-fg-subtle">Administrator roles are changed through a two-person request, not here. With no role chosen the person is an employee.</p>
          </fieldset>
        )}
      </Form>
    </FormDrawer>
  );
}

type ActionKind = 'unlock' | 'reset' | 'deactivate' | 'revoke';
const COPY: Record<ActionKind, { title: (n: string) => string; description: string; confirm: string; destructive: boolean }> = {
  unlock: { title: (n) => `Unlock ${n}?`, description: 'Clears the failed sign-in counters so the person can try again.', confirm: 'Unlock account', destructive: false },
  reset: {
    title: (n) => `Reset the password of ${n}?`,
    description: 'A new temporary password is issued and all sessions end. The person must change it at next sign-in.',
    confirm: 'Reset password',
    destructive: true,
  },
  deactivate: {
    title: (n) => `Deactivate ${n}?`,
    description: 'The account is kept, never deleted. Sessions end at once. Refused for the last administrator.',
    confirm: 'Deactivate user',
    destructive: true,
  },
  revoke: { title: (n) => `Sign ${n} out everywhere?`, description: 'Every session of this person ends.', confirm: 'Sign out everywhere', destructive: true },
};

function UsersInner() {
  const manage = useCan('users.manage');
  const qc = useQueryClient();
  const list = useListParams({ sort: { field: 'name', direction: 'asc' } });
  const url = useUrlState();
  const status = url.get('status') ?? '';
  const role = url.get('role') ?? '';
  const emp = url.get('employmentType') ?? '';
  const locked = url.get('locked') ?? '';
  const dept = url.get('departmentId') ?? '';
  const extra = { ...(status && { status }), ...(role && { role }), ...(emp && { employmentType: emp }), ...(locked && { locked }), ...(dept && { departmentId: dept }) };
  const query = useQuery(listOptions<UserRow>(['users'], '/users', list.params, extra));
  const depts = useQuery({ queryKey: ['departments', 'all'], queryFn: departmentsApi.all, staleTime: 60_000 });
  const roles = useQuery({ queryKey: ['roles', 'all'], queryFn: rolesApi.list, staleTime: 60_000 });
  const [creating, setCreating] = useState(false);
  const [pw, setPw] = useState<{ name: string; password?: string } | null>(null);
  const [action, setAction] = useState<{ kind: ActionKind; user: UserRow } | null>(null);
  const [blocked, setBlocked] = useState<string | null>(null);
  const [rolesFor, setRolesFor] = useState<UserRow | null>(null);

  const run = useMutation({
    mutationFn: async ({ kind, user, reason }: { kind: ActionKind; user: UserRow; reason: string }) => {
      if (kind === 'unlock') return usersApi.unlock(user.id, reason);
      if (kind === 'deactivate') return usersApi.deactivate(user.id, reason);
      if (kind === 'revoke') return usersApi.revokeSessions(user.id, reason);
      return usersApi.resetPassword(user.id, reason);
    },
    onSuccess: (res, v) => {
      setAction(null);
      void qc.invalidateQueries({ queryKey: ['users'] });
      if (v.kind === 'reset') {
        const r = res as { temporaryPassword?: string; status: string };
        if (r.status === 'PENDING_CONFIRMATION') notify.info('A second administrator must confirm this reset before it takes effect.');
        else setPw({ name: v.user.name, password: r.temporaryPassword });
      } else notify.success(v.kind === 'unlock' ? 'Account unlocked' : v.kind === 'deactivate' ? 'User deactivated' : 'Signed out everywhere');
    },
    onError: (e) => setBlocked(errorMessage(e)),
  });

  const deptName = (id: string | null) => depts.data?.items.find((d) => d.id === id)?.name;
  const columns: Column<UserRow>[] = [
    {
      key: 'name',
      header: 'Person',
      sortable: true,
      primary: true,
      cell: (r) => (
        <div className="min-w-0 max-w-72">
          <p className="truncate font-medium" title={r.name}>
            {r.name}
          </p>
          <p className="truncate text-xs text-fg-subtle" title={r.email}>
            {r.email}
          </p>
        </div>
      ),
    },
    { key: 'employeeCode', header: 'Code', sortable: true, cell: (r) => <span className="font-mono text-xs">{r.employeeCode}</span> },
    { key: 'department', header: 'Department', cell: (r) => deptName(r.departmentId) ?? <span className="text-fg-subtle">—</span> },
    {
      key: 'roles',
      header: 'Roles',
      cell: (r) => (
        <span className="flex max-w-60 flex-wrap gap-1">
          {r.roles.map((x) => (
            <Badge key={x.id}>{x.name}</Badge>
          ))}
        </span>
      ),
    },
    { key: 'type', header: 'Type', cell: (r) => sentenceCase(r.employmentType) },
    {
      key: 'status',
      header: 'Status',
      cell: (r) => (
        <span className="flex flex-wrap gap-1">
          <StatusBadge value={r.status} />
          {r.locked && <Badge tone="danger">Locked</Badge>}
          {r.mustChangePassword && <Badge tone="warning">Must change password</Badge>}
        </span>
      ),
    },
    { key: 'lastLoginAt', header: 'Last sign-in', hideOnCard: !0, cell: (r) => <DateText value={r.lastLoginAt} withTime /> },
  ];

  return (
    <>
      <PageHeader
        title="Users"
        description="Accounts, lock state, roles and temporary passwords."
        actions={
          <>
            <Link href="/imports/new?entity=users">
              <Button leftIcon={<Upload className="size-3.5" aria-hidden />}>Import users</Button>
            </Link>
            {manage && (
              <Button variant="primary" leftIcon={<Plus className="size-3.5" aria-hidden />} onClick={() => setCreating(true)}>
                Create user
              </Button>
            )}
          </>
        }
      />
      <DataTable
        caption="Users"
        columns={columns}
        query={query}
        list={list}
        rowKey={(r) => r.id}
        rowActions={(r) =>
          !manage
            ? []
            : [
                ...(r.locked
                  ? [
                      {
                        key: 'unlock',
                        label: 'Unlock',
                        icon: <Unlock className="size-3.5" aria-hidden />,
                        onSelect: () => {
                          setBlocked(null);
                          setAction({ kind: 'unlock', user: r });
                        },
                      },
                    ]
                  : []),
                ...(manage
                  ? [
                      {
                        key: 'roles',
                        label: 'Change roles',
                        icon: <ShieldCheck className="size-3.5" aria-hidden />,
                        onSelect: () => setRolesFor(r),
                      },
                    ]
                  : []),
                {
                  key: 'reset',
                  label: 'Reset password',
                  icon: <KeyRound className="size-3.5" aria-hidden />,
                  onSelect: () => {
                    setBlocked(null);
                    setAction({ kind: 'reset', user: r });
                  },
                },
                {
                  key: 'revoke',
                  label: 'Sign out everywhere',
                  icon: <LogOut className="size-3.5" aria-hidden />,
                  onSelect: () => {
                    setBlocked(null);
                    setAction({ kind: 'revoke', user: r });
                  },
                },
                ...(r.status !== 'INACTIVE'
                  ? [
                      {
                        key: 'deactivate',
                        label: 'Deactivate',
                        danger: true,
                        icon: <UserX className="size-3.5" aria-hidden />,
                        onSelect: () => {
                          setBlocked(null);
                          setAction({ kind: 'deactivate', user: r });
                        },
                      },
                    ]
                  : []),
              ]
        }
        empty={{
          title: 'No users yet',
          description: 'Create the first account.',
          action: manage ? (
            <Button variant="primary" onClick={() => setCreating(true)}>
              Create user
            </Button>
          ) : undefined,
        }}
        toolbar={
          <>
            <SearchFilter list={list} placeholder="Search name, code or email" />
            <Select
              aria-label="Status"
              className="w-32"
              value={status || null}
              placeholder="Status"
              onValueChange={(v) => url.set({ status: v, page: null })}
              options={[
                { value: 'ACTIVE', label: 'Active' },
                { value: 'NOTICE', label: 'On notice' },
                { value: 'INACTIVE', label: 'Inactive' },
              ]}
            />
            <Select
              aria-label="Role"
              className="w-40"
              value={role || null}
              placeholder="Role"
              onValueChange={(v) => url.set({ role: v, page: null })}
              options={(roles.data?.items ?? []).filter((r) => !r.archived).map((r) => ({ value: r.code, label: r.name }))}
            />
            <Select
              aria-label="Department"
              className="w-40"
              value={dept || null}
              placeholder="Department"
              onValueChange={(v) => url.set({ departmentId: v, page: null })}
              options={(depts.data?.items ?? []).map((d) => ({ value: d.id, label: d.name }))}
            />
            <Select
              aria-label="Employment type"
              className="w-36"
              value={emp || null}
              placeholder="Type"
              onValueChange={(v) => url.set({ employmentType: v, page: null })}
              options={EMPLOYMENT_TYPES.map((t) => ({ value: t, label: sentenceCase(t) }))}
            />
            <Select
              aria-label="Lock state"
              className="w-32"
              value={locked || null}
              placeholder="Lock state"
              onValueChange={(v) => url.set({ locked: v, page: null })}
              options={[
                { value: 'true', label: 'Locked' },
                { value: 'false', label: 'Not locked' },
              ]}
            />
            {(status || role || emp || locked || dept) && (
              <Button variant="ghost" onClick={() => url.set({ status: null, role: null, employmentType: null, locked: null, departmentId: null, page: null })}>
                Clear selections
              </Button>
            )}
            <ClearFilters list={list} />
          </>
        }
      />
      {creating && (
        <CreateDrawer
          onClose={() => setCreating(false)}
          onCreated={(u, password) => {
            setCreating(false);
            setPw({ name: u.name, password });
          }}
        />
      )}
      <TempPasswordDialog open={!!pw} onClose={() => setPw(null)} name={pw?.name ?? ''} password={pw?.password} />
      {rolesFor && <RolesDialog user={rolesFor} onClose={() => setRolesFor(null)} />}
      {action && (
        <ReasonDialog
          open
          onOpenChange={(o) => !o && setAction(null)}
          title={COPY[action.kind].title(action.user.name)}
          description={
            <>
              {COPY[action.kind].description}
              {blocked && (
                <span role="alert" className="mt-2 block rounded-control bg-danger-bg p-2 text-danger-fg">
                  {blocked}
                </span>
              )}
            </>
          }
          confirmLabel={COPY[action.kind].confirm}
          destructive={COPY[action.kind].destructive}
          loading={run.isPending}
          onConfirm={async (reason) => {
            await run.mutateAsync({ kind: action.kind, user: action.user, reason }).catch(() => undefined);
          }}
        />
      )}
    </>
  );
}

export default function UsersPage() {
  return (
    <Suspense fallback={<Skeleton className="h-96 w-full" />}>
      <UsersInner />
    </Suspense>
  );
}
