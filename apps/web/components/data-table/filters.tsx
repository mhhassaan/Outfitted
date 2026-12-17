'use client';

import { Download, Filter, Search, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button, Checkbox, Popover } from '@/components/ui';
import { notify } from '@/components/ui/toaster';
import { download } from '@/lib/api/client';
import { listQuery } from '@/lib/api/lists';
import type { ListParams } from '@/lib/api/types';
import type { ListState } from './data-table';
import { useDebounced } from '@/lib/hooks/use-debounced';
import type { QueryParams } from '@/lib/api/client';

/** Search box bound to `?q=` (250 ms debounce, replaces history entries so Back stays useful). */
export function SearchFilter({ list, placeholder = 'Search' }: { list: ListState; placeholder?: string }) {
  const [text, setText] = useState(list.params.q ?? '');
  const debounced = useDebounced(text, 250);
  const current = useRef(list.params.q ?? '');
  useEffect(() => {
    if (debounced !== current.current) {
      current.current = debounced;
      list.setQ(debounced);
    }
  }, [debounced]);
  // The URL changed from outside (clear filters, Back): follow it.
  useEffect(() => {
    if ((list.params.q ?? '') !== current.current) {
      current.current = list.params.q ?? '';
      setText(current.current);
    }
  }, [list.params.q]);
  return (
    <div className="relative min-w-48 flex-1 sm:max-w-xs">
      <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-fg-subtle" aria-hidden />
      <input
        type="search"
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        className="h-8 w-full rounded-control border border-border-strong bg-surface pr-2 pl-8 text-[13px] placeholder:text-fg-subtle"
      />
    </div>
  );
}

export interface FilterOption {
  value: string;
  label: string;
}

/** Multi-value filter bound to `?filter[name]=a,b`. */
export function MultiFilter({ list, name, label, options }: { list: ListState; name: string; label: string; options: FilterOption[] }) {
  const active = list.params.filters[name] ?? [];
  return (
    <Popover
      className="w-56"
      trigger={
        <Button size="md" leftIcon={<Filter className="size-3.5" aria-hidden />} className={active.length ? 'border-accent text-accent' : undefined}>
          {label}
          {active.length > 0 && <span className="tnum rounded-full bg-accent px-1.5 text-[11px] text-accent-fg">{active.length}</span>}
        </Button>
      }
    >
      <fieldset className="flex flex-col gap-2">
        <legend className="sr-only">{label}</legend>
        {options.map((o) => (
          <Checkbox key={o.value} label={o.label} checked={active.includes(o.value)} onCheckedChange={(on) => list.setFilter(name, on ? [...active, o.value] : active.filter((v) => v !== o.value))} />
        ))}
        {active.length > 0 && (
          <Button variant="ghost" size="sm" leftIcon={<X className="size-3.5" aria-hidden />} onClick={() => list.setFilter(name, null)}>
            Clear
          </Button>
        )}
      </fieldset>
    </Popover>
  );
}

export function ClearFilters({ list }: { list: ListState }) {
  if (list.activeFilterCount === 0) return null;
  return (
    <Button variant="ghost" onClick={list.clearFilters}>
      Clear filters
    </Button>
  );
}

/**
 * CSV export hook (UI-017): downloads `<path>.csv` with the same filters as the screen (without paging).
 * `const exp = useCsvExport('/assets/export', list.params); <Button onClick={exp.run} loading={exp.busy}>`
 */
export function useCsvExport(path: string, params: ListParams, filename = 'export.csv', extra: QueryParams = {}) {
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      const { page: _page, pageSize: _size, ...rest } = listQuery(params, extra);
      void _page;
      void _size;
      const blob = await download(path, { query: rest });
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

export function ExportButton({ busy, onClick }: { busy: boolean; onClick: () => void }) {
  return (
    <Button onClick={onClick} loading={busy} leftIcon={<Download className="size-3.5" aria-hidden />}>
      Export CSV
    </Button>
  );
}
