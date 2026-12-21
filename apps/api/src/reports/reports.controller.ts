import { Body, Controller, Get, Header, HttpCode, Param, Post, Query, Res } from '@nestjs/common';
import { ApiBody, ApiCookieAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { AuditAction } from '../audit/audit-actions';
import { Audited } from '../audit/audited.decorator';
import { CurrentPrincipal } from '../auth/current-principal.decorator';
import { ApiErrorResponses } from '../common/api-docs';
import { Principal, RequirePermission } from '../common/permissions';
import { REPORTS_VIEW } from './report-access';
import { ReportsService } from './reports.service';

@ApiTags('reports')
@ApiCookieAuth()
@Controller('reports')
@RequirePermission(REPORTS_VIEW)
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Catalogue of reports, filters and columns available to the caller' })
  @ApiErrorResponses(401, 403)
  catalogue(@CurrentPrincipal() principal: Principal) {
    return this.reports.catalogue(principal);
  }

  @Get('holdings-sheet')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Printable holdings sheet for one employee' })
  @ApiQuery({ name: 'userId', required: true })
  @ApiErrorResponses(400, 401, 403, 404)
  async holdings(@Query() query: Record<string, unknown>, @CurrentPrincipal() principal: Principal, @Res() res: Response): Promise<void> {
    const pdf = await this.reports.holdings(query, principal);
    res.status(200).set({ 'Content-Type': 'application/pdf', 'Content-Disposition': 'attachment; filename="holdings-sheet.pdf"' }).send(pdf);
  }

  @Get([':id/rows', ':id'])
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Page of filtered report rows inside the caller’s scope' })
  @ApiQuery({ name: 'page', required: false })
  @ApiQuery({ name: 'pageSize', required: false })
  @ApiErrorResponses(400, 401, 403, 404)
  rows(@Param('id') id: string, @Query() query: Record<string, unknown>, @CurrentPrincipal() principal: Principal) {
    return this.reports.rows(id, query, principal);
  }

  @Post(':id/export')
  @HttpCode(200)
  @Audited(AuditAction.EXPORT_CSV)
  @ApiOperation({ summary: 'Audited UTF-8 CSV with the report filters and at most 50,000 rows' })
  @ApiBody({ schema: { type: 'object', properties: { filters: { type: 'object', additionalProperties: { type: 'string' } } } } })
  @ApiErrorResponses(400, 401, 403, 404)
  export(@Param('id') id: string, @Body() body: unknown, @CurrentPrincipal() principal: Principal, @Res() res: Response) {
    return this.reports.export(id, body, principal, res);
  }
}
