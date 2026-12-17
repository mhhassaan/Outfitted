import { ExecutionContext, applyDecorators, createParamDecorator } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional, ApiQuery } from '@nestjs/swagger';
import type { Prisma } from '@prisma/client';
import { IsObject, IsOptional, IsString, Length, MaxLength } from 'class-validator';
import { ApiError } from '../common/api-error';
import { parseFilters } from '../common/pagination';

/** Query shared by every master data list (SRS 5.2.1): paging, sort, free text and `filter[name]=a,b`. */
export class ListQueryBase {
  @ApiPropertyOptional() @IsOptional() @IsString() page?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() pageSize?: string;
  @ApiPropertyOptional({ description: 'Free text search.' }) @IsOptional() @IsString() @MaxLength(100) q?: string;
  @ApiPropertyOptional({ description: 'field:asc|desc, comma separated, whitelisted fields only.' }) @IsOptional() @IsString() sort?: string;
  @ApiPropertyOptional({ description: 'filter[name]=value, repeat or comma separate. Unknown filters are 400 INVALID_FILTER.', type: 'object', additionalProperties: true })
  @IsOptional()
  @IsObject()
  filter?: Record<string, unknown>;
}

/** Body of every `POST <list>/export` (FR-MDS-025): the same q, sort and filters as the screen. */
export class ExportBody {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) q?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() sort?: string;
  @ApiPropertyOptional({ type: 'object', additionalProperties: true }) @IsOptional() @IsObject() filter?: Record<string, unknown>;
}

export class ReasonBody {
  @ApiProperty({ minLength: 10, maxLength: 1000, description: 'Required: archiving is a reason-required audit action.' }) @IsString() @Length(10, 1000) reason!: string;
}

/** `filter[name]=a,b` from the query (flat `filter[x]` keys or a nested object) or from an export body. Unknown names are 400. */
export function filtersOf(q: object, allowed: readonly string[]): Record<string, string[]> {
  return parseFilters(q as Record<string, unknown>, allowed);
}

/**
 * The raw query string of a list route. Express here parses `filter[status]=A` as a flat key, which the global
 * whitelist pipe would refuse on a DTO, so list routes read the query through this decorator (custom decorators are
 * not validated by the global pipe) and check the few plain parameters themselves. Filters are checked by `filtersOf`.
 */
export const ListParams = createParamDecorator((_data: unknown, ctx: ExecutionContext): Record<string, unknown> => {
  const query = ctx.switchToHttp().getRequest<{ query: Record<string, unknown> }>().query;
  for (const k of ['page', 'pageSize', 'q', 'sort', 'tree']) {
    if (query[k] !== undefined && typeof query[k] !== 'string') throw new ApiError('INVALID_FILTER', `${k} must be a single value`, { field: k });
  }
  if (typeof query.q === 'string' && query.q.length > 100) throw new ApiError('INVALID_FILTER', 'q is at most 100 characters', { field: 'q' });
  return query;
});

/** Swagger documentation of the list parameters, with the filter names of the route. */
export const ApiListQuery = (...filters: string[]) =>
  applyDecorators(
    ApiQuery({ name: 'page', required: false, type: Number }),
    ApiQuery({ name: 'pageSize', required: false, type: Number, description: 'Max 100' }),
    ApiQuery({ name: 'q', required: false, type: String }),
    ApiQuery({ name: 'sort', required: false, type: String, description: 'field:asc|desc, comma separated' }),
    ...filters.map((f) => ApiQuery({ name: `filter[${f}]`, required: false, type: String, description: 'repeat or comma separate' })),
  );

/** `filter[archived]`: absent or `false` = active rows only, `true` = archived only, `all` = both. */
export function archivedClause(f: Record<string, string[]>): { archivedAt?: null | { not: null } } {
  const v = f.archived?.[0];
  if (v === 'all') return {};
  if (v === 'true') return { archivedAt: { not: null } };
  if (v === 'false' || v === undefined) return { archivedAt: null };
  throw new ApiError('INVALID_FILTER', 'filter[archived] must be true, false or all', { field: 'filter[archived]' });
}

