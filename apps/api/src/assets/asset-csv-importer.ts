import { Injectable } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { ApiError } from '../common/api-error';
import { flattenValidationErrors } from '../common/validation';
import { PrismaService } from '../prisma/prisma.service';
import { AssetLifecycle } from './asset-lifecycle.service';
import { CreateAssetBody } from './assets.dto';
import { AssetsService, PreparedAsset } from './assets.service';

/** Columns of the asset CSV (FR-AST-024). Custom fields come as `cf:<key>` columns. */
export const ASSET_IMPORT_COLUMNS = ['itemModel', 'serial', 'condition', 'location', 'purchaseDate', 'purchaseCost', 'currency', 'vendor', 'invoiceRef', 'warrantyEnd', 'inServiceDate'] as const;

export interface ImportRowError {
  field: string;
  message: string;
}
export interface ImportRowResult {
  /** 1-based data row number (the header is not counted). */
  row: number;
  ok: boolean;
  errors: ImportRowError[];
}
export interface ImportValidation {
  total: number;
  valid: number;
  errorCount: number;
  rows: ImportRowResult[];
}
export interface ImportApplyResult {
  created: number;
  tags: string[];
}
export interface ImportOptions {
  /** The import batch id, written to every `asset.create` row. */
  batchId: string;
  /** User who runs the import (the context actor is used when empty). */
  actorId?: string | null;
}

const TEXT_COLUMNS = ['itemModel', 'serial', 'location', 'vendor', 'invoiceRef'];
/** Formula injection guard (NFR-SEC): a text cell that Excel would evaluate is refused. */
export const looksLikeFormula = (v: string): boolean => /^[=+\-@\t\r]/.test(v);

/**
 * Asset CSV importer. It is parsed rows in, results out: the master-data import service owns the upload, the
 * parsing, the batch row and the 60-minute dry run rule, and registers this class for kind ASSETS. `validate` is the dry
 * run (nothing is written); `apply` creates every row in ONE transaction and refuses a file that has an error row.
 */
@Injectable()
export class AssetCsvImporter {
  readonly kind = 'ASSETS';
  readonly columns = ASSET_IMPORT_COLUMNS;

  constructor(
    private readonly prisma: PrismaService,
    private readonly assets: AssetsService,
    private readonly life: AssetLifecycle,
  ) {}

  private get db() {
    return this.prisma.client;
  }

  async validate(rows: Record<string, string>[]): Promise<ImportValidation> {
    const results: ImportRowResult[] = [];
    const seen = new Map<string, number>();
    for (let i = 0; i < rows.length; i++) {
      const { errors } = await this.check(rows[i], seen, i + 1);
      results.push({ row: i + 1, ok: errors.length === 0, errors });
    }
    const errorCount = results.filter((r) => !r.ok).length;
    return { total: rows.length, valid: rows.length - errorCount, errorCount, rows: results };
  }

  async apply(rows: Record<string, string>[], opts: ImportOptions): Promise<ImportApplyResult> {
    const seen = new Map<string, number>();
    const prepared: PreparedAsset[] = [];
    const bad: ImportRowResult[] = [];
    for (let i = 0; i < rows.length; i++) {
      const r = await this.check(rows[i], seen, i + 1);
      if (r.prepared) prepared.push(r.prepared);
      else bad.push({ row: i + 1, ok: false, errors: r.errors });
    }
    if (bad.length) throw new ApiError('IMPORT_HAS_ERRORS', `${bad.length} row(s) have errors; nothing was imported`, { errorRows: bad });
    const tags = await this.prisma.runInTx(async () => {
      const out: string[] = [];
      for (const p of prepared) out.push((await this.assets.persist(p, opts.actorId ?? this.life.actorId(), opts.batchId)).tag);
      return out;
    });
    return { created: tags.length, tags };
  }

