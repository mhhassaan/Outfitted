import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Audited } from '../audit/audited.decorator';
import { CurrentPrincipal } from '../auth/current-principal.decorator';
import { Authenticated, type Principal, RequirePermission } from '../common/permissions';
import { DisposalPerm, DisposalsQuery } from './disposals-query.service';
import { CompleteDisposalBody, DisposalDecisionBody, DisposalWipeBody, ProposeDisposalBody, ReportLossBody } from './disposals.dto';
import { DisposalsService } from './disposals.service';

@ApiTags('Disposals')
@Controller('disposals')
export class DisposalsController {
  constructor(
    private readonly query: DisposalsQuery,
    private readonly service: DisposalsService,
  ) {}

  @Get()
  @RequirePermission(DisposalPerm.READ)
  @ApiOperation({ summary: 'List disposals by status, method, asset or proposal date' })
  list(@Query() query: Record<string, unknown>, @CurrentPrincipal() principal: Principal) {
    return this.query.list(query, principal);
  }

  @Get(':id')
  @Authenticated()
  @ApiOperation({ summary: 'Read a disposal and its saved approval chain' })
  get(@Param('id', ParseUUIDPipe) id: string, @CurrentPrincipal() principal: Principal) {
    return this.query.get(id, principal);
  }

  @Post()
  @RequirePermission(DisposalPerm.PROPOSE)
  @Audited('disposal.propose')
  @ApiOperation({ summary: 'Propose a disposal for Finance approval' })
  propose(@Body() body: ProposeDisposalBody, @CurrentPrincipal() principal: Principal) {
    return this.service.propose(principal, body);
  }

  @Post(':id/decision')
  @RequirePermission(DisposalPerm.APPROVE, DisposalPerm.PROPOSE, 'requests.approve', 'approvals.decide.any')
  @HttpCode(200)
  @Audited('disposal.approve')
  @ApiOperation({ summary: 'Decide the active approval step' })
  decide(@Param('id', ParseUUIDPipe) id: string, @Body() body: DisposalDecisionBody, @CurrentPrincipal() principal: Principal) {
    return this.service.decide(principal, id, body);
  }

  @Post(':id/wipe')
  @RequirePermission(DisposalPerm.PROPOSE)
  @HttpCode(200)
  @Audited('disposal.wipe')
  @ApiOperation({ summary: 'Record the data wipe performed for an approved disposal' })
  wipe(@Param('id', ParseUUIDPipe) id: string, @Body() body: DisposalWipeBody, @CurrentPrincipal() principal: Principal) {
    return this.service.recordWipe(principal, id, body);
  }

  @Post(':id/complete')
  @RequirePermission(DisposalPerm.PROPOSE)
  @HttpCode(200)
  @Audited('disposal.complete')
  @ApiOperation({ summary: 'Complete the disposal and freeze the asset book value' })
  complete(@Param('id', ParseUUIDPipe) id: string, @Body() body: CompleteDisposalBody, @CurrentPrincipal() principal: Principal) {
    return this.service.complete(principal, id, body);
  }
}

@ApiTags('Assets')
@Controller('assets')
export class AssetLossController {
  constructor(private readonly service: DisposalsService) {}

  @Post(':id/report-lost')
  @Authenticated()
  @Audited('writeoff.request')
  @ApiOperation({ summary: 'Report loss of an asset and open its write-off approval chain' })
  report(@Param('id', ParseUUIDPipe) id: string, @Body() body: ReportLossBody, @CurrentPrincipal() principal: Principal) {
    return this.service.reportLost(principal, id, body);
  }
}
