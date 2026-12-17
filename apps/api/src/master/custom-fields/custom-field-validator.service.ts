import { Injectable } from '@nestjs/common';
import type { CustomFieldDefinition, CustomFieldTarget } from '@prisma/client';
import { ApiError } from '../../common/api-error';
import { PrismaService } from '../../prisma/prisma.service';
import { CategoryTreeService } from '../categories/category-tree.service';

export interface FieldIssue {
  field: string;
  message: string;
}

export interface ValidateCustomFieldsOptions {
  /** Values already stored: a key of a definition archived later is kept when sent back unchanged. */
  existing?: Record<string, unknown> | null;
  /** Accept strings for numbers, booleans and dates (CSV cells). Empty strings count as "not given". */
  coerce?: boolean;
  /** Prefix of the field path in error messages. Default `customFields`. */
  path?: string;
}

export type EffectiveDefinition = CustomFieldDefinition & { inherited: boolean };

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const TEXT_MAX = 500;

function validDate(s: string): boolean {
  if (!DATE_RE.test(s)) return false;
  const d = new Date(`${s}T00:00:00.000Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/**
 * Validates and normalises the `customFields` JSON of an Asset, ItemModel or SoftwareLicense against the active
 * definitions of its category and the parent categories (FR-CFG-005, FR-CFG-008). Unknown keys, wrong types,
 * dropdown values outside the options and missing required values are refused with 400 VALIDATION_FAILED and
 * one `{field, message}` per problem. Exported for the assets and licenses modules.
 *
 *   const clean = await validator.validate(model.categoryId, 'ASSET', body.customFields);
 */
@Injectable()
export class CustomFieldValidatorService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tree: CategoryTreeService,
  ) {}

  /** Active definitions for a category and target: parents first, then the category; a child key never repeats a parent key. */
  async definitions(categoryId: string, target: CustomFieldTarget): Promise<EffectiveDefinition[]> {
    const chain = await this.tree.ancestors(categoryId); // the category first, then its parents
    if (chain.length === 0) return [];
    const rows = await this.prisma.client.customFieldDefinition.findMany({ where: { categoryId: { in: chain }, target, archivedAt: null } });
    const rank = new Map(chain.map((id, i) => [id, i]));
    rows.sort((a, b) => (rank.get(b.categoryId) as number) - (rank.get(a.categoryId) as number) || a.sortOrder - b.sortOrder || a.key.localeCompare(b.key));
    const seen = new Set<string>();
    const out: EffectiveDefinition[] = [];
    for (const r of rows) {
      if (seen.has(r.key)) continue;
      seen.add(r.key);
      out.push({ ...r, inherited: r.categoryId !== chain[0] });
    }
    return out;
  }

  /** Pure check of a value against one definition; returns the normalised value or an error message. */
  static checkValue(def: Pick<CustomFieldDefinition, 'type' | 'options'>, raw: unknown, coerce: boolean): { value: unknown } | { error: string } {
    switch (def.type) {
      case 'TEXT': {
        if (typeof raw !== 'string') return { error: 'must be text' };
        const v = raw.trim();
        if (v.length > TEXT_MAX) return { error: `must be at most ${TEXT_MAX} characters` };
        return { value: v };
      }
      case 'NUMBER': {
        let n: number | undefined;
        if (typeof raw === 'number') n = raw;
        else if (coerce && typeof raw === 'string' && /^-?\d+(\.\d+)?$/.test(raw.trim())) n = Number(raw.trim());
        if (n === undefined || !Number.isFinite(n)) return { error: 'must be a number' };
        return { value: n };
      }
      case 'DATE': {
        if (typeof raw !== 'string' || !validDate(raw.trim())) return { error: 'must be a date as YYYY-MM-DD' };
        return { value: raw.trim() };
      }
      case 'BOOLEAN': {
        if (typeof raw === 'boolean') return { value: raw };
        const t = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
        if (coerce && ['true', 'false', 'yes', 'no', '1', '0'].includes(t)) return { value: ['true', 'yes', '1'].includes(t) };
        return { error: 'must be true or false' };
      }
      case 'DROPDOWN': {
        const options = Array.isArray(def.options) ? (def.options as string[]) : [];
        if (typeof raw !== 'string' || !options.includes(raw.trim())) return { error: `must be one of: ${options.join(', ')}` };
        return { value: raw.trim() };
      }
      default:
        return { error: 'unsupported field type' };
    }
  }

  /** Returns the clean object and the list of problems (never throws on bad values). */
  async check(categoryId: string, target: CustomFieldTarget, input: unknown, opts: ValidateCustomFieldsOptions = {}): Promise<{ value: Record<string, unknown>; issues: FieldIssue[] }> {
    const path = opts.path ?? 'customFields';
    const issues: FieldIssue[] = [];
    const out: Record<string, unknown> = {};
    const source = input === undefined || input === null ? {} : input;
    if (typeof source !== 'object' || Array.isArray(source)) return { value: out, issues: [{ field: path, message: 'must be an object of field values' }] };
    const given = source as Record<string, unknown>;
    const defs = await this.definitions(categoryId, target);
    const byKey = new Map(defs.map((d) => [d.key, d]));
    const existing = opts.existing ?? {};
    for (const [key, raw] of Object.entries(given)) {
      const def = byKey.get(key);
      if (!def) {
        if (key in existing && JSON.stringify(existing[key]) === JSON.stringify(raw)) out[key] = raw;
        else issues.push({ field: `${path}.${key}`, message: 'unknown custom field' });
        continue;
      }
      const empty = raw === null || raw === undefined || (opts.coerce === true && typeof raw === 'string' && raw.trim() === '');
      if (empty) continue; // the required check below reports it when needed
      const r = CustomFieldValidatorService.checkValue(def, raw, opts.coerce === true);
      if ('error' in r) issues.push({ field: `${path}.${key}`, message: r.error });
      else out[key] = r.value;
    }
    for (const d of defs) if (d.required && !(d.key in out)) issues.push({ field: `${path}.${d.key}`, message: 'is required' });
    return { value: out, issues };
  }

  /** Validates and returns the normalised object; throws 400 VALIDATION_FAILED listing every problem. */
  async validate(categoryId: string, target: CustomFieldTarget, input: unknown, opts: ValidateCustomFieldsOptions = {}): Promise<Record<string, unknown>> {
    const { value, issues } = await this.check(categoryId, target, input, opts);
    if (issues.length) throw ApiError.validation(issues);
    return value;
  }
}
