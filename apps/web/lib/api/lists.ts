import { keepPreviousData, queryOptions } from '@tanstack/react-query';
import { api, type QueryParams } from './client';
import type { ListParams, Page } from './types';

/** Converts the list state into the API query: page, pageSize, sort=field:dir, q, filter[name]=a,b (SRS 5.2.1). */
export function listQuery(p: ListParams, extra: QueryParams = {}): QueryParams {
  const out: QueryParams = { page: p.page, pageSize: p.pageSize, ...extra };
  if (p.sort) out.sort = `${p.sort.field}:${p.sort.direction}`;
  if (p.q) out.q = p.q;
  for (const [k, v] of Object.entries(p.filters)) if (v.length) out[`filter[${k}]`] = v;
  return out;
}

/** React Query options for a paginated list. Keeps the old page on screen while the next one loads (no layout jump). */
export function listOptions<T>(key: readonly unknown[], path: string, params: ListParams, extra: QueryParams = {}) {
  return queryOptions({
    queryKey: [...key, 'list', params, extra],
    queryFn: ({ signal }) => api.get<Page<T>>(path, listQuery(params, extra), { signal }),
    placeholderData: keepPreviousData,
  });
}

/** Query for a combobox: first page of matches for a search string. */
export function searchOptions<T>(key: readonly unknown[], path: string, q: string, extra: QueryParams = {}) {
  return queryOptions({
    queryKey: [...key, 'search', q, extra],
    queryFn: ({ signal }) => api.get<Page<T>>(path, { q, page: 1, pageSize: 20, ...extra }, { signal }),
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  });
}
