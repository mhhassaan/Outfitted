import { Injectable } from '@nestjs/common';
import type { ImportBatch, ImportRowError, Prisma } from '@prisma/client';
import { createHash, randomUUID } from 'node:crypto';
import { AuditAction } from '../../audit/audit-actions';
import { AuditService } from '../../audit/audit.service';
import { ApiError } from '../../common/api-error';
import { ClockService } from '../../common/clock.service';
import { Page, parsePagination, parseSort, toPage } from '../../common/pagination';
import { Principal } from '../../common/permissions';
import { PrismaService } from '../../prisma/prisma.service';
import { SettingsService } from '../../settings/settings.service';
import { AttachmentStorage } from '../attachments/attachment-storage.service';
import { CsvParseError, parseCsv, toCsv, unescapeCell } from '../csv/csv';
import { enumFilter, filtersOf, orderBy, boolFilter, uuidFilter } from '../master.util';
import { ENTITY_KIND, ENTITY_PERMISSIONS, IMPORT_ENTITIES, ImportEntity, ImportPlan, ImportRegistry, ImportRow, Importer, RowError, mayImport } from './import.types';
import type { ImportBatchView, ListImportsQuery } from './imports.dto';

export const MAX_IMPORT_BYTES = 5_242_880;
export const DRY_RUN_VALID_MINUTES = 60;
export const ERROR_VIEW_LIMIT = 200;
/** Stored error rows per batch; the counts always cover every row. */
const ERROR_STORE_LIMIT = 10_000;
const DOWNLOADED = 'DOWNLOADED';
const FILTERS = ['entity', 'dryRun', 'byUserId'] as const;

const kindToEntity = (k: string): ImportEntity => IMPORT_ENTITIES.find((e) => ENTITY_KIND[e] === k) as ImportEntity;

