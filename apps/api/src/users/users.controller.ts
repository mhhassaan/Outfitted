import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, Res } from '@nestjs/common';
import { ApiAcceptedResponse, ApiCookieAuth, ApiCreatedResponse, ApiNoContentResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { AuditAction } from '../audit/audit-actions';
import { Audited } from '../audit/audited.decorator';
import { SessionDto } from '../auth/auth.dto';
import { CurrentPrincipal } from '../auth/current-principal.decorator';
import { ApiErrorResponses } from '../common/api-docs';
import { Authenticated, Perm, Principal, RequirePermission } from '../common/permissions';
import {
  AdminResetBody,
  CreateUserBody,
  CreatedUserResponse,
  DeactivateBody,
  ListUsersQuery,
  ResetPasswordResponse,
  RevokeSessionsBody,
  UnlockBody,
  UpdateUserBody,
  UserPage,
  UserResponse,
} from './users.dto';
import { UsersService } from './users.service';

@ApiTags('users')
@ApiCookieAuth()
@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get()
  @RequirePermission(Perm.EMPLOYEES_READ)
  @ApiOperation({ summary: 'List users inside the caller scope (OWN, TEAM or ALL) with search and filters' })
  @ApiOkResponse({ type: UserPage })
  @ApiErrorResponses(400, 401, 403)
  list(@Query() q: ListUsersQuery, @CurrentPrincipal() principal: Principal) {
    return this.users.list(q, principal);
  }

  @Post()
  @RequirePermission(Perm.EMPLOYEES_MANAGE, Perm.USERS_MANAGE)
  @Audited(AuditAction.USER_CREATE)
  @ApiOperation({ summary: 'Create a user with a generated one-time temporary password (shown once in the response)' })
  @ApiCreatedResponse({ type: CreatedUserResponse })
  @ApiErrorResponses(400, 401, 403, 409, 422)
  create(@Body() body: CreateUserBody, @CurrentPrincipal() principal: Principal) {
    return this.users.create(body, principal);
  }

  @Get(':id')
  @RequirePermission(Perm.EMPLOYEES_READ)
  @ApiOperation({ summary: 'One user; outside the caller scope the answer is 404' })
  @ApiOkResponse({ type: UserResponse })
  @ApiErrorResponses(401, 403, 404)
  get(@Param('id', ParseUUIDPipe) id: string, @CurrentPrincipal() principal: Principal) {
    return this.users.get(id, principal);
  }

  @Patch(':id')
  @Authenticated()
  @Audited(AuditAction.USER_UPDATE)
  @ApiOperation({ summary: 'Edit a user (employees.manage or users.manage); a user may change only their own phone. Never deletes.' })
  @ApiOkResponse({ type: UserResponse })
  @ApiErrorResponses(400, 401, 403, 404, 409, 422)
  update(@Param('id', ParseUUIDPipe) id: string, @Body() body: UpdateUserBody, @CurrentPrincipal() principal: Principal) {
    return this.users.update(id, body, principal);
  }

  @Post(':id/deactivate')
  @RequirePermission(Perm.EMPLOYEES_MANAGE, Perm.USERS_MANAGE)
  @HttpCode(200)
  @Audited(AuditAction.USER_DEACTIVATE)
  @ApiOperation({ summary: 'Deactivate a user (kept, never deleted); sessions are revoked. Refused for the last SYSTEM_ADMIN or SUPER_ADMIN.' })
  @ApiOkResponse({ type: UserResponse })
  @ApiErrorResponses(400, 401, 403, 404, 409)
  deactivate(@Param('id', ParseUUIDPipe) id: string, @Body() body: DeactivateBody, @CurrentPrincipal() principal: Principal) {
    return this.users.deactivate(id, body.reason, principal);
  }

  @Post(':id/reset-password')
  @RequirePermission(Perm.USERS_MANAGE)
  @Audited(AuditAction.AUTH_PASSWORD_RESET_ADMIN)
  @ApiOperation({
    summary: 'Admin password reset with a reason. 200 with a one-time temporaryPassword; for SYSTEM_ADMIN and SUPER_ADMIN targets 202 and a pending two-person change, nothing shown.',
  })
  @ApiOkResponse({ type: ResetPasswordResponse })
  @ApiAcceptedResponse({ type: ResetPasswordResponse })
  @ApiErrorResponses(400, 401, 403, 404)
  async resetPassword(@Param('id', ParseUUIDPipe) id: string, @Body() body: AdminResetBody, @CurrentPrincipal() principal: Principal, @Res({ passthrough: true }) res: Response) {
    const r = await this.users.resetPassword(id, body.reason, principal);
    res.status(r.status === 'DONE' ? 200 : 202);
    return r;
  }

  @Post(':id/unlock')
  @RequirePermission(Perm.USERS_MANAGE)
  @HttpCode(200)
  @Audited(AuditAction.AUTH_ACCOUNT_UNLOCK)
  @ApiOperation({ summary: 'Unlock a locked or delayed account, clearing the failure counters' })
  @ApiOkResponse({ type: UserResponse })
  @ApiErrorResponses(400, 401, 403, 404, 409)
  unlock(@Param('id', ParseUUIDPipe) id: string, @Body() body: UnlockBody, @CurrentPrincipal() principal: Principal) {
    return this.users.unlock(id, body.reason, principal);
  }

  @Get(':id/sessions')
  @RequirePermission(Perm.USERS_MANAGE)
  @ApiOperation({ summary: 'Active sessions of a user' })
  @ApiOkResponse({ type: [SessionDto] })
  @ApiErrorResponses(401, 403, 404)
  sessions(@Param('id', ParseUUIDPipe) id: string) {
    return this.users.listSessions(id);
  }

  @Post(':id/revoke-sessions')
  @RequirePermission(Perm.USERS_MANAGE)
  @HttpCode(204)
  @Audited(AuditAction.AUTH_SESSION_REVOKE)
  @ApiOperation({ summary: 'Sign a user out everywhere (every refresh token revoked, tokenVersion raised)' })
  @ApiNoContentResponse()
  @ApiErrorResponses(400, 401, 403, 404)
  revokeSessions(@Param('id', ParseUUIDPipe) id: string, @Body() body: RevokeSessionsBody, @CurrentPrincipal() principal: Principal) {
    return this.users.revokeSessions(id, body.reason, principal);
  }
}
