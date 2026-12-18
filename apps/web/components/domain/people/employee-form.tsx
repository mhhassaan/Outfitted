'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { useWatch } from 'react-hook-form';
import { z } from 'zod';
import { ComboboxField, Form, SelectField, TextareaField, TextField } from '@/components/forms/form';
import { Button, Card, CardBody, Checkbox } from '@/components/ui';
import { EMPLOYMENT_TYPES, lookupsApi, usersApi, type CreateUserBody, type UserRecord } from '@/lib/api/people';
import { useApiForm } from '@/lib/forms';
import { useCan } from '@/lib/session';
import { sentenceCase } from '@/lib/utils';
import { PasswordOnceDialog } from './password-once-dialog';
import { useDepartments, useFloors, usePersonSearch, useVacantDesks } from './shared';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
// Mirrors CreateUserBody / UpdateUserBody in apps/api/src/users/users.dto.ts.
const schema = z
  .object({
    name: z.string().trim().min(2, 'Enter at least 2 characters').max(100, 'At most 100 characters'),
    email: z.string().trim().email('Enter a valid email address').max(254),
    employeeCode: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9-]{3,20}$/, '3 to 20 letters, digits or hyphens'),
    employmentType: z.enum(EMPLOYMENT_TYPES),
    contractEndsAt: z.string().regex(DATE, 'Pick a date').or(z.literal('')),
    departmentId: z.string(),
    managerId: z.string(),
    floorLocationId: z.string().min(1, 'Choose a floor'),
    deskLocationId: z.string(),
    jobTitle: z.string().max(120, 'At most 120 characters'),
    phone: z
      .string()
      .regex(/^[0-9 +-]{7,20}$/, 'Digits, spaces, + and - only, 7 to 20 characters')
      .or(z.literal('')),
    joinedAt: z.string().regex(DATE, 'Pick a date'),
    roleIds: z.array(z.string()),
    reason: z.string().max(1000),
  })
  .superRefine((v, ctx) => {
    if (v.employmentType !== 'EMPLOYEE' && !v.contractEndsAt) ctx.addIssue({ code: 'custom', path: ['contractEndsAt'], message: 'A contract end date is required for this type' });
    if (v.contractEndsAt && v.joinedAt && v.contractEndsAt < v.joinedAt) ctx.addIssue({ code: 'custom', path: ['contractEndsAt'], message: 'The contract cannot end before the start date' });
  });
type Values = z.input<typeof schema>;

const blank = (v: string) => (v === '' ? undefined : v);

