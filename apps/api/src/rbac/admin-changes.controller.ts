import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiCookieAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuditAction } from '../audit/audit-actions';
import { Audited } from '../audit/audited.decorator';
import { CurrentPrincipal } from '../auth/current-principal.decorator';
import { ApiErrorResponses } from '../common/api-docs';
import { ApiError } from '../common/api-error';
import { Perm, Principal, RequirePermission } from '../common/permissions';
import { TwoPersonAdminChangeService } from './admin-change.service';
import { AdminChangeDecisionBody, AdminChangePage, AdminChangeResponse, CreateAdminChangeBody, ListAdminChangesQuery } from './rbac.dto';

@ApiTags('admin-changes')
@ApiCookieAuth()
@Controller('admin-changes')
export class AdminChangesController {
  constructor(private readonly changes: TwoPersonAdminChangeService) {}

  @Get()
  @RequirePermission(Perm.USERS_MANAGE)
  @ApiOperation({ summary: 'Two-person admin changes (ROLE, PASSWORD_RESET, SETTING, APPROVAL_RULE) with filters' })
  @ApiOkResponse({ type: AdminChangePage })
  @ApiErrorResponses(400, 401, 403)
  list(@Query() q: ListAdminChangesQuery) {
    return this.changes.list(q);
  }

  @Post()
  @RequirePermission(Perm.USERS_MANAGE)
  @Audited(AuditAction.ADMIN_CHANGE_REQUEST)
  @ApiOperation({
    summary:
      'Propose a grant or removal of SYSTEM_ADMIN or SUPER_ADMIN, or a password reset of an admin account. PENDING for 48 hours; confirmed by a different active admin. SUPER_ADMIN changes need superadmin.manage.',
  })
  @ApiCreatedResponse({ type: AdminChangeResponse })
  @ApiErrorResponses(400, 401, 403, 404, 409, 422)
  async create(@Body() body: CreateAdminChangeBody, @CurrentPrincipal() principal: Principal) {
    const type = body.changeType ?? 'ROLE';
    if (type === 'ROLE' && (!body.roleCode || !body.change)) {
      throw ApiError.validation([{ field: body.roleCode ? 'change' : 'roleCode', message: 'roleCode and change are required for a ROLE change' }]);
    }
    if (body.roleCode === 'SUPER_ADMIN' && !principal.permissions.has(Perm.SUPERADMIN_MANAGE)) {
      throw ApiError.forbidden('Only a holder of superadmin.manage can propose a change to SUPER_ADMIN', { required: [Perm.SUPERADMIN_MANAGE] });
    }
    const proposed = await this.changes.propose({
      type,
      targetUserId: body.targetUserId,
      roleCode: type === 'ROLE' ? body.roleCode : undefined,
      change: type === 'ROLE' ? body.change : undefined,
      reason: body.reason,
      requestedById: principal.userId,
    });
    return this.changes.get(proposed.id);
  }

  @Get(':id')
  @RequirePermission(Perm.USERS_MANAGE)
  @ApiOperation({ summary: 'One admin change' })
  @ApiOkResponse({ type: AdminChangeResponse })
  @ApiErrorResponses(401, 403, 404)
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.changes.get(id);
  }

  @Post(':id/confirm')
  @RequirePermission(Perm.USERS_MANAGE)
  @HttpCode(200)
  @Audited(AuditAction.ADMIN_CHANGE_CONFIRM)
  @ApiOperation({
    summary:
      'Confirm and apply a pending change. The confirmer is an active SYSTEM_ADMIN or SUPER_ADMIN other than the proposer. A password reset is emailed, never shown (422 when mail is not configured).',
  })
  @ApiOkResponse({ type: AdminChangeResponse })
  @ApiErrorResponses(401, 403, 404, 409, 422)
  confirm(@Param('id', ParseUUIDPipe) id: string, @CurrentPrincipal() principal: Principal) {
    return this.changes.confirm(id, principal.userId);
  }

  @Post(':id/reject')
  @RequirePermission(Perm.USERS_MANAGE)
  @HttpCode(200)
  @Audited(AuditAction.ADMIN_CHANGE_REJECT)
  @ApiOperation({ summary: 'Reject a pending change (reason required)' })
  @ApiOkResponse({ type: AdminChangeResponse })
  @ApiErrorResponses(400, 401, 403, 404, 409, 422)
  reject(@Param('id', ParseUUIDPipe) id: string, @Body() body: AdminChangeDecisionBody, @CurrentPrincipal() principal: Principal) {
    return this.changes.reject(id, principal.userId, body.reason);
  }

  @Post(':id/cancel')
  @RequirePermission(Perm.USERS_MANAGE)
  @HttpCode(200)
  @Audited(AuditAction.ADMIN_CHANGE_REJECT)
  @ApiOperation({ summary: 'The proposer withdraws a pending change (reason required)' })
  @ApiOkResponse({ type: AdminChangeResponse })
  @ApiErrorResponses(400, 401, 403, 404, 409)
  cancel(@Param('id', ParseUUIDPipe) id: string, @Body() body: AdminChangeDecisionBody, @CurrentPrincipal() principal: Principal) {
    return this.changes.cancel(id, principal.userId, body.reason);
  }
}
