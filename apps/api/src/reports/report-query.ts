import { ApiError } from '../common/api-error';
import { parsePagination } from '../common/pagination';
import type { ReportFilter } from './report.types';

function invalid(field: string, message: string): never {
  throw new ApiError('INVALID_FILTER', message, { field });
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

function validateValue(value: string, filter: ReportFilter): void {
  const { key, type, options } = filter;
  if (type === 'date' && !validDate(value)) invalid(key, `${key} must be a valid date in YYYY-MM-DD format`);
  if (type === 'number' && (!/^-?\d+(?:\.\d+)?$/.test(value) || !Number.isFinite(Number(value)))) invalid(key, `${key} must be a number`);
  if (type === 'boolean' && value !== 'true' && value !== 'false') invalid(key, `${key} must be true or false`);
  if (type === 'select' && options && !options.includes(value)) invalid(key, `${key} must be one of ${options.join(', ')}`);
}

export function reportFilters(raw: Record<string, unknown>, schema: readonly ReportFilter[], allowScalars = false): Record<string, string> {
  const accepted = new Map(schema.map((filter) => [filter.key, filter]));
  const filters = new Map<string, string>();
  for (const [key, input] of Object.entries(raw)) {
    const filter = accepted.get(key);
    if (!filter) invalid(key, `Unknown filter ${key}`);
    const value = allowScalars && (typeof input === 'boolean' || typeof input === 'number') ? String(input) : input;
    if (typeof value !== 'string' || value.length > 4096) invalid(key, `${key} must be a single value of up to 4096 characters`);
    if (!value.trim()) continue;
    const normalized = value.trim();
    validateValue(normalized, filter);
    filters.set(key, normalized);
  }
  for (const filter of schema) {
    if (filter.required && !filters.has(filter.key) && filter.defaultValue === undefined) invalid(filter.key, `${filter.key} is required`);
  }
  const result = Object.fromEntries(filters);
  if (result.from && result.to && result.from > result.to) invalid('to', 'to must be on or after from');
  return result;
}

export function reportQuery(query: Record<string, unknown>, schema: readonly ReportFilter[], paginated = true) {
  const { page, pageSize, ...raw } = query;
  if (!paginated && (page !== undefined || pageSize !== undefined)) invalid('page', 'This report does not accept pagination');
  if ((page !== undefined && typeof page !== 'string') || (pageSize !== undefined && typeof pageSize !== 'string')) {
    invalid('page', 'page and pageSize must each be given once');
  }
  const pagination = parsePagination({ page, pageSize });
  if (pagination.skip > 2_147_483_647) invalid('page', 'page is too large');
  const entries = new Map<string, unknown>();
  const add = (key: string, value: unknown) => {
    if (entries.has(key)) invalid(key, `${key} must be given once`);
    entries.set(key, value);
  };
  for (const [key, value] of Object.entries(raw)) {
    if (key === 'filter') {
      if (!record(value)) invalid(key, 'Use filter[name]=value');
      for (const [name, rawValue] of Object.entries(value)) add(name, rawValue);
    } else {
      const bracketed = /^filter\[([^\]]+)\]$/.exec(key);
      add(bracketed?.[1] ?? key, value);
    }
  }
  return { filters: reportFilters(Object.fromEntries(entries), schema), pagination };
}

export function exportFilters(body: unknown, schema: readonly ReportFilter[]): Record<string, string> {
  if (body === undefined) return reportFilters({}, schema);
  if (!record(body)) invalid('filters', 'Send a filter object');
  // Reports accept the filter object itself as well as the list export wrapper used by the web client.
  const wrapped = Object.keys(body).filter((key) => key === 'filters' || key === 'filter');
  if (!wrapped.length) return reportFilters(body, schema, true);
  if (wrapped.length !== 1 || Object.keys(body).length !== 1) invalid('filters', 'Send filters in one object');
  const filters = body[wrapped[0]];
  if (!record(filters)) invalid('filters', 'Send a filter object');
  return reportFilters(filters, schema, true);
}
