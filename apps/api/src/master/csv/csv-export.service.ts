import { Injectable } from '@nestjs/common';
import type { Response } from 'express';
import { AuditAction } from '../../audit/audit-actions';
import { AuditService } from '../../audit/audit.service';
import { PrismaService } from '../../prisma/prisma.service';
import { CsvColumn, toCsv } from './csv';

export interface CsvExportInput<T> {
  /** Entity name written to the audit row, for example `vendors`. */
  entity: string;
  /** File name without extension. */
  fileName: string;
  columns: readonly CsvColumn<T>[];
  rows: readonly T[];
  /** The filters as the caller sent them; written to the audit row with the row count. */
  filters?: unknown;
}

/**
 * Reusable CSV export (FR-MDS-025): UTF-8 with BOM, formula-safe cells, one `export.csv` audit row with
 * the filters and the row count. Call it from a `POST <list>/export` route (never a GET link).
 */
@Injectable()
export class CsvExportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** Builds the document and writes the audit row. The caller sends it (see `send`). */
  async build<T>(input: CsvExportInput<T>): Promise<{ fileName: string; body: string; rowCount: number }> {
    const body = toCsv(input.columns, input.rows, { bom: true });
    await this.prisma.runInTx(() =>
      this.audit.record({
        action: AuditAction.EXPORT_CSV,
        entityType: 'export',
        after: { entity: input.entity, fileName: `${input.fileName}.csv`, filters: input.filters ?? {}, rowCount: input.rows.length },
      }),
    );
    return { fileName: `${input.fileName}.csv`, body, rowCount: input.rows.length };
  }

  async respond<T>(res: Response, input: CsvExportInput<T>): Promise<void> {
    const out = await this.build(input);
    res.status(200);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${out.fileName}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.send(Buffer.from(out.body, 'utf8'));
  }
}