export function boolFilter(f: Record<string, string[]>, key: string): boolean | undefined {
  const v = f[key]?.[0];
  if (v === undefined) return undefined;
  if (v === 'true') return true;
  if (v === 'false') return false;
  throw new ApiError('INVALID_FILTER', `filter[${key}] must be true or false`, { field: `filter[${key}]` });
}

export function uuidFilter(f: Record<string, string[]>, key: string): string[] | undefined {
  const v = f[key];
  if (!v) return undefined;
  for (const x of v)
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x)) throw new ApiError('INVALID_FILTER', `filter[${key}] must hold UUIDs`, { field: `filter[${key}]` });
  return v;
}

export function enumFilter<T extends string>(f: Record<string, string[]>, key: string, allowed: readonly T[]): T[] | undefined {
  const v = f[key];
  if (!v) return undefined;
  for (const x of v)
    if (!(allowed as readonly string[]).includes(x)) throw new ApiError('INVALID_FILTER', `filter[${key}] must be one of ${allowed.join(', ')}`, { field: `filter[${key}]`, allowed: [...allowed] });
  return v as T[];
}

export const normName = (s: string): string => s.trim().replace(/\s+/g, ' ');

/** Decimal (money, percent) as a string with fixed places, or null. */
export function decStr(d: Prisma.Decimal | null | undefined, places = 2): string | null {
  return d === null || d === undefined ? null : d.toFixed(places);
}

export const dateStr = (d: Date | null | undefined): string | null => (d ? d.toISOString().slice(0, 10) : null);

/** Only the listed keys of an object, for before/after audit snapshots. */
export function pickKeys<T extends object>(o: T, keys: Iterable<string>): Partial<T> {
  const out: Record<string, unknown> = {};
  for (const k of keys) if (k in o) out[k] = (o as Record<string, unknown>)[k];
  return out as Partial<T>;
}

/** Keys of `next` whose value differs from `current` (JSON compare), for PATCH change sets. */
export function changedKeys(current: Record<string, unknown>, next: Record<string, unknown>): string[] {
  return Object.keys(next).filter((k) => JSON.stringify(current[k] ?? null) !== JSON.stringify(next[k] ?? null));
}

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Permission codes of this slice (SRS 5.5). `Perm` in common/permissions only holds the Phase 1 subset. */
export const MPerm = {
  SETTINGS_MANAGE: 'settings.manage',
  SETTINGS_READ: 'settings.read',
  VENDORS_MANAGE: 'vendors.manage',
  CATALOGUE_MANAGE: 'catalogue.manage',
  ATTACHMENTS_MANAGE: 'attachments.manage',
  REQUESTS_CREATE: 'requests.create',
  ASSETS_COST_READ: 'assets.cost.read',
  REPORTS_FINANCE: 'reports.finance',
  PURCHASES_READ: 'purchases.read',
  STOCK_ISSUE: 'stock.issue',
  LICENSES_MANAGE: 'licenses.manage',
  ASSETS_IMPORT: 'assets.import',
  EMPLOYEES_MANAGE: 'employees.manage',
  USERS_MANAGE: 'users.manage',
} as const;

export const holdsAny = (p: { permissions: ReadonlySet<string> }, ...codes: string[]): boolean => codes.some((c) => p.permissions.has(c));

/** Cost, salvage and depreciation fields are returned only with one of these (SRS 5.2.1 Authorisation). */
export const canReadCost = (p: { permissions: ReadonlySet<string> }, ...extra: string[]): boolean => holdsAny(p, MPerm.ASSETS_COST_READ, MPerm.REPORTS_FINANCE, ...extra);

/** Largest export (rows) a list export writes in one file. */
export const MAX_EXPORT_ROWS = 50_000;

export const NAME_MIN = 2;
export const NAME_MAX = 100;

/** Trimmed, whitespace-collapsed name checked against the common master data rule (2 to 100 characters). */
export function checkedName(raw: string, field = 'name', max = NAME_MAX): string {
  const v = normName(raw);
  if (v.length < NAME_MIN || v.length > max) throw ApiError.validation([{ field, message: `${field} must be ${NAME_MIN} to ${max} characters` }]);
  return v;
}

/** Sort whitelist to Prisma orderBy. */
export function orderBy(sort: { field: string; direction: 'asc' | 'desc' }[]): Record<string, 'asc' | 'desc'>[] {
  return sort.map((s) => ({ [s.field]: s.direction }));
}
