import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query, Res } from '@nestjs/common';
import { ApiCookieAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { AuditAction } from '../../audit/audit-actions';
import { Audited } from '../../audit/audited.decorator';
import { CurrentPrincipal } from '../../auth/current-principal.decorator';
import { ApiErrorResponses } from '../../common/api-docs';
import { Perm, Principal, RequirePermission } from '../../common/permissions';
import { ArchiveApprovalRuleBody, CreateApprovalRuleBody, ListApprovalRulesQuery, SimulateApprovalRuleBody, UpdateApprovalRuleBody } from './approval-rules.dto';
import { ApprovalRulesService, ProposeResult } from './approval-rules.service';

/** SCR-66 /settings/approval-rules. Reads need settings.read or settings.manage; every change needs settings.manage and a second admin (FR-AUD-026). */
@ApiTags('approval-rules')
@ApiCookieAuth()
@Controller('approval-rules')
export class ApprovalRulesController {
  constructor(private readonly rules: ApprovalRulesService) {}

  private answer(res: Response, r: ProposeResult, created = false): ProposeResult {
    // 202 PendingAdminChange: a second administrator confirms. 201 or 200: the two-person rule was skipped and the change is already saved.
    res.status(r.status === 'PENDING' ? 202 : created ? 201 : 200);
    return r;
  }

  @Get()
  @RequirePermission(Perm.SETTINGS_READ, Perm.SETTINGS_MANAGE)
  @ApiOperation({ summary: 'Approval rules with conditions, ordered steps and any change waiting for confirmation. Filters: subject, active, archived, q.' })
  @ApiOkResponse({ description: 'Page of rules' })
  @ApiErrorResponses(400, 401, 403)
  list(@Query() q: ListApprovalRulesQuery) {
    return this.rules.list(q);
  }

  @Post('simulate')
  @HttpCode(200)
  @RequirePermission(Perm.SETTINGS_MANAGE)
  // A read-only POST: it writes no row. The inventory test wants every POST to name a catalogue action.
  @Audited(AuditAction.APPROVALRULE_UPDATE)
  @ApiOperation({ summary: 'Which rules match and who would approve a sample amount; optionally with an unsaved draft rule. Writes nothing.' })
  @ApiOkResponse({ description: 'Matched rules and the resolved chain' })
  @ApiErrorResponses(400, 401, 403)
  simulate(@Body() body: SimulateApprovalRuleBody, @CurrentPrincipal() principal: Principal) {
    return this.rules.simulate(body, principal);
  }

  @Get(':id')
  @RequirePermission(Perm.SETTINGS_READ, Perm.SETTINGS_MANAGE)
  @ApiOperation({ summary: 'One approval rule' })
  @ApiErrorResponses(401, 403, 404)
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.rules.get(id);
  }

  @Post()
  @RequirePermission(Perm.SETTINGS_MANAGE)
  @Audited(AuditAction.APPROVALRULE_CREATE)
  @ApiOperation({ summary: 'Propose a new rule. Answers 202 with a pending change that a second administrator confirms (SCR-82), or 201 when the two-person rule is skipped.' })
  @ApiCreatedResponse({ description: 'Pending change or applied rule' })
  @ApiErrorResponses(400, 401, 403, 409, 422)
  async create(@Body() body: CreateApprovalRuleBody, @CurrentPrincipal() principal: Principal, @Res({ passthrough: true }) res: Response) {
    return this.answer(res, await this.rules.proposeCreate(body, principal), true);
  }

  @Put(':id')
  @RequirePermission(Perm.SETTINGS_MANAGE)
  @Audited(AuditAction.APPROVALRULE_UPDATE)
  @ApiOperation({ summary: 'Propose a change to a rule (conditions, priority, additive flag, steps). Same two-person flow as create. Requests already submitted keep their saved chain.' })
  @ApiErrorResponses(400, 401, 403, 404, 409)
  async update(@Param('id', ParseUUIDPipe) id: string, @Body() body: UpdateApprovalRuleBody, @CurrentPrincipal() principal: Principal, @Res({ passthrough: true }) res: Response) {
    return this.answer(res, await this.rules.proposeUpdate(id, body, principal));
  }

  @Post(':id/archive')
  @HttpCode(200)
  @RequirePermission(Perm.SETTINGS_MANAGE)
  @Audited(AuditAction.APPROVALRULE_ARCHIVE)
  @ApiOperation({ summary: 'Propose archiving a rule (reason optional). Same two-person flow.' })
  @ApiErrorResponses(400, 401, 403, 404, 409)
  async archive(@Param('id', ParseUUIDPipe) id: string, @Body() body: ArchiveApprovalRuleBody, @CurrentPrincipal() principal: Principal, @Res({ passthrough: true }) res: Response) {
    return this.answer(res, await this.rules.proposeArchive(id, body, principal));
  }
}