export function EmployeeForm({ existing }: { existing?: UserRecord }) {
  const router = useRouter();
  const qc = useQueryClient();
  const depts = useDepartments();
  const floors = useFloors();
  const mgr = usePersonSearch({ status: 'ACTIVE' });
  const canRoles = useCan('users.manage');
  const roles = useQuery({ queryKey: ['lookups', 'roles'], queryFn: () => lookupsApi.roles(), enabled: canRoles, staleTime: 5 * 60_000 });
  const [created, setCreated] = useState<{ name: string; password?: string; id: string } | null>(null);
  const mgrCurrent = useQuery({ queryKey: ['users', existing?.managerId], queryFn: () => usersApi.get(existing?.managerId as string), enabled: !!existing?.managerId });

  const form = useApiForm(schema, {
    defaultValues: {
      name: existing?.name ?? '',
      email: existing?.email ?? '',
      employeeCode: existing?.employeeCode ?? '',
      employmentType: existing?.employmentType ?? 'EMPLOYEE',
      contractEndsAt: existing?.contractEndsAt ?? '',
      departmentId: existing?.departmentId ?? '',
      managerId: existing?.managerId ?? '',
      floorLocationId: existing?.floorLocationId ?? '',
      deskLocationId: existing?.deskLocationId ?? '',
      jobTitle: existing?.jobTitle ?? '',
      phone: existing?.phone ?? '',
      joinedAt: existing?.joinedAt ?? new Date().toISOString().slice(0, 10),
      roleIds: existing?.roles.map((r) => r.id) ?? [],
      reason: '',
    },
  });
  const floor = useWatch({ control: form.control, name: 'floorLocationId' });
  const type = useWatch({ control: form.control, name: 'employmentType' });
  const contractEnd = useWatch({ control: form.control, name: 'contractEndsAt' });
  const roleIds = useWatch({ control: form.control, name: 'roleIds' }) ?? [];
  const desks = useVacantDesks(floor || undefined);
  const deskOptions = useMemo(() => {
    const list = [{ value: '', label: 'No desk' }, ...desks.options];
    if (existing?.deskLocationId && !list.some((o) => o.value === existing.deskLocationId)) list.push({ value: existing.deskLocationId, label: 'Current desk' });
    return list;
  }, [desks.options, existing?.deskLocationId]);

  // A reason is needed when roles, type or contract end change (UpdateUserBody.reason).
  const needsReason =
    !!existing &&
    (type !== existing.employmentType ||
      (contractEnd || null) !== existing.contractEndsAt ||
      [...roleIds].sort().join() !==
        existing.roles
          .map((r) => r.id)
          .sort()
          .join());
  const roleList = Array.isArray(roles.data?.items) ? roles.data.items.filter((r) => r.code !== 'SYSTEM_ADMIN' && r.code !== 'SUPER_ADMIN') : [];

  const submit = async (v: z.output<typeof schema>) => {
    if (existing) {
      if (needsReason && v.reason.trim().length < 10) {
        form.setError('reason', { type: 'validate', message: 'Give a reason of at least 10 characters' }, { shouldFocus: true });
        throw new Error('A reason is required for this change');
      }
      const body: Record<string, unknown> = {
        name: v.name,
        email: v.email,
        employeeCode: v.employeeCode,
        departmentId: v.departmentId || null,
        managerId: v.managerId || null,
        floorLocationId: v.floorLocationId,
        deskLocationId: v.deskLocationId || null,
        jobTitle: v.jobTitle || null,
        phone: v.phone || null,
        joinedAt: v.joinedAt,
        employmentType: v.employmentType,
        contractEndsAt: v.contractEndsAt || null,
      };
      if (canRoles) body.roleIds = v.roleIds;
      if (needsReason) body.reason = v.reason.trim();
      await usersApi.update(existing.id, body);
      await qc.invalidateQueries({ queryKey: ['employees'] });
      form.reset(v);
      router.push(`/employees/${existing.id}`);
      return;
    }
    const body: CreateUserBody = {
      name: v.name,
      email: v.email,
      employeeCode: v.employeeCode,
      employmentType: v.employmentType,
      contractEndsAt: blank(v.contractEndsAt),
      departmentId: blank(v.departmentId),
      managerId: blank(v.managerId),
      floorLocationId: v.floorLocationId,
      deskLocationId: blank(v.deskLocationId),
      jobTitle: blank(v.jobTitle),
      phone: blank(v.phone),
      joinedAt: v.joinedAt,
      roleIds: canRoles && v.roleIds.length ? v.roleIds : undefined,
    };
    const r = await usersApi.create(body);
    await qc.invalidateQueries({ queryKey: ['employees'] });
    form.reset(v);
    setCreated({ name: r.user.name, password: r.temporaryPassword, id: r.user.id });
  };

  return (
    <>
      <Card className="max-w-3xl">
        <CardBody>
          <Form form={form} className="flex flex-col gap-5" onSubmit={submit} successMessage={existing ? 'Employee saved' : 'Employee created'}>
            <fieldset className="grid gap-3 sm:grid-cols-2">
              <legend className="mb-2 text-sm font-semibold">Identity</legend>
              <TextField name="name" label="Full name" required autoComplete="off" />
              <TextField name="email" label="Work email" type="email" required autoComplete="off" />
              <TextField name="employeeCode" label="Employee code" required hint="3 to 20 letters, digits or hyphens. Unique." />
              <TextField name="jobTitle" label="Job title" />
              <TextField name="phone" label="Phone" inputMode="numeric" />
            </fieldset>
            <fieldset className="grid gap-3 sm:grid-cols-2">
              <legend className="mb-2 text-sm font-semibold">Employment</legend>
              <SelectField name="employmentType" label="Employment type" required options={EMPLOYMENT_TYPES.map((t) => ({ value: t, label: sentenceCase(t) }))} />
              <TextField name="joinedAt" label="Start date" type="date" required />
              {type !== 'EMPLOYEE' && <TextField name="contractEndsAt" label="Contract end date" type="date" required hint="Required for interns, contractors and consultants." />}
              <SelectField name="departmentId" label="Department" options={[{ value: '', label: 'None' }, ...depts.options]} />
              <ComboboxField
                name="managerId"
                label="Manager"
                options={mgr.options}
                onSearch={mgr.onSearch}
                loading={mgr.loading}
                placeholder="Search by name or code"
                selected={mgrCurrent.data ? { value: mgrCurrent.data.id, label: mgrCurrent.data.name } : undefined}
                hint="An active person. Leave empty only for the CEO."
              />
            </fieldset>
            <fieldset className="grid gap-3 sm:grid-cols-2">
              <legend className="mb-2 text-sm font-semibold">Location</legend>
              <SelectField name="floorLocationId" label="Floor" required options={floors.options} placeholder="Choose a floor" hint="The floor is its own field. A desk may be on another floor." />
              <SelectField name="deskLocationId" label="Desk" options={deskOptions} hint={floor ? 'Vacant desks on this floor.' : 'Choose a floor first.'} />
            </fieldset>
            {canRoles && (
              <fieldset className="flex flex-col gap-2">
                <legend className="mb-1 text-sm font-semibold">Roles</legend>
                <p className="text-xs text-fg-subtle">Administrator roles go through a two-person change and cannot be set here.</p>
                <div className="grid gap-2 sm:grid-cols-2">
                  {roleList.map((r) => (
                    <Checkbox
                      key={r.id}
                      label={r.name}
                      checked={roleIds.includes(r.id)}
                      onCheckedChange={(on) => form.setValue('roleIds', on ? [...roleIds, r.id] : roleIds.filter((x) => x !== r.id), { shouldDirty: true })}
                    />
                  ))}
                </div>
              </fieldset>
            )}
            {needsReason && (
              <TextareaField
                name="reason"
                label="Reason for the change"
                required
                hint="Roles, employment type and contract end are audited with your reason. At least 10 characters."
                rows={3}
                maxLength={1000}
              />
            )}
            <div className="flex flex-wrap justify-end gap-2 border-t border-border pt-4">
              <Button onClick={() => router.back()}>Cancel</Button>
              <Button type="submit" variant="primary" loading={form.formState.isSubmitting}>
                {existing ? 'Save changes' : 'Create employee'}
              </Button>
            </div>
          </Form>
        </CardBody>
      </Card>
      <PasswordOnceDialog
        open={created !== null}
        name={created?.name ?? ''}
        password={created?.password}
        onClose={() => {
          const id = created?.id;
          setCreated(null);
          router.push(`/employees/${id}/joiner`);
        }}
      />
    </>
  );
}

export type { Values };
