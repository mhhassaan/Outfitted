import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiCookieAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { AuditAction } from '../audit/audit-actions';
import { Audited } from '../audit/audited.decorator';
import { CurrentPrincipal } from '../auth/current-principal.decorator';
import { ApiErrorResponses } from '../common/api-docs';
import { Authenticated, Principal, RequirePermission } from '../common/permissions';
import { ApprovalEngine, DECIDE_ANY, OVERRIDE } from './approval-engine.service';
import { ApprovalQueries, APPROVE_PERM } from './approval-queries.service';
import { ApproveBody, DelegateBody, OverrideBody, RejectBody } from './approvals.dto';
import { DelegationsService } from './delegations.service';

@ApiTags('approvals')
@ApiCookieAuth()
@Controller('approvals')
export class ApprovalsController {
  constructor(
    private readonly engine: ApprovalEngine,
    private readonly queries: ApprovalQueries,
    private readonly delegations: DelegationsService,
  ) {}

  @Get()
  @Authenticated()
  @ApiOperation({
    summary: 'Approvals inbox: current steps assigned to the caller or delegated to them. all=true lists every pending step (approvals.decide.any).',
    description: 'Open to holders of requests.approve and to anyone with an open step or an active delegation (FR-REQ-047).',
  })
  @ApiOkResponse({ description: 'Page of approval steps with subject summary, waitingDays and ageGroup' })
  @ApiErrorResponses(400, 401, 403)
  @ApiQuery({ name: 'status', required: false, description: 'PENDING or ESCALATED' })
  @ApiQuery({ name: 'subject', required: false, description: 'REQUEST, PURCHASE, DISPOSAL, STOCK_ADJUSTMENT, WRITE_OFF, LICENSE_RENEWAL, PO_SHORT_CLOSE' })
  @ApiQuery({ name: 'mine', required: false })
  @ApiQuery({ name: 'delegatedToMe', required: false })
  @ApiQuery({ name: 'all', required: false })
  list(@Query() raw: Record<string, unknown>, @CurrentPrincipal() principal: Principal) {
    return this.queries.inbox(raw, principal);
  }

  @Get('chain/:subject/:id')
  @RequirePermission('purchases.read', 'disposals.read', APPROVE_PERM, DECIDE_ANY)
  @ApiOperation({ summary: 'Saved purchase or disposal approval history and actions available to the caller' })
  @ApiOkResponse({ description: 'Ordered approval steps and current step' })
  @ApiErrorResponses(401, 403, 404)
  chain(@Param('subject') subject: string, @Param('id', ParseUUIDPipe) id: string, @CurrentPrincipal() principal: Principal) {
    return this.queries.chain(subject, id, principal);
  }

  @Get(':id')
  @Authenticated()
  @ApiOperation({ summary: 'One approval step with its subject summary and the whole saved chain' })
  @ApiOkResponse({ description: 'Approval' })
  @ApiErrorResponses(401, 404)
  get(@Param('id', ParseUUIDPipe) id: string, @CurrentPrincipal() principal: Principal) {
    return this.queries.detail(id, principal);
  }

  @Post(':id/approve')
  @HttpCode(200)
  @RequirePermission(APPROVE_PERM, DECIDE_ANY)
  @Audited(AuditAction.APPROVAL_APPROVE)
  @ApiOperation({ summary: 'Approve the current step. The first decision wins; a repeat is 409 CONFLICT.' })
  @ApiOkResponse({ description: 'The decided step, the subject status and the next step' })
  @ApiErrorResponses(400, 401, 403, 404, 409)
  approve(@Param('id', ParseUUIDPipe) id: string, @Body() body: ApproveBody, @CurrentPrincipal() principal: Principal) {
    return this.engine.decide(id, 'APPROVE', body, principal);
  }

  @Post(':id/reject')
  @HttpCode(200)
  @RequirePermission(APPROVE_PERM, DECIDE_ANY)
  @Audited(AuditAction.APPROVAL_REJECT)
  @ApiOperation({ summary: 'Reject the current step with a reason; the subject is rejected and later steps are cancelled' })
  @ApiOkResponse({ description: 'The decided step and the subject status' })
  @ApiErrorResponses(400, 401, 403, 404, 409)
  reject(@Param('id', ParseUUIDPipe) id: string, @Body() body: RejectBody, @CurrentPrincipal() principal: Principal) {
    return this.engine.decide(id, 'REJECT', body, principal);
  }

  @Post(':id/delegate')
  @RequirePermission(APPROVE_PERM)
  @Audited(AuditAction.DELEGATION_CREATE)
  @ApiOperation({ summary: 'Delegate the approver’s steps from now until endsAt (default: end of the next working day)' })
  @ApiCreatedResponse({ description: 'Delegation' })
  @ApiErrorResponses(400, 401, 403, 404, 409)
  delegate(@Param('id', ParseUUIDPipe) id: string, @Body() body: DelegateBody, @CurrentPrincipal() principal: Principal) {
    return this.delegations.delegateStep(id, body, principal);
  }

  @Post(':id/override')
  @HttpCode(200)
  @RequirePermission(OVERRIDE)
  @Audited(AuditAction.APPROVAL_OVERRIDE)
  @ApiOperation({ summary: 'Executive override: approve the subject ahead and skip the remaining steps, with a reason (10 to 1,000 characters)' })
  @ApiOkResponse({ description: '{ subjectType, subjectId, status, overrideApprovalId, skippedSteps, overriddenAt }' })
  @ApiErrorResponses(400, 401, 403, 404, 409)
  override(@Param('id', ParseUUIDPipe) id: string, @Body() body: OverrideBody, @CurrentPrincipal() principal: Principal) {
    return this.engine.override(id, body.reason, principal);
  }
}