  private async check(raw: Record<string, string>, seen: Map<string, number>, rowNo: number): Promise<{ errors: ImportRowError[]; prepared?: PreparedAsset }> {
    const errors: ImportRowError[] = [];
    const cell = (k: string) => (raw[k] ?? '').trim();
    for (const c of TEXT_COLUMNS) if (looksLikeFormula(cell(c))) errors.push({ field: c, message: 'cells that start with = + - @ are refused' });
    for (const k of Object.keys(raw))
      if (k.startsWith('cf:') && looksLikeFormula(cell(k)) && Number.isNaN(Number(cell(k)))) errors.push({ field: k, message: 'cells that start with = + - @ are refused' });
    if (errors.length) return { errors };

    const modelText = cell('itemModel');
    if (!modelText) return { errors: [{ field: 'itemModel', message: 'item model is required' }] };
    const models = await this.db.itemModel.findMany({
      where: {
        archivedAt: null,
        OR: [{ name: { equals: modelText, mode: 'insensitive' } }, { modelNumber: { equals: modelText, mode: 'insensitive' } }, { name: { contains: modelText, mode: 'insensitive' } }],
      },
      select: { id: true, name: true, manufacturer: true, modelNumber: true },
      take: 20,
    });
    const exact = models.filter(
      (m) =>
        m.name.toLowerCase() === modelText.toLowerCase() ||
        m.modelNumber?.toLowerCase() === modelText.toLowerCase() ||
        `${m.manufacturer ?? ''} ${m.name}`.trim().toLowerCase() === modelText.toLowerCase(),
    );
    const pick = exact.length ? exact : models;
    if (pick.length !== 1)
      return { errors: [{ field: 'itemModel', message: pick.length === 0 ? `item model "${modelText}" not found` : `item model "${modelText}" is ambiguous (${pick.length} matches)` }] };

    const locText = cell('location');
    const locs = locText
      ? await this.db.location.findMany({
          where: { archivedAt: null, OR: [{ path: { equals: locText, mode: 'insensitive' } }, { name: { equals: locText, mode: 'insensitive' } }] },
          select: { id: true },
        })
      : [];
    if (locs.length !== 1)
      errors.push({ field: 'location', message: locText ? (locs.length === 0 ? `location "${locText}" not found` : `location "${locText}" is ambiguous; use the full path`) : 'location is required' });
    let vendorId: string | undefined;
    if (cell('vendor')) {
      const v = await this.db.vendor.findMany({ where: { name: { equals: cell('vendor'), mode: 'insensitive' } }, select: { id: true }, take: 2 });
      if (v.length !== 1) errors.push({ field: 'vendor', message: `vendor "${cell('vendor')}" ${v.length === 0 ? 'not found' : 'is ambiguous'}` });
      else vendorId = v[0].id;
    }
    const customFields: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(raw)) {
      if (!k.startsWith('cf:') || (v ?? '').trim() === '') continue;
      const t = v.trim();
      customFields[k.slice(3)] = t === 'true' ? true : t === 'false' ? false : t !== '' && !Number.isNaN(Number(t)) && /^-?\d+(\.\d+)?$/.test(t) ? Number(t) : t;
    }
    if (errors.length) return { errors };

    const body = plainToInstance(CreateAssetBody, {
      itemModelId: pick[0].id,
      serial: cell('serial') || undefined,
      condition: cell('condition') ? cell('condition').toUpperCase() : undefined,
      locationId: locs[0].id,
      purchaseDate: cell('purchaseDate') || undefined,
      purchaseCost: cell('purchaseCost') || undefined,
      currency: cell('currency') ? cell('currency').toUpperCase() : undefined,
      vendorId,
      invoiceRef: cell('invoiceRef') || undefined,
      warrantyEnd: cell('warrantyEnd') || undefined,
      inServiceDate: cell('inServiceDate') || undefined,
      customFields: Object.keys(customFields).length ? customFields : undefined,
    });
    const shape = validateSync(body, { whitelist: true, forbidNonWhitelisted: true });
    if (shape.length) return { errors: flattenValidationErrors(shape) };

    if (body.serial) {
      const key = `${body.itemModelId}|${body.serial.toLowerCase()}`;
      const first = seen.get(key);
      if (first !== undefined) return { errors: [{ field: 'serial', message: `duplicate serial in the file (row ${first})` }] };
      seen.set(key, rowNo);
      const dup = await this.db.asset.findFirst({ where: { itemModelId: body.itemModelId, serial: body.serial }, select: { tag: true } });
      if (dup) return { errors: [{ field: 'serial', message: `serial already exists on asset ${dup.tag}` }] };
    }
    try {
      return { errors: [], prepared: await this.assets.prepareCreate(body, null) };
    } catch (e) {
      if (e instanceof ApiError && Array.isArray(e.details.fields)) return { errors: e.details.fields as ImportRowError[] };
      throw e;
    }
  }
}