/** The shared CSV import service (FR-MDS-020 to 025). */
@Injectable()
export class ImportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly registry: ImportRegistry,
    private readonly settings: SettingsService,
    private readonly clock: ClockService,
    private readonly storage: AttachmentStorage,
  ) {}

  // ---- guards -----------------------------------------------------------------------------------------------------

  private importer(entity: string): { importer: Importer; entity: ImportEntity } {
    const imp = this.registry.get(entity);
    if (!imp) throw ApiError.notFound('Import entity', { entity });
    return { importer: imp, entity: imp.entity };
  }

  private assertMay(p: Principal, entity: ImportEntity): void {
    if (!mayImport(p, entity)) throw ApiError.forbidden('Missing permission', { required: ENTITY_PERMISSIONS[entity] });
  }

  // ---- template ---------------------------------------------------------------------------------------------------

  template(entityName: string, p: Principal): { fileName: string; body: string } {
    const { importer, entity } = this.importer(entityName);
    this.assertMay(p, entity);
    const cols = importer.columns;
    const body = toCsv(
      cols.map((c) => ({ header: c.name, value: (row: string[]) => row[cols.indexOf(c)] })),
      [cols.map((c) => c.example)],
      { bom: true },
    );
    return { fileName: `${entity}-import-template.csv`, body };
  }

  // ---- upload and run ---------------------------------------------------------------------------------------------

  private decode(file: Express.Multer.File | undefined): { bytes: Buffer; text: string } {
    if (!file) throw ApiError.validation([{ field: 'file', message: 'a CSV file is required (multipart field "file")' }]);
    const bytes = file.buffer;
    if (bytes.length > MAX_IMPORT_BYTES) throw new ApiError('FILE_TOO_LARGE', 'The file is larger than 5 MB', { maxBytes: MAX_IMPORT_BYTES });
    if (bytes.length === 0) throw ApiError.validation([{ field: 'file', message: 'the file is empty' }]);
    if (!/\.csv$/i.test(file.originalname)) throw new ApiError('FILE_TYPE_NOT_ALLOWED', 'Only .csv files are accepted', { allowed: ['text/csv'] });
    if (bytes.includes(0)) throw new ApiError('FILE_TYPE_NOT_ALLOWED', 'The file is not a text CSV', { allowed: ['text/csv'] });
    try {
      return { bytes, text: new TextDecoder('utf-8', { fatal: true }).decode(bytes) };
    } catch {
      throw ApiError.validation([{ field: 'file', message: 'the file must be UTF-8 text' }]);
    }
  }

  private parse(importer: Importer, text: string, maxRows: number): { rows: ImportRow[]; shapeErrors: RowError[] } {
    let table: string[][];
    try {
      table = parseCsv(text);
    } catch (e) {
      if (e instanceof CsvParseError) throw ApiError.validation([{ field: 'file', message: e.message }]);
      throw e;
    }
    if (table.length === 0) throw ApiError.validation([{ field: 'file', message: 'the header row is missing' }]);
    const header = table[0].map((h) => unescapeCell(h).trim().toLowerCase());
    const known = new Set(importer.columns.map((c) => c.name));
    const problems: { field: string; message: string }[] = [];
    for (const c of importer.columns) if (c.required && !header.includes(c.name)) problems.push({ field: c.name, message: 'required column is missing from the header row' });
    if (!importer.allowExtraColumns) for (const h of header) if (!known.has(h)) problems.push({ field: h || '(empty)', message: 'unknown column' });
    const dup = header.filter((h, i) => h && header.indexOf(h) !== i);
    for (const d of new Set(dup)) problems.push({ field: d, message: 'column appears more than once' });
    if (problems.length) throw ApiError.validation(problems, 'The header row is not valid');
    const data = table.slice(1);
    if (data.length < 1) throw ApiError.validation([{ field: 'file', message: 'the file has no data rows' }]);
    if (data.length > maxRows) throw ApiError.validation([{ field: 'file', message: `the file has ${data.length} rows; at most ${maxRows} are allowed` }], 'Too many rows');
    const shapeErrors: RowError[] = [];
    const rows: ImportRow[] = [];
    data.forEach((cells, i) => {
      const number = i + 2;
      if (cells.length !== header.length) {
        shapeErrors.push({ row: number, code: 'COLUMN_COUNT', message: `expected ${header.length} cells, found ${cells.length}` });
        return;
      }
      const values: Record<string, string> = {};
      header.forEach((h, j) => {
        if (h) values[h] = unescapeCell(cells[j]).trim();
      });
      rows.push({ number, values });
    });
    return { rows, shapeErrors };
  }

  async run(entityName: string, file: Express.Multer.File | undefined, dryRun: boolean, p: Principal): Promise<ImportBatchView> {
    const { importer, entity } = this.importer(entityName);
    this.assertMay(p, entity);
    const { bytes, text } = this.decode(file);
    const maxRows = await this.settings.get<number>('import.maxRows');
    const { rows, shapeErrors } = this.parse(importer, text, maxRows);
    const fileHash = createHash('sha256').update(bytes).digest('hex');
    const fileName = (file as Express.Multer.File).originalname.slice(0, 255);
    const totalRows = rows.length + shapeErrors.length;

    if (!dryRun) return this.realRun({ importer, entity, rows, shapeErrors, fileHash, fileName, totalRows, p });

    const plan = await importer.validate(rows, p);
    const errors = [...shapeErrors, ...plan.errors].sort((a, b) => a.row - b.row);
    const batch = await this.prisma.runInTx(async () => {
      const b = await this.saveBatch({ entity, dryRun: true, status: 'VALIDATED', fileName, fileHash, totalRows, plan, errors, p });
      await this.audit.record({
        action: AuditAction.IMPORT_DRYRUN,
        entityType: 'import_batch',
        entityId: b.id,
        after: { entity, fileName, fileHash, totalRows, toCreate: plan.toCreate, toUpdate: plan.toUpdate, rejected: b.rejected },
      });
      return b;
    });
    return this.view(batch, await this.errorsOf(batch.id, ERROR_VIEW_LIMIT), errors.length);
  }

  private async saveBatch(a: {
    entity: ImportEntity;
    dryRun: boolean;
    status: 'VALIDATED' | 'FAILED';
    fileName: string;
    fileHash: string;
    totalRows: number;
    plan: ImportPlan;
    errors: RowError[];
    sourceBatchId?: string;
    p: Principal;
  }): Promise<ImportBatch> {
    const db = this.prisma.client;
    const rejected = new Set(a.errors.map((e) => e.row)).size;
    const b = await db.importBatch.create({
      data: {
        entity: ENTITY_KIND[a.entity],
        dryRun: a.dryRun,
        sourceBatchId: a.sourceBatchId ?? null,
        status: a.status,
        fileName: a.fileName,
        fileHash: a.fileHash,
        totalRows: a.totalRows,
        toCreate: rejected ? a.plan.toCreate : a.plan.toCreate,
        toUpdate: a.plan.toUpdate,
        rejected,
        uploadedById: a.p.userId,
      },
    });
    const stored = a.errors.slice(0, ERROR_STORE_LIMIT);
    for (let i = 0; i < stored.length; i += 1000) {
      await db.importRowError.createMany({
        data: stored.slice(i, i + 1000).map((e) => ({
          importBatchId: b.id,
          rowNumber: e.row,
          column: e.column?.slice(0, 60) ?? null,
          code: e.code.slice(0, 40),
          message: e.message.slice(0, 300),
          value: e.value?.slice(0, 200) ?? null,
        })),
      });
    }
    return b;
  }

  private async realRun(a: {
    importer: Importer;
    entity: ImportEntity;
    rows: ImportRow[];
    shapeErrors: RowError[];
    fileHash: string;
    fileName: string;
    totalRows: number;
    p: Principal;
  }): Promise<ImportBatchView> {
    const { importer, entity, p } = a;
    const db = this.prisma.client;
    const since = new Date(this.clock.now().getTime() - DRY_RUN_VALID_MINUTES * 60_000);
    const dry = await db.importBatch.findFirst({
      where: { entity: ENTITY_KIND[entity], fileHash: a.fileHash, dryRun: true, status: 'VALIDATED', rejected: 0, createdAt: { gte: since } },
      orderBy: { createdAt: 'desc' },
    });
    if (!dry) {
      const rejectedDry = await db.importBatch.findFirst({
        where: { entity: ENTITY_KIND[entity], fileHash: a.fileHash, dryRun: true, createdAt: { gte: since } },
        orderBy: { createdAt: 'desc' },
        select: { id: true, rejected: true },
      });
      throw new ApiError(
        'IMPORT_HAS_ERRORS',
        rejectedDry && rejectedDry.rejected > 0
          ? 'The last dry run of this file found errors; correct the file and run a new dry run'
          : `Run a dry run of this exact file first (it must pass within the last ${DRY_RUN_VALID_MINUTES} minutes)`,
        {
          errorRows: rejectedDry?.rejected ?? 0,
          dryRunBatchId: rejectedDry?.id ?? null,
          reason: rejectedDry ? 'DRY_RUN_HAS_ERRORS' : 'NO_PASSING_DRY_RUN',
        },
      );
    }
    if (await db.importBatch.findFirst({ where: { entity: ENTITY_KIND[entity], fileHash: a.fileHash, dryRun: false, status: 'APPLIED' }, select: { id: true } })) {
      throw ApiError.conflict('This file has already been imported', { field: 'fileHash' });
    }
    // The data may have changed since the dry run: validate again right before writing.
    const plan = await importer.validate(a.rows, p);
    const errors = [...a.shapeErrors, ...plan.errors].sort((x, y) => x.row - y.row);
    if (errors.length) {
      const failed = await this.prisma.runInTx(() =>
        this.saveBatch({ entity, dryRun: false, status: 'FAILED', fileName: a.fileName, fileHash: a.fileHash, totalRows: a.totalRows, plan, errors, sourceBatchId: dry.id, p }),
      );
      await this.notifyFinished(p.userId, entity, failed.id, 0, 0, failed.rejected);
      throw new ApiError('IMPORT_HAS_ERRORS', 'The file has errors; nothing was imported', { errorRows: failed.rejected, batchId: failed.id });
    }
    await importer.prepare?.(plan);
    let credKey: string | null = null;
    try {
      const batch = await this.prisma.runInTx(
        async () => {
          const tdb = this.prisma.client;
          const b = await this.saveBatch({
            entity,
            dryRun: false,
            status: 'VALIDATED',
            fileName: a.fileName,
            fileHash: a.fileHash,
            totalRows: a.totalRows,
            plan,
            errors: [],
            sourceBatchId: dry.id,
            p,
          });
          const result = await importer.apply(plan, { batchId: b.id, principal: p });
          if (result.credentials?.length) {
            const csv = toCsv(
              [
                { header: 'employee_code', value: (c: (typeof result.credentials)[number]) => c.employeeCode },
                { header: 'name', value: (c: (typeof result.credentials)[number]) => c.name },
                { header: 'email', value: (c: (typeof result.credentials)[number]) => c.email },
                // generated from a look-alike free alphabet; typed as a number column so nothing is escaped or altered
                { header: 'temporary_password', value: (c: (typeof result.credentials)[number]) => c.temporaryPassword, type: 'number' as const },
              ],
              result.credentials,
              { bom: true },
            );
            credKey = await this.storage.putTemp(`${randomUUID()}.csv`, Buffer.from(csv, 'utf8'));
          }
          const applied = await tdb.importBatch.update({
            where: { id: b.id },
            data: { status: 'APPLIED', appliedById: p.userId, appliedAt: this.clock.now(), toCreate: result.created, toUpdate: result.updated, credentialsFileKey: credKey },
          });
          await this.audit.record({
            action: AuditAction.IMPORT_RUN,
            entityType: 'import_batch',
            entityId: b.id,
            after: { entity, fileName: a.fileName, fileHash: a.fileHash, totalRows: a.totalRows, created: result.created, updated: result.updated, sourceBatchId: dry.id },
          });
          await this.notifyFinished(p.userId, entity, b.id, result.created, result.updated, 0);
          return applied;
        },
        { timeoutMs: 600_000 },
      );
      return this.view(batch, [], 0);
    } catch (e) {
      if (credKey) await this.storage.takeTemp(credKey);
      throw e;
    }
  }

  /** IMPORT_FINISHED (SRS 5.3): the person who ran the import hears about the outcome; one row per batch. */
  private async notifyFinished(userId: string, entity: string, batchId: string, created: number, updated: number, rejected: number): Promise<void> {
    await this.prisma.client.notification.createMany({
      data: [
        {
          userId,
          type: 'IMPORT_FINISHED',
          title: rejected ? 'Import failed' : 'Import finished',
          message: `Import ${entity}: ${created} created, ${updated} updated, ${rejected} rejected.`.slice(0, 500),
          dedupeKey: `IMPORT_FINISHED:${batchId}`,
          link: '/settings/imports',
          entityType: 'import_batch',
          entityId: batchId,
        },
      ],
      skipDuplicates: true,
    });
  }

  // ---- reads ------------------------------------------------------------------------------------------------------

  private async errorsOf(batchId: string, take?: number): Promise<ImportRowError[]> {
    return this.prisma.client.importRowError.findMany({ where: { importBatchId: batchId }, orderBy: [{ rowNumber: 'asc' }, { createdAt: 'asc' }], ...(take ? { take } : {}) });
  }

  private view(b: ImportBatch, errors: { rowNumber?: number; row?: number; column: string | null; value: string | null; message: string; code: string }[], errorCount: number): ImportBatchView {
    const applied = !b.dryRun && b.status === 'APPLIED';
    return {
      id: b.id,
      entity: kindToEntity(b.entity),
      dryRun: b.dryRun,
      status: b.status,
      fileName: b.fileName,
      fileHash: b.fileHash,
      totalRows: b.totalRows,
      toCreate: b.toCreate,
      toUpdate: b.toUpdate,
      rejected: b.rejected,
      ...(applied ? { created: b.toCreate, updated: b.toUpdate } : {}),
      errors: errors.slice(0, ERROR_VIEW_LIMIT).map((e) => ({ row: (e.rowNumber ?? e.row) as number, column: e.column ?? null, value: e.value ?? null, message: e.message, code: e.code })),
      errorCount,
      credentialsAvailable: !!b.credentialsFileKey && b.credentialsFileKey !== DOWNLOADED,
      sourceBatchId: b.sourceBatchId,
      uploadedById: b.uploadedById,
      appliedAt: b.appliedAt?.toISOString() ?? null,
      createdAt: b.createdAt.toISOString(),
    };
  }

  private async batch(id: string, p: Principal): Promise<ImportBatch> {
    const b = await this.prisma.client.importBatch.findUnique({ where: { id } });
    if (!b) throw ApiError.notFound('Import batch');
    this.assertMay(p, kindToEntity(b.entity));
    return b;
  }

  async get(id: string, p: Principal): Promise<ImportBatchView> {
    const b = await this.batch(id, p);
    const count = await this.prisma.client.importRowError.count({ where: { importBatchId: id } });
    return this.view(b, await this.errorsOf(id, ERROR_VIEW_LIMIT), count);
  }

  async list(q: ListImportsQuery, p: Principal): Promise<Page<ImportBatchView>> {
    const allowed = IMPORT_ENTITIES.filter((e) => mayImport(p, e));
    if (allowed.length === 0) throw ApiError.forbidden('Missing permission', { required: [...new Set(IMPORT_ENTITIES.flatMap((e) => ENTITY_PERMISSIONS[e]))] });
    const f = filtersOf(q, FILTERS);
    const paging = parsePagination(q);
    const sort = parseSort(q.sort, ['createdAt', 'entity'], [{ field: 'createdAt', direction: 'desc' }]);
    const and: Prisma.ImportBatchWhereInput[] = [{ entity: { in: allowed.map((e) => ENTITY_KIND[e]) } }];
    const ent = enumFilter(f, 'entity', IMPORT_ENTITIES);
    if (ent) and.push({ entity: { in: ent.map((e) => ENTITY_KIND[e]) } });
    const dry = boolFilter(f, 'dryRun');
    if (dry !== undefined) and.push({ dryRun: dry });
    const by = uuidFilter(f, 'byUserId');
    if (by) and.push({ uploadedById: { in: by } });
    const where: Prisma.ImportBatchWhereInput = { AND: and };
    const db = this.prisma.client;
    const [total, rows] = await Promise.all([db.importBatch.count({ where }), db.importBatch.findMany({ where, orderBy: orderBy(sort), skip: paging.skip, take: paging.take })]);
    return toPage(
      rows.map((b) => this.view(b, [], b.rejected)),
      total,
      paging,
    );
  }

  /** Every stored error as a formula-safe CSV (FR-MDS-021). */
  async errorsCsv(id: string, p: Principal): Promise<{ fileName: string; body: string }> {
    const b = await this.batch(id, p);
    const rows = await this.errorsOf(id);
    const body = toCsv(
      [
        { header: 'row', value: (e: ImportRowError) => e.rowNumber, type: 'number' },
        { header: 'column', value: (e: ImportRowError) => e.column },
        { header: 'value', value: (e: ImportRowError) => e.value },
        { header: 'message', value: (e: ImportRowError) => e.message },
        { header: 'code', value: (e: ImportRowError) => e.code },
      ],
      rows,
      { bom: true },
    );
    return { fileName: `${kindToEntity(b.entity)}-import-${b.id}-errors.csv`, body };
  }

  /** The users import credentials: the importer only, once (410 afterwards). Deleted from disk when read. */
  async credentialsCsv(id: string, p: Principal): Promise<{ fileName: string; body: Buffer }> {
    const b = await this.batch(id, p);
    if (b.entity !== 'USERS' || b.uploadedById !== p.userId || !b.credentialsFileKey) throw ApiError.notFound('Credentials file');
    if (b.credentialsFileKey === DOWNLOADED) throw new ApiError('GONE', 'The credentials file was already downloaded', { batchId: id });
    const claimed = await this.prisma.client.importBatch.updateMany({ where: { id, credentialsFileKey: b.credentialsFileKey }, data: { credentialsFileKey: DOWNLOADED } });
    if (claimed.count !== 1) throw new ApiError('GONE', 'The credentials file was already downloaded', { batchId: id });
    const bytes = await this.storage.takeTemp(b.credentialsFileKey);
    if (!bytes) throw new ApiError('GONE', 'The credentials file is no longer available', { batchId: id });
    return { fileName: `users-import-${id}-credentials.csv`, body: bytes };
  }
}
