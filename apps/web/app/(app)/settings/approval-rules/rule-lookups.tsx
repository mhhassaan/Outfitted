'use client';

import { useQuery } from '@tanstack/react-query';
import { Controller, useFormContext, type FieldValues, type Path } from 'react-hook-form';
import { useMemo } from 'react';
import { Field, Select, type SelectOption } from '@/components/ui';
import { categoriesApi, departmentsApi } from '@/lib/api/master';
import { rolesApi } from '@/lib/api/admin';
import { requestsApi } from '@/lib/api/requests';

export const ANY = '__any';

/** Reference data of the builder: a few dozen rows each, loaded once. */
export function useRuleLookups() {
  const roles = useQuery({ queryKey: ['rule-lookups', 'roles'], queryFn: rolesApi.list, staleTime: 60_000 });
  const departments = useQuery({ queryKey: ['rule-lookups', 'departments'], queryFn: departmentsApi.all, staleTime: 60_000 });
  const categories = useQuery({ queryKey: ['rule-lookups', 'categories'], queryFn: () => categoriesApi.all(100), staleTime: 60_000 });
  const types = useQuery({ queryKey: ['request-types', 'active'], queryFn: requestsApi.types, staleTime: 60_000 });
  return useMemo(
    () => ({
      loading: roles.isLoading || departments.isLoading || categories.isLoading || types.isLoading,
      roles: (roles.data?.items ?? []).filter((r) => !r.archived).map((r) => ({ value: r.id, label: r.name })),
      departments: (departments.data?.items ?? []).map((d) => ({ value: d.id, label: d.name })),
      categories: (categories.data?.items ?? []).map((c) => ({ value: c.id, label: c.name })),
      types: (types.data ?? []).map((t) => ({ value: t.id, label: t.name || t.code })),
    }),
    [roles.data, roles.isLoading, departments.data, departments.isLoading, categories.data, categories.isLoading, types.data, types.isLoading],
  );
}

/** A select whose first choice is "Any": stores '' for it. */
export function OptionalSelectField<T extends FieldValues>({
  name,
  label,
  options,
  anyLabel = 'Any',
  hint,
}: {
  name: Path<T>;
  label: string;
  options: SelectOption[];
  anyLabel?: string;
  hint?: string;
}) {
  const { control } = useFormContext();
  return (
    <Field label={label} hint={hint}>
      {({ id, describedBy }) => (
        <Controller
          control={control}
          name={name}
          render={({ field }) => (
            <Select
              id={id}
              aria-describedby={describedBy}
              value={field.value ? (field.value as string) : ANY}
              onValueChange={(v) => field.onChange(!v || v === ANY ? '' : v)}
              options={[{ value: ANY, label: anyLabel }, ...options]}
            />
          )}
        />
      )}
    </Field>
  );
}
