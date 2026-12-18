import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiCookieAuth, ApiCreatedResponse, ApiNoContentResponse, ApiOkResponse, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { AuditAction } from '../audit/audit-actions';
import { Audited } from '../audit/audited.decorator';
import { CurrentPrincipal } from '../auth/current-principal.decorator';
import { ApiErrorResponses } from '../common/api-docs';
import { Authenticated, Principal, RequirePermission } from '../common/permissions';
import { APPROVE_PERM } from './approval-queries.service';
import { CreateDelegationBody } from './approvals.dto';
import { DELEGATIONS_MANAGE, DelegationsService } from './delegations.service';

@ApiTags('delegations')
@ApiCookieAuth()
@Controller('delegations')
export class DelegationsController {
  constructor(private readonly delegations: DelegationsService) {}

  @Get()
  @Authenticated()
  @ApiOperation({ summary: 'Delegations the caller gave or received; delegations.manage holders see all. Filters: mine, active.' })
  @ApiOkResponse({ description: 'Page of delegations' })
  @ApiErrorResponses(400, 401)
  @ApiQuery({ name: 'mine', required: false })
  @ApiQuery({ name: 'active', required: false })
  list(@Query() raw: Record<string, unknown>, @CurrentPrincipal() principal: Principal) {
    return this.delegations.list(raw, principal);
  }

  @Post()
  @RequirePermission(APPROVE_PERM, DELEGATIONS_MANAGE)
  @Audited(AuditAction.DELEGATION_CREATE)
  @ApiOperation({ summary: 'Create a delegation window (at most Setting delegation.maxDays, one window at a time per delegator)' })
  @ApiCreatedResponse({ description: 'Delegation' })
  @ApiErrorResponses(400, 401, 403, 409)
  create(@Body() body: CreateDelegationBody, @CurrentPrincipal() principal: Principal) {
    return this.delegations.create(body, principal);
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermission(APPROVE_PERM, DELEGATIONS_MANAGE)
  @Audited(AuditAction.DELEGATION_END)
  @ApiOperation({ summary: 'End a delegation early (sets revokedAt)' })
  @ApiNoContentResponse()
  @ApiErrorResponses(401, 403, 404)
  async end(@Param('id', ParseUUIDPipe) id: string, @Query('reason') reason: string | undefined, @CurrentPrincipal() principal: Principal): Promise<void> {
    await this.delegations.end(id, principal, typeof reason === 'string' ? reason : undefined);
  }
}
