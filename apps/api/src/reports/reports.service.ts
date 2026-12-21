import { Injectable } from '@nestjs/common';
import type { Response } from 'express';
import { AuditAction } from '../audit/audit-actions';
import { AuditService } from '../audit/audit.service';
import { ApiError } from '../common/api-error';
import type { Principal, Scope } from '../common/permissions';
import { CsvExportService } from '../master/csv/csv-export.service';
import type { CsvColumn } from '../master/csv/csv';
import { AssetReportsProvider, assetReportDefinitions } from './asset-reports.provider';
import { FinanceReports, FINANCE_REPORTS } from './finance-reports';
import { holdingsPdf } from './holdings-pdf';
import { holderNamesOnly, reportScope, REPORTS_FINANCE, requireReportScope } from './report-access';
import { exportFilters, reportQuery } from './report-query';
import type { ReportColumn, ReportDefinition, ReportProvider, ReportRow } from './report.types';
import { StockReports, STOCK_REPORTS } from './stock-reports';

const MAX_EXPORT_ROWS = 50_000;

interface Report {
  definition: ReportDefinition;
  provider: ReportProvider;
}

function visibleColumns(id: string, columns: readonly ReportColumn[], principal: Principal): ReportColumn[] {
  if (holderNamesOnly(id, principal)) return columns.filter(({ key }) => key === 'holder');
  return columns.filter((column) => (!column.cost || principal.permissions.has('assets.cost.read')) && (!column.finance || principal.permissions.has(REPORTS_FINANCE)));
}

function visibleFilters(definition: ReportDefinition, principal: Principal) {
  // An HR holder-name report cannot support filters on details it does not disclose.
  if (holderNamesOnly(definition.id, principal)) return definition.filters.filter(({ key }) => key === 'holderId' || key === 'holder');
  return definition.filters.filter(({ cost }) => !cost || principal.permissions.has('assets.cost.read'));
}

function csvColumn(column: ReportColumn): CsvColumn<ReportRow> {
  const numeric = column.type === 'number' || column.type === 'money';
  const temporal = column.type === 'date' || column.type === 'datetime';
  return {
    header: column.label,
    type: numeric ? 'number' : temporal ? 'date' : 'text',
    value: (row) => {
      const value = row[column.key];
      if (value === null || value === undefined || typeof value !== 'string') return value;
      // Preserve decimal strings and ISO dates. Treat unexpected strings in typed columns as text cells.
      if ((numeric && !/^[+-]?\d+(?:\.\d+)?$/.test(value)) || (temporal && !/^\d{4}-\d{2}-\d{2}(?:T.+)?$/.test(value))) {
        return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
      }
      return value;
    },
  };
}

@Injectable()
export class ReportsService {
  private readonly reports = new Map<string, Report>();

  constructor(
    assets: AssetReportsProvider,
    stock: StockReports,
    finance: FinanceReports,
    private readonly csv: CsvExportService,
    private readonly audit: AuditService,
  ) {
    const groups = [
      { provider: assets, definitions: assetReportDefinitions },
      { provider: stock, definitions: STOCK_REPORTS },
      { provider: finance, definitions: FINANCE_REPORTS },
    ];
    for (const { provider, definitions } of groups) {
      for (const definition of definitions) {
        if (this.reports.has(definition.id)) throw new Error(`Duplicate report ${definition.id}`);
        this.reports.set(definition.id, { definition, provider });
      }
    }
  }

  catalogue(principal: Principal) {
    const data = Array.from(this.reports.values(), ({ definition }) => definition)
      .filter(({ id }) => reportScope(id, principal))
      .map((definition) => ({ ...definition, columns: visibleColumns(definition.id, definition.columns, principal), filters: visibleFilters(definition, principal) }));
    return { data };
  }

  async rows(id: string, query: Record<string, unknown>, principal: Principal) {
    const { report, scope } = this.get(id, principal);
    if (report.definition.format === 'pdf') throw ApiError.notFound('Report preview');
    const { filters, pagination } = reportQuery(query, visibleFilters(report.definition, principal));
    const { rows, columns, total } = await this.load(report, filters, principal, scope, pagination.take, pagination.skip);
    if (columns.some(({ type, cost, finance }) => type === 'money' || cost || finance)) {
      await this.audit.record({ action: AuditAction.REPORT_VIEW_SENSITIVE, entityType: 'report', after: { report: id, filters } });
    }
    return { data: rows, columns, meta: { page: pagination.page, pageSize: pagination.pageSize, total } };
  }

  async export(id: string, body: unknown, principal: Principal, res: Response) {
    const { report, scope } = this.get(id, principal);
    if (report.definition.format === 'pdf') throw ApiError.notFound('CSV report');
    const filters = exportFilters(body, visibleFilters(report.definition, principal));
    const { rows, columns } = await this.download(report, filters, principal, scope);
    return this.csv.respond(res, { entity: id, fileName: id, columns: columns.map(csvColumn), rows, filters });
  }

  async holdings(query: Record<string, unknown>, principal: Principal): Promise<Buffer> {
    const { report, scope } = this.get('holdings-sheet', principal);
    const { filters } = reportQuery(query, report.definition.filters, false);
    const { rows, columns } = await this.download(report, filters, principal, scope);
    const pdf = await holdingsPdf(report.definition.title, columns, rows);
    await this.audit.record({ action: AuditAction.EXPORT_PDF, entityType: 'report', after: { report: report.definition.id, filters, rowCount: rows.length } });
    return pdf;
  }

  private get(id: string, principal: Principal) {
    const report = this.reports.get(id);
    if (!report) throw ApiError.notFound('Report');
    return { report, scope: requireReportScope(id, principal) };
  }

  private async download(report: Report, filters: Record<string, string>, principal: Principal, scope: Scope) {
    const result = await this.load(report, filters, principal, scope, MAX_EXPORT_ROWS + 1, 0);
    if (result.total > MAX_EXPORT_ROWS || result.rows.length > MAX_EXPORT_ROWS) {
      throw ApiError.validation([{ field: 'filters', message: `Export is limited to ${MAX_EXPORT_ROWS} rows. Narrow the filters.` }]);
    }
    return result;
  }

  private async load(report: Report, filters: Record<string, string>, principal: Principal, scope: Scope, limit: number, offset: number) {
    const { definition, provider } = report;
    const result = await provider.load(definition.id, filters, principal, scope, limit, offset);
    const columns = visibleColumns(definition.id, [...definition.columns, ...(result.columns ?? [])], principal);
    const rows = result.rows.map((row) => Object.fromEntries(columns.map(({ key }) => [key, row[key] ?? null])));
    return { rows, columns, total: result.total };
  }
}
