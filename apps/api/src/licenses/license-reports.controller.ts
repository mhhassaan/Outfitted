import { Body, Controller, Get, HttpCode, Post, Query } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { AuditAction } from '../audit/audit-actions';
import { AuditService } from '../audit/audit.service';
import { requireReportScope } from '../reports/report-access';
import { Audited } from '../audit/audited.decorator';
import { CurrentPrincipal } from '../auth/current-principal.decorator';
import { ApiErrorResponses } from '../common/api-docs';
import { Principal, RequirePermission } from '../common/permissions';
import { flatQuery } from '../assets/flat-query';
import { LicPerm } from './license-permissions';
import { LicenseJobsService } from './license-jobs.service';
import { LicenseReclaimService } from './license-reclaim.service';
import { LicenseReportsService } from './license-reports.service';
import { RunJobBody } from './licenses.dto';

const docs =
  (...filters: string[]) =>
  (target: object, key: string | symbol, d: PropertyDescriptor) =>
    filters.forEach((f) => ApiQuery({ name: `filter[${f}]`, required: false })(target, key, d));

/** Original license summaries used by license clients. Filterable row reports use the reports module. */
@ApiTags('reports')
@ApiCookieAuth()
@Controller('reports')
export class LicenseReportsController {
  constructor(
    private readonly reports: LicenseReportsService,
    private readonly reclaim: LicenseReclaimService,
    private readonly audit: AuditService,
  ) {}

  @Get('license-spend')
  @RequirePermission(LicPerm.READ)
  @docs('groupBy', 'licenseId')
  @ApiOperation({ summary: 'Monthly spend in PKR per license, category, department or employee (filter[groupBy]); ONE_TIME is one-off spend (BR-107)' })
  @ApiErrorResponses(400, 401, 403)
  async spend(@Query() raw: Record<string, unknown>, @CurrentPrincipal() p: Principal) {
    const report = 'license-spend';
    requireReportScope(report, p, 'ALL');
    const query = flatQuery(raw);
    const result = await this.reports.spend(query, p);
    await this.audit.record({ action: AuditAction.REPORT_VIEW_SENSITIVE, entityType: 'report', after: { report, filters: query.filter ?? {} } });
    return result;
  }

  @Get('license-unused-seats')
  @RequirePermission(LicPerm.READ)
  @docs('licenseId')
  @ApiOperation({ summary: 'Unused seats and the cost wasted per month, with the unused percent (R16, FR-LIC-019)' })
  @ApiErrorResponses(400, 401, 403)
  async unused(@Query() raw: Record<string, unknown>, @CurrentPrincipal() p: Principal) {
    const report = 'license-unused-seats';
    requireReportScope(report, p, 'ALL');
    const query = flatQuery(raw);
    const result = await this.reports.unusedSeats(query, p);
    await this.audit.record({ action: AuditAction.REPORT_VIEW_SENSITIVE, entityType: 'report', after: { report, filters: query.filter ?? {} } });
    return result;
  }

  @Get('license-renewals')
  @RequirePermission(LicPerm.READ)
  @docs('days')
  @ApiOperation({ summary: 'Renewals due within filter[days] (default 60)' })
  @ApiErrorResponses(400, 401, 403)
  async renewals(@Query() raw: Record<string, unknown>, @CurrentPrincipal() p: Principal) {
    const report = 'license-renewals';
    requireReportScope(report, p, 'ALL');
    const query = flatQuery(raw);
    const result = await this.reports.renewalsDue(query, p);
    await this.audit.record({ action: AuditAction.REPORT_VIEW_SENSITIVE, entityType: 'report', after: { report, filters: query.filter ?? {} } });
    return result;
  }

  @Get('seat-reclaim-candidates')
  @RequirePermission(LicPerm.READ)
  @docs('licenseId', 'days', 'noticeStatus')
  @ApiOperation({ summary: 'Seats unused for the period with last used, seat cost and notice status (R34)' })
  @ApiErrorResponses(400, 401, 403)
  async candidates(@Query() raw: Record<string, unknown>, @CurrentPrincipal() p: Principal) {
    const report = 'seat-reclaim-candidates';
    requireReportScope(report, p, 'ALL');
    const query = flatQuery(raw);
    const result = await this.reclaim.candidates(query, p);
    await this.audit.record({ action: AuditAction.REPORT_VIEW_SENSITIVE, entityType: 'report', after: { report, filters: query.filter ?? {} } });
    return result;
  }
}

/** On demand runs of the license jobs (SRS 5.4). */
@ApiTags('jobs')
@ApiCookieAuth()
@Controller('jobs')
export class LicenseJobsController {
  constructor(private readonly jobs: LicenseJobsService) {}

  @Post('license-renewals/run')
  @HttpCode(200)
  @RequirePermission(LicPerm.JOBS_RUN)
  @Audited(AuditAction.JOB_RUN)
  @ApiOperation({ summary: 'Run the license renewals job now: 30 and 7 day alerts, auto-renewal on the date, EXPIRED without auto-renew. Safe to repeat' })
  @ApiErrorResponses(400, 401, 403, 422)
  renewals(@Body() body: RunJobBody, @CurrentPrincipal() p: Principal) {
    return this.jobs.runRenewals({ trigger: 'MANUAL', userId: p.userId, asOf: body.asOf });
  }

  @Post('license-reclaim/run')
  @HttpCode(200)
  @RequirePermission(LicPerm.JOBS_RUN)
  @Audited(AuditAction.JOB_RUN)
  @ApiOperation({ summary: 'Run the seat reclaim job now: a revoke task for IT for every notice past its period without a reply. Safe to repeat' })
  @ApiErrorResponses(400, 401, 403, 422)
  reclaim(@Body() body: RunJobBody, @CurrentPrincipal() p: Principal) {
    return this.jobs.runReclaim({ trigger: 'MANUAL', userId: p.userId, asOf: body.asOf });
  }

  @Post('license-unused-report/run')
  @HttpCode(200)
  @RequirePermission(LicPerm.JOBS_RUN)
  @Audited(AuditAction.JOB_RUN)
  @ApiOperation({ summary: 'Run the monthly unused seats notice now (one per license and month)' })
  @ApiErrorResponses(400, 401, 403, 422)
  unusedReport(@Body() body: RunJobBody, @CurrentPrincipal() p: Principal) {
    return this.jobs.runUnusedReport({ trigger: 'MANUAL', userId: p.userId, asOf: body.asOf });
  }
}
