'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useMemo } from 'react';
import type { ListParams, SortState } from '@/lib/api/types';

export type UrlPatch = Record<string, string | string[] | number | null | undefined>;

/**
 * Query string as state (UI-003). `set` merges a patch (null, undefined or empty removes the key) and navigates;
 * `push` (default) keeps the back button useful, `replace` is for typing.
 */
export function useUrlState() {
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();

  const set = useCallback(
    (patch: UrlPatch, opts: { replace?: boolean } = {}) => {
      const next = new URLSearchParams(search.toString());
      for (const [k, v] of Object.entries(patch)) {
        const val = Array.isArray(v) ? v.join(',') : v === null || v === undefined ? '' : String(v);
        if (val === '') next.delete(k);
        else next.set(k, val);
      }
      const qs = next.toString();
      const url = qs ? `${pathname}?${qs}` : pathname;
      if (opts.replace) router.replace(url, { scroll: false });
      else router.push(url, { scroll: false });
    },
    [router, pathname, search],
  );

  return { search, get: (k: string) => search.get(k), set };
}

export const PAGE_SIZES = [25, 50, 100] as const;

function parseSort(raw: string | null): SortState | null {
  if (!raw) return null;
  const [field, dir] = raw.split(':');
  if (!field) return null;
  return { field, direction: dir === 'desc' ? 'desc' : 'asc' };
}

/**
 * List state kept in the URL: `?page=2&pageSize=50&sort=name:asc&q=abc&filter[status]=A,B`.
 * The same names go to the API, so the URL of a screen is also the query of its request.
 */
export function useListParams(defaults: { pageSize?: number; sort?: SortState | null } = {}) {
  const { search, set } = useUrlState();
  const qs = search.toString();

  const params: ListParams = useMemo(() => {
    const sp = new URLSearchParams(qs);
    const page = Math.max(1, Number.parseInt(sp.get('page') ?? '1', 10) || 1);
    const size = Number.parseInt(sp.get('pageSize') ?? '', 10);
    const pageSize = (PAGE_SIZES as readonly number[]).includes(size) ? size : (defaults.pageSize ?? 25);
    const filters: Record<string, string[]> = {};
    for (const [k, v] of sp.entries()) {
      const m = /^filter\[([A-Za-z0-9_.]+)\]$/.exec(k);
      if (m && v) filters[m[1]] = v.split(',').filter(Boolean);
    }
    return { page, pageSize, sort: parseSort(sp.get('sort')) ?? defaults.sort ?? null, q: sp.get('q') ?? '', filters };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qs, defaults.pageSize, defaults.sort?.field, defaults.sort?.direction]);

  const setPage = useCallback((page: number) => set({ page: page <= 1 ? null : page }), [set]);
  const setPageSize = useCallback((pageSize: number) => set({ pageSize: pageSize === 25 ? null : pageSize, page: null }), [set]);
  const setSort = useCallback((sort: SortState | null) => set({ sort: sort ? `${sort.field}:${sort.direction}` : null, page: null }), [set]);
  const setQ = useCallback((q: string) => set({ q: q || null, page: null }, { replace: true }), [set]);
  const setFilter = useCallback((name: string, values: string[] | string | null) => set({ [`filter[${name}]`]: values, page: null }), [set]);
  const clearFilters = useCallback(() => {
    const next: UrlPatch = { q: null, page: null };
    for (const k of Object.keys(params.filters)) next[`filter[${k}]`] = null;
    set(next);
  }, [set, params.filters]);

  const activeFilterCount = Object.keys(params.filters).length + (params.q ? 1 : 0);
  return { params, setPage, setPageSize, setSort, setQ, setFilter, clearFilters, activeFilterCount, set };
}
