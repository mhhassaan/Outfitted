import { ApiError } from '../common/api-error';

export interface FlatQuery {
  page?: string;
  pageSize?: string;
  q?: string;
  sort?: string;
  filter?: Record<string, unknown>;
  customFields?: Record<string, unknown>;
}

const SCALARS = ['page', 'pageSize', 'q', 'sort'] as const;

/**
 * The query string of the list endpoints is read flat (`filter[status]=A`, `customFields[ram_gb]=16`): the DTO
 * validation pipe whitelists property names and cannot know the filter keys, so the services check them (unknown
 * filter, sort or page value is 400 INVALID_FILTER, SRS 5.2.1). Keys that are neither a scalar, a filter nor a
 * custom field are refused.
 */
export function flatQuery(raw: Record<string, unknown>): FlatQuery {
  const out: FlatQuery = {};
  const filter: Record<string, unknown> = {};
  const customFields: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(raw)) {
    const f = /^filter\[([A-Za-z0-9_.]+)\]$/.exec(key);
    const c = /^customFields\[([A-Za-z0-9_]+)\]$/.exec(key);
    if (f) filter[f[1]] = value;
    else if (c) customFields[c[1]] = value;
    else if ((SCALARS as readonly string[]).includes(key)) {
      if (typeof value !== 'string') throw new ApiError('INVALID_FILTER', `${key} must be given once`, { field: key });
      out[key as (typeof SCALARS)[number]] = value;
    } else if (key === 'filter' && value && typeof value === 'object') Object.assign(filter, value);
    else throw new ApiError('INVALID_FILTER', `Unknown query parameter ${key}`, { field: key });
  }
  if (out.q !== undefined && out.q.length > 100) throw new ApiError('INVALID_FILTER', 'q is at most 100 characters', { field: 'q' });
  if (Object.keys(filter).length) out.filter = filter;
  if (Object.keys(customFields).length) out.customFields = customFields;
  return out;
}
