import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ApiError } from '../common/api-error';
import { PrismaService } from '../prisma/prisma.service';
import { CustomFieldsValidator, TagAllocator } from './ports';

/** `OFT-<PREFIX>-<5 digits>`; a number above 99,999 grows to 6 digits (SRS 4.6.7). */
export function formatTag(prefix: string, n: bigint | number): string {
  return `OFT-${prefix}-${String(n).padStart(5, '0')}`;
}

/**
 * Default TagAllocator: the upsert-return statement of SRS 4.6.7 on `tag_sequences`, run in the current
 * transaction. The row lock is held until commit, so concurrent creates for one prefix queue and never repeat.
 */
@Injectable()
export class PrismaTagAllocator implements TagAllocator {
  constructor(private readonly prisma: PrismaService) {}

  async allocate(prefix: string, count = 1): Promise<string[]> {
    if (!/^[A-Z0-9]{2,6}$/.test(prefix)) throw ApiError.validation([{ field: 'categoryId', message: `tag prefix "${prefix}" is not valid` }]);
    if (!Number.isInteger(count) || count < 1) throw new Error('count must be a positive integer');
    const rows = await this.prisma.client.$queryRaw<{ first_issued: bigint }[]>`
      INSERT INTO tag_sequences (prefix, next_value, created_at, updated_at)
      VALUES (${prefix}, ${count + 1}::bigint, now(), now())
      ON CONFLICT (prefix) DO UPDATE
         SET next_value = tag_sequences.next_value + ${count}::bigint, updated_at = now()
      RETURNING next_value - ${count}::bigint AS first_issued`;
    const first = rows[0].first_issued;
    return Array.from({ length: count }, (_, i) => formatTag(prefix, first + BigInt(i)));
  }
}

interface Definition {
  key: string;
  label: string;
  type: 'TEXT' | 'NUMBER' | 'DATE' | 'DROPDOWN' | 'BOOLEAN';
  options: unknown;
  required: boolean;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Default CustomFieldsValidator: checks the values against the active ASSET CustomFieldDefinition rows of the
 * category and its ancestors (BR-127, FR-MDS-016). Unknown keys, wrong types, values outside a dropdown and
 * missing required fields give 400 VALIDATION_FAILED with `details.fields`.
 */
@Injectable()
export class PrismaCustomFieldsValidator implements CustomFieldsValidator {
  constructor(private readonly prisma: PrismaService) {}

  async validate(categoryId: string, values: Record<string, unknown> | undefined, opts: { partial?: boolean } = {}): Promise<Record<string, unknown>> {
    const input = values ?? {};
    if (typeof input !== 'object' || Array.isArray(input)) throw ApiError.validation([{ field: 'customFields', message: 'customFields must be an object' }]);
    const defs = await this.definitionsFor(categoryId);
    const byKey = new Map(defs.map((d) => [d.key, d]));
    const errors: { field: string; message: string }[] = [];
    const out: Record<string, unknown> = {};
    for (const [key, raw] of Object.entries(input)) {
      const def = byKey.get(key);
      if (!def) {
        errors.push({ field: `customFields.${key}`, message: 'unknown custom field for this category' });
        continue;
      }
      if (raw === null || raw === '') {
        if (def.required && !opts.partial) errors.push({ field: `customFields.${key}`, message: `${def.label} is required` });
        continue;
      }
      const problem = this.check(def, raw);
      if (problem) errors.push({ field: `customFields.${key}`, message: problem });
      else out[key] = raw;
    }
    if (!opts.partial) {
      for (const def of defs) if (def.required && !(def.key in out)) errors.push({ field: `customFields.${def.key}`, message: `${def.label} is required` });
    }
    if (errors.length) throw ApiError.validation(errors);
    return out;
  }

  private check(def: Definition, v: unknown): string | null {
    switch (def.type) {
      case 'TEXT':
        return typeof v === 'string' && v.length <= 500 ? null : `${def.label} must be text of at most 500 characters`;
      case 'NUMBER':
        return typeof v === 'number' && Number.isFinite(v) ? null : `${def.label} must be a number`;
      case 'BOOLEAN':
        return typeof v === 'boolean' ? null : `${def.label} must be true or false`;
      case 'DATE':
        return typeof v === 'string' && DATE_RE.test(v) && !Number.isNaN(Date.parse(v)) ? null : `${def.label} must be a date (YYYY-MM-DD)`;
      case 'DROPDOWN': {
        const options = Array.isArray(def.options) ? (def.options as unknown[]) : [];
        return typeof v === 'string' && options.includes(v) ? null : `${def.label} must be one of: ${options.join(', ')}`;
      }
    }
  }

  private async definitionsFor(categoryId: string): Promise<Definition[]> {
    const db = this.prisma.client;
    const chain: string[] = [];
    let id: string | null = categoryId;
    for (let i = 0; id && i < 10; i++) {
      chain.push(id);
      const c: { parentId: string | null } | null = await db.category.findUnique({ where: { id }, select: { parentId: true } });
      id = c?.parentId ?? null;
    }
    const rows = await db.customFieldDefinition.findMany({ where: { categoryId: { in: chain }, target: 'ASSET', archivedAt: null }, orderBy: [{ sortOrder: 'asc' }] });
    return rows.map((r) => ({ key: r.key, label: r.label, type: r.type, options: r.options as Prisma.JsonValue, required: r.required }));
  }
}
