import { ApiError } from './api-error';

/** Page<T> response shape (SRS 5.2.1 Pagination). */
export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface PageParams {
  page: number;
  pageSize: number;
  skip: number;
  take: number;
}

export const DEFAULT_PAGE_SIZE = 25;
export const MAX_PAGE_SIZE = 100;

function toInt(name: string, raw: unknown, def: number): number {
  if (raw === undefined || raw === null || raw === '') return def;
  const n = typeof raw === 'number' ? raw : Number(String(raw));
  if (!Number.isInteger(n)) throw new ApiError('INVALID_FILTER', `${name} must be an integer`, { field: name });
  return n;
}

/** `?page=1&pageSize=25`, pageSize at most 100. A bad value is 400 INVALID_FILTER. */
export function parsePagination(query: { page?: unknown; pageSize?: unknown }): PageParams {
  const page = toInt('page', query.page, 1);
  const pageSize = toInt('pageSize', query.pageSize, DEFAULT_PAGE_SIZE);
  if (page < 1) throw new ApiError('INVALID_FILTER', 'page must be 1 or more', { field: 'page' });
  if (pageSize < 1 || pageSize > MAX_PAGE_SIZE) {
    throw new ApiError('INVALID_FILTER', `pageSize must be between 1 and ${MAX_PAGE_SIZE}`, { field: 'pageSize' });
  }
  return { page, pageSize, skip: (page - 1) * pageSize, take: pageSize };
}

export function toPage<T>(items: T[], total: number, p: Pick<PageParams, 'page' | 'pageSize'>): Page<T> {
  return { items, total, page: p.page, pageSize: p.pageSize };
}

export interface SortSpec {
  field: string;
  direction: 'asc' | 'desc';
}

/** `?sort=field:asc,other:desc`, whitelisted fields only (400 INVALID_FILTER otherwise). */
export function parseSort(raw: unknown, allowed: readonly string[], fallback: SortSpec[]): SortSpec[] {
  if (raw === undefined || raw === null || raw === '') return fallback;
  const parts = String(raw)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return parts.map((p) => {
    const [field, dir = 'asc'] = p.split(':');
    if (!allowed.includes(field)) {
      throw new ApiError('INVALID_FILTER', `Cannot sort by ${field}`, { field: 'sort', allowed: [...allowed] });
    }
    if (dir !== 'asc' && dir !== 'desc') throw new ApiError('INVALID_FILTER', 'Sort direction must be asc or desc', { field: 'sort' });
    return { field, direction: dir };
  });
}

/**
 * `?filter[status]=A,B&filter[createdFrom]=...`. Unknown filters are 400 INVALID_FILTER (SRS 5.2.1).
 * Express (qs) parses `filter[x]` into an object; a flat `filter[x]` key is handled too.
 */
export function parseFilters(query: Record<string, unknown>, allowed: readonly string[]): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  const add = (key: string, value: unknown) => {
    if (!allowed.includes(key)) throw new ApiError('INVALID_FILTER', `Unknown filter ${key}`, { field: `filter[${key}]`, allowed: [...allowed] });
    const vals = (Array.isArray(value) ? value : [value])
      .flatMap((v) => String(v).split(','))
      .map((s) => s.trim())
      .filter(Boolean);
    if (vals.length) out[key] = vals;
  };
  const f = query.filter;
  if (f && typeof f === 'object' && !Array.isArray(f)) {
    for (const [k, v] of Object.entries(f)) add(k, v);
  } else if (f !== undefined) {
    throw new ApiError('INVALID_FILTER', 'filter must be given as filter[name]=value');
  }
  for (const [k, v] of Object.entries(query)) {
    const m = /^filter\[([A-Za-z0-9_.]+)\]$/.exec(k);
    if (m) add(m[1], v);
  }
  return out;
}
