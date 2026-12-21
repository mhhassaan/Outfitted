import { Body, Controller, Get, HttpCode, Post, Query } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { IsOptional, IsString, Matches } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { AuditAction } from '../audit/audit-actions';
import { AuditService } from '../audit/audit.service';
import { requireReportScope } from '../reports/report-access';
import { Audited } from '../audit/audited.decorator';
import { CurrentPrincipal } from '../auth/current-principal.decorator';
import { ApiErrorResponses } from '../common/api-docs';
import { Principal, RequirePermission } from '../common/permissions';
import { flatQuery } from '../assets/flat-query';
import { StockJobsService } from './stock-jobs.service';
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

export class RunJobBody {
  @ApiPropertyOptional({ example: '2026-12-01', description: 'Business day to run for (Asia/Karachi). Defaults to today.' }) @IsOptional() @IsString() @Matches(/^\d{4}-\d{2}-\d{2}$/) asOf?: string;
}

/** On demand runs of the stock jobs (SRS 5.4). */
@ApiTags('jobs')
@ApiCookieAuth()
@Controller('jobs')
export class StockJobsController {
  constructor(private readonly jobs: StockJobsService) {}

  @Post('low-stock/run')
  @HttpCode(200)
  @RequirePermission(StockPerm.JOBS_RUN)
  @Audited(AuditAction.JOB_RUN)
  @ApiOperation({ summary: 'Run the low-stock job now: LOW_STOCK alerts once on crossing, then once a day' })
  @ApiErrorResponses(400, 401, 403)
  lowStock(@Body() body: RunJobBody, @CurrentPrincipal() p: Principal) {
    return this.jobs.runLowStock({ trigger: 'MANUAL', userId: p.userId, asOf: body.asOf });
  }

  @Post('stock-count-reminder/run')
  @HttpCode(200)
  @RequirePermission(StockPerm.JOBS_RUN)
  @Audited(AuditAction.JOB_RUN)
  @ApiOperation({ summary: 'Run the monthly stock count reminder now (acts only on the first working day of the month)' })
  @ApiErrorResponses(400, 401, 403)
  countReminder(@Body() body: RunJobBody, @CurrentPrincipal() p: Principal) {
    return this.jobs.runCountReminder({ trigger: 'MANUAL', userId: p.userId, asOf: body.asOf });
  }
}
