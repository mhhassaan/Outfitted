import { ApiError } from '../common/api-error';
import { PageParams, parsePagination } from '../common/pagination';

export interface ParsedList {
  page: PageParams;
  sort?: string;
  q?: string;
  /** Filters from `filter[name]=a,b` or a plain `name=a,b` query parameter, split on commas. */
  filter: Record<string, string[]>;
}

/**
 * Query string of a list route: paging, sort, `q`, and the named filters written either `filter[status]=A,B`
 * (SRS 5.2.1) or `status=A,B` (the endpoint catalogue). Anything else is 400 INVALID_FILTER.
 */
export function parseListQuery(raw: Record<string, unknown>, filters: readonly string[], extraKeys: readonly string[] = []): ParsedList {
  const out: Record<string, string[]> = {};
  let sort: string | undefined;
  let q: string | undefined;
  const add = (name: string, value: unknown) => {
    const vals = (Array.isArray(value) ? value : [value])
      .flatMap((v) => (typeof v === 'string' ? v.split(',') : [String(v)]))
      .map((s) => s.trim())
      .filter(Boolean);
    if (vals.length) out[name] = [...(out[name] ?? []), ...vals];
  };
  for (const [key, value] of Object.entries(raw)) {
    const m = /^filter\[([A-Za-z0-9_.]+)\]$/.exec(key);
    if (key === 'page' || key === 'pageSize') continue;
    if (key === 'sort' || key === 'q') {
      if (typeof value !== 'string') throw new ApiError('INVALID_FILTER', `${key} must be given once`, { field: key });
      if (key === 'sort') sort = value;
      else q = value;
    } else if (m) {
      if (!filters.includes(m[1])) throw new ApiError('INVALID_FILTER', `Unknown filter ${m[1]}`, { field: key, allowed: [...filters] });
      add(m[1], value);
    } else if (key === 'filter' && value && typeof value === 'object' && !Array.isArray(value)) {
      for (const [k, v] of Object.entries(value)) {
        if (!filters.includes(k)) throw new ApiError('INVALID_FILTER', `Unknown filter ${k}`, { field: `filter[${k}]`, allowed: [...filters] });
        add(k, v);
      }
    } else if (filters.includes(key) || extraKeys.includes(key)) add(key, value);
    else throw new ApiError('INVALID_FILTER', `Unknown query parameter ${key}`, { field: key });
  }
  if (q !== undefined && q.length > 100) throw new ApiError('INVALID_FILTER', 'q is at most 100 characters', { field: 'q' });
  return { page: parsePagination(raw as { page?: unknown; pageSize?: unknown }), sort, q, filter: out };
}

export function oneOf<T extends string>(name: string, values: string[] | undefined, allowed: readonly T[]): T[] | undefined {
  if (!values) return undefined;
  for (const v of values) if (!(allowed as readonly string[]).includes(v)) throw new ApiError('INVALID_FILTER', `${name} must be one of ${allowed.join(', ')}`, { field: name });
  return values as T[];
}

export function bool(name: string, values: string[] | undefined): boolean | undefined {
  if (!values) return undefined;
  const v = values[0].toLowerCase();
  if (v === 'true' || v === '1') return true;
  if (v === 'false' || v === '0') return false;
  throw new ApiError('INVALID_FILTER', `${name} must be true or false`, { field: name });
}

export function isoDate(name: string, values: string[] | undefined, endOfDay = false): Date | undefined {
  if (!values) return undefined;
  const v = values[0];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isNaN(Date.parse(v))) throw new ApiError('INVALID_FILTER', `${name} must be a date`, { field: name });
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(v) ? `${v}T${endOfDay ? '23:59:59.999' : '00:00:00.000'}+05:00` : v);
  if (Number.isNaN(d.getTime())) throw new ApiError('INVALID_FILTER', `${name} must be a date`, { field: name });
  return d;
}
