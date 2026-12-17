'use client';

import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import type { FieldValues, Path } from 'react-hook-form';
import { ComboboxField } from '@/components/forms/form';
import { Combobox, type ComboboxOption } from '@/components/ui';
import { lookupsApi, type LocationLite, type ModelLite, type UserLite, type VendorLite } from '@/lib/api/assets';
import type { Page } from '@/lib/api/types';
import { useDebounced } from '@/lib/hooks/use-debounced';

/** Async options for a picker: debounced search against one list endpoint, first page of matches. */
function useLookup<T>(key: string, fetcher: (q: string) => Promise<Page<T>>, toOption: (row: T) => ComboboxOption, enabled = true) {
  const [text, setText] = useState('');
  const q = useDebounced(text, 250);
  const query = useQuery({ queryKey: ['lookup', key, q], queryFn: () => fetcher(q), staleTime: 30_000, enabled });
  const options = useMemo(() => (query.data?.items ?? []).map(toOption), [query.data]); // eslint-disable-line react-hooks/exhaustive-deps
  return { options, onSearch: setText, loading: query.isFetching };
}

export const userOption = (u: UserLite): ComboboxOption => ({ value: u.id, label: u.name, description: u.employeeCode });
export const locationOption = (l: LocationLite): ComboboxOption => ({ value: l.id, label: l.name, description: l.path.split('/').filter(Boolean).slice(0, -1).join(' / ') });
export const modelOption = (m: ModelLite): ComboboxOption => ({ value: m.id, label: [m.manufacturer, m.name].filter(Boolean).join(' '), description: m.categoryName });
export const vendorOption = (v: VendorLite): ComboboxOption => ({ value: v.id, label: v.name });

type FieldProps<T extends FieldValues> = { name: Path<T>; label: string; required?: boolean; hint?: React.ReactNode; selected?: ComboboxOption; className?: string };

export function UserField<T extends FieldValues>(p: FieldProps<T>) {
  const l = useLookup('users', lookupsApi.users, userOption);
  return <ComboboxField {...p} {...l} placeholder="Search by name or code" />;
}

export function LocationField<T extends FieldValues>({ types, ...p }: FieldProps<T> & { types?: string[] }) {
  const l = useLookup(`locations-${types?.join('') ?? 'all'}`, (q) => lookupsApi.locations(q, types ? { 'filter[type]': types } : {}), locationOption);
  return <ComboboxField {...p} {...l} placeholder="Search floor, room or desk" />;
}

export function ModelField<T extends FieldValues>(p: FieldProps<T>) {
  const l = useLookup('models', lookupsApi.models, modelOption);
  return <ComboboxField {...p} {...l} placeholder="Search model, maker or number" />;
}

export function VendorField<T extends FieldValues>(p: FieldProps<T>) {
  const l = useLookup('vendors', lookupsApi.vendors, vendorOption);
  return <ComboboxField {...p} {...l} placeholder="Search vendors" />;
}

/** Stand-alone location picker (not tied to a form), used by Move mode on the scan page and the audit screens. */
export function LocationPicker({
  value,
  onChange,
  types,
  id,
  'aria-label': ariaLabel,
}: {
  value: ComboboxOption | null;
  onChange: (o: ComboboxOption | null) => void;
  types?: string[];
  id?: string;
  'aria-label'?: string;
}) {
  const l = useLookup(`locations-${types?.join('') ?? 'all'}`, (q) => lookupsApi.locations(q, types ? { 'filter[type]': types } : {}), locationOption);
  return <Combobox id={id} aria-label={ariaLabel} value={value} onValueChange={onChange} {...l} placeholder="Search floor, room or desk" />;
}
