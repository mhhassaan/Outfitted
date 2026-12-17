import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditAction } from '../audit/audit-actions';
import { AuditService } from '../audit/audit.service';
import { ApiError } from '../common/api-error';
import { RequestContext } from '../common/request-context.service';
import { PrismaService } from '../prisma/prisma.service';
import { SETTING_DEFINITIONS, SettingDefinition, findDefinition, validateSettingValue } from './setting-definitions';

export interface ResolvedSetting {
  key: string;
  value: unknown;
  valueType: string;
  group: string;
  description: string | null;
  /** Where the value came from: a category override row, the company default row, or the code default. */
  source: 'CATEGORY' | 'COMPANY' | 'DEFAULT';
  categoryId: string | null;
}

export interface SetSettingInput {
  key: string;
  value: unknown;
  categoryId?: string | null;
  /** 10 to 1,000 characters, required (setting.update is a Y action). */
  reason: string;
  /** Overrides the context actor, for the seed. */
  actorId?: string | null;
}

interface Row {
  id: string;
  key: string;
  category_id: string | null;
  value: unknown;
  value_type: string;
  group: string;
  description: string | null;
}

/**
 * Typed settings with category override resolution (SRS 3.2 FR-MDS-010 to 014, 4.3 Setting).
 * Reads: category override first, then the company default row, then the code default of the registry.
 * Writes: raw `INSERT ... ON CONFLICT (...) WHERE ...` against the two partial unique indexes
 * (uq_settings_global, uq_settings_category), in the caller's transaction, with a setting.update audit row.
 */
