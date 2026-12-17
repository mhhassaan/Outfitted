import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiCookieAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { AuditAction } from '../audit/audit-actions';
import { Audited } from '../audit/audited.decorator';
import { CurrentPrincipal } from '../auth/current-principal.decorator';
import { ApiErrorResponses } from '../common/api-docs';
import { Principal, RequirePermission } from '../common/permissions';
import { AssetPerm } from './asset-permissions';
import { flatQuery } from './flat-query';
import { AssetAuditsService } from './asset-audits.service';
import { AssetAuditPage, AssetAuditResponse, AuditScanBody, CreateAuditBody, ListAuditsQuery } from './assets.dto';

@ApiTags('asset-audits')
@ApiCookieAuth()
@Controller('asset-audits')
export class AssetAuditsController {
  constructor(private readonly audits: AssetAuditsService) {}

  @Get()
  @RequirePermission(AssetPerm.AUDIT)
  @ApiOperation({ summary: 'Physical audit sessions' })
  @ApiOkResponse({ type: AssetAuditPage })
  @ApiErrorResponses(400, 401, 403)
  @ApiQuery({ name: 'filter[status]', required: false, description: ListAuditsQuery.name })
  list(@Query() raw: Record<string, unknown>) {
    return this.audits.list(flatQuery(raw));
  }

  @Post()
  @RequirePermission(AssetPerm.AUDIT)
  @Audited(AuditAction.ASSETAUDIT_OPEN)
  @ApiOperation({ summary: 'Open an audit session for a floor or room with the expected asset count' })
  @ApiCreatedResponse({ type: AssetAuditResponse })
  @ApiErrorResponses(400, 401, 403, 409)
  open(@Body() body: CreateAuditBody, @CurrentPrincipal() principal: Principal) {
    return this.audits.open(body, principal);
  }

  @Get(':id')
  @RequirePermission(AssetPerm.AUDIT)
  @ApiOperation({ summary: 'An audit with its scans, missing assets, wrong-place and unregistered scans' })
  @ApiOkResponse({ type: AssetAuditResponse })
  @ApiErrorResponses(401, 403, 404)
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.audits.detail(id);
  }

  @Post(':id/scans')
  @RequirePermission(AssetPerm.AUDIT)
  @Audited(AuditAction.ASSETAUDIT_SCAN)
  @ApiOperation({ summary: 'Scan one tag: FOUND_OK, WRONG_PLACE or UNREGISTERED' })
  @ApiCreatedResponse()
  @ApiErrorResponses(400, 401, 403, 404, 409)
  scan(@Param('id', ParseUUIDPipe) id: string, @Body() body: AuditScanBody, @CurrentPrincipal() principal: Principal) {
    return this.audits.scan(id, body, principal);
  }

  @Post(':id/close')
  @HttpCode(200)
  @RequirePermission(AssetPerm.AUDIT)
  @Audited(AuditAction.ASSETAUDIT_CLOSE)
  @ApiOperation({ summary: 'Close the audit: counts, missing list and accuracy percent' })
  @ApiOkResponse({ type: AssetAuditResponse })
  @ApiErrorResponses(401, 403, 404, 409)
  close(@Param('id', ParseUUIDPipe) id: string, @CurrentPrincipal() principal: Principal) {
    return this.audits.close(id, principal);
  }
}
