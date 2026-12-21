import { Controller, Get, Query } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';

import { AuditAction } from '../audit/audit-actions';
import { AuditService } from '../audit/audit.service';
import { requireReportScope } from '../reports/report-access';

import { CurrentPrincipal } from '../auth/current-principal.decorator';
import { ApiErrorResponses } from '../common/api-docs';
import { Principal, RequirePermission } from '../common/permissions';
import { flatQuery } from '../assets/flat-query';

import { StockQueryService } from './stock-query.service';
import { StockPerm } from './stock-permissions';

const docs =
  (...filters: string[]) =>
  (target: object, key: string | symbol, d: PropertyDescriptor) =>
    filters.forEach((f) => ApiQuery({ name: `filter[${f}]`, required: false })(target, key, d));

/** Original stock summaries used by stock clients. Filterable row reports use the reports module. */
@ApiTags('reports')
@ApiCookieAuth()
@Controller('reports')
export class StockReportsController {
  constructor(
    private readonly query: StockQueryService,
    private readonly audit: AuditService,
  ) {}

  @Get('stock-levels')
  @RequirePermission(StockPerm.READ)
  @docs('stockLocationId', 'itemModelId', 'categoryId', 'belowReorder', 'kind')
  @ApiOperation({ summary: 'Levels with the reorder flag and value at the average cost (reports.view and stock.read)' })
  @ApiErrorResponses(400, 401, 403)
  async levels(@Query() raw: Record<string, unknown>, @CurrentPrincipal() p: Principal) {
    const report = 'stock-levels';
    requireReportScope(report, p, 'ALL');
    const query = flatQuery(raw);
    const result = await this.query.reportLevels(query, p);
    await this.audit.record({ action: AuditAction.REPORT_VIEW_SENSITIVE, entityType: 'report', after: { report, filters: query.filter ?? {} } });
    return result;
  }

  @Get('stock-usage-by-floor')
  @RequirePermission(StockPerm.READ)
  @docs('from', 'to', 'floor')
  @ApiOperation({ summary: 'Bulk issue quantity and value per floor pantry and month (reports.view and stock.read)' })
  @ApiErrorResponses(400, 401, 403)
  async usage(@Query() raw: Record<string, unknown>, @CurrentPrincipal() p: Principal) {
    const report = 'stock-usage-by-floor';
    requireReportScope(report, p, 'ALL');
    const query = flatQuery(raw);
    const result = await this.query.reportUsageByFloor(query, p);
    await this.audit.record({ action: AuditAction.REPORT_VIEW_SENSITIVE, entityType: 'report', after: { report, filters: query.filter ?? {} } });
    return result;
  }

  @Get('shrinkage')
  @RequirePermission(StockPerm.READ)
  @docs('from', 'to', 'floor')
  @ApiOperation({ summary: 'Value lost per item, floor and reason code (reports.view and stock.read)' })
  @ApiErrorResponses(400, 401, 403)
  async shrinkage(@Query() raw: Record<string, unknown>, @CurrentPrincipal() p: Principal) {
    const report = 'shrinkage';
    requireReportScope(report, p, 'ALL');
    const query = flatQuery(raw);
    const result = await this.query.reportShrinkage(query, p);
    await this.audit.record({ action: AuditAction.REPORT_VIEW_SENSITIVE, entityType: 'report', after: { report, filters: query.filter ?? {} } });
    return result;
  }
}