@Injectable()
export class SettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly ctx: RequestContext,
  ) {}

  /** Registry of keys and defaults (for the seed and the settings screen). */
  definitions(): readonly SettingDefinition[] {
    return SETTING_DEFINITIONS;
  }

  async get<T = unknown>(key: string, opts: { categoryId?: string | null } = {}): Promise<T> {
    return (await this.resolve(key, opts.categoryId)).value as T;
  }

  async resolve(key: string, categoryId?: string | null): Promise<ResolvedSetting> {
    const def = this.definition(key);
    const rows = await this.prisma.client.$queryRaw<Row[]>`
      SELECT id::text AS id, key, category_id::text AS category_id, value, value_type, "group", description
      FROM settings
      WHERE key = ${key} AND (category_id IS NULL ${categoryId ? Prisma.sql`OR category_id = ${categoryId}::uuid` : Prisma.empty})
      ORDER BY category_id NULLS LAST`;
    const row = rows[0];
    if (row) {
      return {
        key,
        value: row.value,
        valueType: row.value_type,
        group: row.group,
        description: row.description,
        source: row.category_id ? 'CATEGORY' : 'COMPANY',
        categoryId: row.category_id,
      };
    }
    return { key, value: def.default, valueType: def.valueType, group: def.group, description: def.description, source: 'DEFAULT', categoryId: null };
  }

  /** Every known key resolved for the company default (or one category). */
  async all(opts: { categoryId?: string | null; publicOnly?: boolean } = {}): Promise<ResolvedSetting[]> {
    const rows = await this.prisma.client.$queryRaw<Row[]>`
      SELECT id::text AS id, key, category_id::text AS category_id, value, value_type, "group", description
      FROM settings
      WHERE category_id IS NULL ${opts.categoryId ? Prisma.sql`OR category_id = ${opts.categoryId}::uuid` : Prisma.empty}`;
    const byKey = new Map<string, Row>();
    for (const r of rows) {
      const cur = byKey.get(r.key);
      if (!cur || (r.category_id && !cur.category_id)) byKey.set(r.key, r);
    }
    return SETTING_DEFINITIONS.filter((d) => !opts.publicOnly || d.public).map((d) => {
      const r = byKey.get(d.key);
      return {
        key: d.key,
        value: r ? r.value : d.default,
        valueType: d.valueType,
        group: d.group,
        description: r?.description ?? d.description,
        source: r ? (r.category_id ? 'CATEGORY' : 'COMPANY') : 'DEFAULT',
        categoryId: r?.category_id ?? null,
      } as ResolvedSetting;
    });
  }

  /** Public keys as a flat key to value map (GET /settings/public). */
  async publicMap(): Promise<Record<string, unknown>> {
    return Object.fromEntries((await this.all({ publicOnly: true })).map((s) => [s.key, s.value]));
  }

  /**
   * Validates, upserts and audits one setting. Atomic: the audit row shares the transaction.
   * Throws VALIDATION_FAILED for a wrong type, an unknown key, a category on a non-overridable key,
   * and for an approver.* id that is not an active user (FR-MDS-013).
   */
  async set(input: SetSettingInput): Promise<ResolvedSetting> {
    const def = this.definition(input.key);
    const categoryId = input.categoryId ?? null;
    if (categoryId && !def.categoryOverride) {
      throw ApiError.validation([{ field: 'categoryId', message: `${def.key} cannot be overridden per category` }]);
    }
    const checked = validateSettingValue(def, input.value);
    if (!checked.ok) throw ApiError.validation([{ field: 'value', message: checked.message }]);

    return this.prisma.runInTx(async () => {
      const db = this.prisma.client;
      if (def.valueType === 'userId') await this.assertActiveUser(checked.value as string, def.key);
      if (categoryId) {
        const c = await db.$queryRaw<{ n: number }[]>`SELECT 1 AS n FROM categories WHERE id = ${categoryId}::uuid`;
        if (c.length === 0) throw ApiError.validation([{ field: 'categoryId', message: 'category does not exist' }]);
      }
      const valueJson = JSON.stringify(checked.value);
      const updatedBy = input.actorId !== undefined ? input.actorId : (this.ctx.actor?.type === 'USER' ? this.ctx.actor.id : null);
      // The writes target partial unique indexes, so the conflict target repeats the index predicate.
      // `old` is read in the same statement; xmax = 0 tells an insert from an update.
      const rows = categoryId
        ? await db.$queryRaw<{ id: string; old_value: unknown; inserted: boolean }[]>`
            WITH old AS (SELECT value FROM settings WHERE key = ${def.key} AND category_id = ${categoryId}::uuid)
            INSERT INTO settings (key, category_id, value, value_type, "group", description, updated_by_id)
            VALUES (${def.key}, ${categoryId}::uuid, ${valueJson}::jsonb, ${def.valueType}, ${def.group}, ${def.description}, ${updatedBy}::uuid)
            ON CONFLICT (key, category_id) WHERE category_id IS NOT NULL
            DO UPDATE SET value = EXCLUDED.value, value_type = EXCLUDED.value_type, updated_by_id = EXCLUDED.updated_by_id, updated_at = now()
            RETURNING id::text AS id, (SELECT value FROM old) AS old_value, (xmax = 0) AS inserted`
        : await db.$queryRaw<{ id: string; old_value: unknown; inserted: boolean }[]>`
            WITH old AS (SELECT value FROM settings WHERE key = ${def.key} AND category_id IS NULL)
            INSERT INTO settings (key, category_id, value, value_type, "group", description, updated_by_id)
            VALUES (${def.key}, NULL, ${valueJson}::jsonb, ${def.valueType}, ${def.group}, ${def.description}, ${updatedBy}::uuid)
            ON CONFLICT (key) WHERE category_id IS NULL
            DO UPDATE SET value = EXCLUDED.value, value_type = EXCLUDED.value_type, updated_by_id = EXCLUDED.updated_by_id, updated_at = now()
            RETURNING id::text AS id, (SELECT value FROM old) AS old_value, (xmax = 0) AS inserted`;
      const row = rows[0];
      await this.audit.record({
        action: AuditAction.SETTING_UPDATE,
        entityType: 'setting',
        entityId: row.id,
        reason: input.reason,
        before: { key: def.key, categoryId, value: row.inserted ? def.default : row.old_value },
        after: { key: def.key, categoryId, value: checked.value },
      });
      return { key: def.key, value: checked.value, valueType: def.valueType, group: def.group, description: def.description, source: categoryId ? 'CATEGORY' : 'COMPANY', categoryId };
    });
  }

  /** Removes a category override so the company default applies again. Audited like any change. */
  async clearOverride(args: { key: string; categoryId: string; reason: string }): Promise<void> {
    const def = this.definition(args.key);
    await this.prisma.runInTx(async () => {
      const rows = await this.prisma.client.$queryRaw<{ id: string; value: unknown }[]>`
        DELETE FROM settings WHERE key = ${def.key} AND category_id = ${args.categoryId}::uuid
        RETURNING id::text AS id, value`;
      if (rows.length === 0) throw ApiError.notFound('Category override');
      await this.audit.record({
        action: AuditAction.SETTING_UPDATE,
        entityType: 'setting',
        entityId: rows[0].id,
        reason: args.reason,
        before: { key: def.key, categoryId: args.categoryId, value: rows[0].value },
        after: { key: def.key, categoryId: args.categoryId, removed: true },
      });
    });
  }

  private definition(key: string): SettingDefinition {
    const def = findDefinition(key);
    if (!def) throw ApiError.validation([{ field: 'key', message: `unknown setting ${key}` }]);
    return def;
  }

  /** FR-MDS-013: an approver position must point at an active user. */
  private async assertActiveUser(userId: string, key: string): Promise<void> {
    const rows = await this.prisma.client.$queryRaw<{ status: string }[]>`SELECT status::text AS status FROM users WHERE id = ${userId}::uuid`;
    if (rows.length === 0 || rows[0].status === 'INACTIVE') {
      throw ApiError.validation([{ field: 'value', message: `${key} must be an active (not INACTIVE) user` }]);
    }
  }
}
