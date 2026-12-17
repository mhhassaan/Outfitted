'use client';

import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import type { ListState } from '@/components/data-table';
import { Combobox, Select, type ComboboxOption } from '@/components/ui';
import { api } from '@/lib/api/client';
import { lookupsApi } from '@/lib/api/assets';
import { useDebounced } from '@/lib/hooks/use-debounced';
import { locationOption, userOption } from './pickers';

/** A single-id filter (`?filter[locationId]=…`) with a searchable picker. The label of an id from the URL is fetched once. */
function EntityFilter({
  list,
  name,
  label,
  search,
  resolve,
  toOption,
}: {
  list: ListState;
  name: string;
  label: string;
  search: (q: string) => Promise<{ items: never[] }>;
  resolve: (id: string) => Promise<unknown>;
  toOption: (row: never) => ComboboxOption;
}) {
  const id = list.params.filters[name]?.[0];
  const [text, setText] = useState('');
  const q = useDebounced(text, 250);
  const results = useQuery({ queryKey: ['lookup', 'filter', name, q], queryFn: () => search(q), staleTime: 30_000 });
  const current = useQuery({ queryKey: ['lookup', 'filter-current', name, id], queryFn: () => resolve(id as string), enabled: !!id, staleTime: 5 * 60_000 });
  const options = useMemo(() => (results.data?.items ?? []).map(toOption), [results.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const value = id ? (options.find((o) => o.value === id) ?? (current.data ? toOption(current.data as never) : { value: id, label: id })) : null;
  return (
    <Combobox
      className="w-52"
      aria-label={label}
      placeholder={label}
      value={value}
      options={options}
      loading={results.isFetching}
      onSearch={setText}
      onValueChange={(o) => list.setFilter(name, o?.value ?? null)}
    />
  );
}

export function LocationFilter({ list }: { list: ListState }) {
  return (
    <EntityFilter
      list={list}
      name="locationId"
      label="Location"
      search={(q) => lookupsApi.locations(q) as never}
      resolve={(id) => api.get(`/locations/${id}`)}
      toOption={locationOption as never}
    />
  );
}

export function HolderFilter({ list }: { list: ListState }) {
  return <EntityFilter list={list} name="holderId" label="Holder" search={(q) => lookupsApi.users(q) as never} resolve={(id) => api.get(`/users/${id}`)} toOption={userOption as never} />;
}

const WARRANTY = [
  { value: 'any', label: 'Any warranty' },
  { value: '30', label: 'Warranty ends in 30 days' },
  { value: '60', label: 'Warranty ends in 60 days' },
  { value: '90', label: 'Warranty ends in 90 days' },
];

export function WarrantyFilter({ list }: { list: ListState }) {
  const v = list.params.filters.warrantyEndingWithinDays?.[0] ?? 'any';
  return (
    <div className="w-52">
      <Select aria-label="Warranty ending" value={v} onValueChange={(x) => list.setFilter('warrantyEndingWithinDays', x && x !== 'any' ? x : null)} options={WARRANTY} />
    </div>
  );
}
