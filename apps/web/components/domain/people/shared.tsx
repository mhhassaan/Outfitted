'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useMemo, useState, type ReactNode } from 'react';
import { buttonVariants, Combobox, Select, Skeleton, type ComboboxOption } from '@/components/ui';
import { notify } from '@/components/ui/toaster';
import type { VariantProps } from 'class-variance-authority';
import { api, download, type QueryParams } from '@/lib/api/client';
import { lookupsApi, type Employee, type VacantDesk } from '@/lib/api/people';
import type { ListParams, Page } from '@/lib/api/types';
import { useDebounced } from '@/lib/hooks/use-debounced';
import type { useListParams } from '@/lib/hooks/use-url-state';
import { cn } from '@/lib/utils';

/** Label and value pair for detail pages. */
export function Pair({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn('min-w-0', className)}>
      <dt className="text-xs text-fg-muted">{label}</dt>
      <dd className="mt-0.5 min-w-0 text-[13px] break-words">{children ?? '—'}</dd>
    </div>
  );
}

export function PersonLink({ id, name, code }: { id: string; name: string; code?: string }) {
  return (
    <Link href={`/employees/${id}`} className="font-medium hover:text-accent hover:underline">
      {name}
      {code && <span className="ml-1.5 font-mono text-xs font-normal text-fg-subtle">{code}</span>}
    </Link>
  );
}

/** Async person search for pickers. Pass `extra` for server filters such as `{ status: 'ACTIVE' }`. */
export function usePersonSearch(extra: QueryParams = { status: 'ACTIVE' }) {
  const [q, setQ] = useState('');
  const debounced = useDebounced(q, 250);
  const key = JSON.stringify(extra);
  const query = useQuery({
    queryKey: ['people', 'search', debounced, key],
    queryFn: ({ signal }) => api.get<Page<Employee>>('/employees', { q: debounced, pageSize: 20, ...extra }, { signal }),
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  });
  const options: ComboboxOption[] = useMemo(() => (query.data?.items ?? []).map((e) => ({ value: e.id, label: e.name, description: e.employeeCode })), [query.data]);
  return { options, onSearch: setQ, loading: query.isFetching };
}

/** Standalone person picker (not tied to react-hook-form). */
export function PersonPicker({
  value,
  onChange,
  extra,
  placeholder = 'Search by name or code',
  id,
  invalid,
  'aria-label': ariaLabel,
}: {
  value: ComboboxOption | null;
  onChange: (v: ComboboxOption | null) => void;
  extra?: QueryParams;
  placeholder?: string;
  id?: string;
  invalid?: boolean;
  'aria-label'?: string;
}) {
  const s = usePersonSearch(extra);
  return <Combobox id={id} value={value} onValueChange={onChange} options={s.options} onSearch={s.onSearch} loading={s.loading} placeholder={placeholder} invalid={invalid} aria-label={ariaLabel} />;
}

export function useDepartments() {
  const q = useQuery({ queryKey: ['lookups', 'departments'], queryFn: () => lookupsApi.departments(), staleTime: 5 * 60_000 });
  const options = useMemo(() => (q.data?.items ?? []).filter((d) => !d.archivedAt).map((d) => ({ value: d.id, label: d.name })), [q.data]);
  return { ...q, options };
}

export function useFloors() {
  const q = useQuery({ queryKey: ['lookups', 'floors'], queryFn: () => lookupsApi.floors(), staleTime: 5 * 60_000 });
  const options = useMemo(() => (q.data?.items ?? []).filter((d) => !d.archivedAt).map((d) => ({ value: d.id, label: d.name })), [q.data]);
  return { ...q, options };
}

export function useVacantDesks(floorId: string | undefined) {
  const q = useQuery({
    queryKey: ['lookups', 'vacant-desks', floorId ?? ''],
    queryFn: ({ signal }) => api.get<VacantDesk[]>('/employee-events/vacant-desks', { floorLocationId: floorId }, { signal }),
    enabled: !!floorId,
    staleTime: 30_000,
  });
  const options = useMemo(() => (q.data ?? []).map((d) => ({ value: d.id, label: d.name, description: d.floor ?? undefined })), [q.data]);
  return { ...q, options };
}

/** Single-value filter bound to `?filter[name]=value`. The people APIs take one value per filter. */
export function SelectFilter({
  list,
  name,
  label,
  options,
  className,
}: {
  list: ReturnType<typeof useListParams>;
  name: string;
  label: string;
  options: { value: string; label: string }[];
  className?: string;
}) {
  const value = list.params.filters[name]?.[0] ?? '';
  const all = [{ value: '', label: `${label}: any` }, ...options];
  return (
    <div className={cn('w-44', className)}>
      <Select aria-label={label} value={value} onValueChange={(v) => list.setFilter(name, v ? v : null)} options={all} placeholder={label} className={value ? 'border-accent' : undefined} />
    </div>
  );
}

/** The people list APIs take plain parameters, not `filter[x]`: this maps the URL state of the data table onto them. */
export function plainQuery(p: ListParams, names: string[]): QueryParams {
  const out: QueryParams = { page: p.page, pageSize: p.pageSize };
  if (p.sort) out.sort = `${p.sort.field}:${p.sort.direction}`;
  if (p.q) out.q = p.q;
  for (const n of names) {
    const v = p.filters[n]?.[0];
    if (v) out[n] = v;
  }
  return out;
}

export function ListSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div className="space-y-2" aria-hidden>
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-9 w-full" />
      ))}
    </div>
  );
}

/** A link that looks like a button (no nested interactive elements). */
export function LinkButton({
  href,
  children,
  variant = 'secondary',
  size = 'md',
  className,
  leftIcon,
}: {
  href: string;
  children: ReactNode;
  variant?: VariantProps<typeof buttonVariants>['variant'];
  size?: VariantProps<typeof buttonVariants>['size'];
  className?: string;
  leftIcon?: ReactNode;
}) {
  return (
    <Link href={href} className={cn(buttonVariants({ variant, size }), className)}>
      {leftIcon}
      {children}
    </Link>
  );
}

/** POST export (UI-004: exports are POSTs, never links). Saves the response as a file. */
export function usePostExport(path: string, body: () => Record<string, unknown>, filename: string) {
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      const blob = await download(path, { method: 'POST', body: body() });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      notify.error(e, 'Export failed');
    } finally {
      setBusy(false);
    }
  };
  return { run, busy };
}
