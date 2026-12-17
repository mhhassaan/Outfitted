import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ApiCookieAuth, ApiCreatedResponse, ApiNoContentResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuditAction } from '../audit/audit-actions';
import { Audited } from '../audit/audited.decorator';
import { ApiErrorResponses } from '../common/api-docs';
import { Perm, RequirePermission } from '../common/permissions';
import { CloneRoleBody, CreateRoleBody, DeleteRoleQuery, ListRolesQuery, PermissionResponse, RolePage, RoleReasonBody, RoleResponse, UpdateRoleBody } from './rbac.dto';
import { RolesService } from './roles.service';

@ApiTags('roles')
@ApiCookieAuth()
@Controller('permissions')
export class PermissionsController {
  constructor(private readonly roles: RolesService) {}

  @Get()
  @RequirePermission(Perm.ROLES_MANAGE, Perm.SETTINGS_READ)
  @ApiOperation({ summary: 'The permission catalogue: code, description, module, scopes allowed, protected flag' })
  @ApiOkResponse({ type: [PermissionResponse] })
  @ApiErrorResponses(401, 403)
  list() {
    return this.roles.listPermissions();
  }
}

@ApiTags('roles')
@ApiCookieAuth()
@Controller('roles')
export class RolesController {
  constructor(private readonly roles: RolesService) {}

  @Get()
  @RequirePermission(Perm.ROLES_MANAGE, Perm.SETTINGS_READ)
  @ApiOperation({ summary: 'Roles with their permissions and scopes (read-only for settings.read)' })
  @ApiOkResponse({ type: RolePage })
  @ApiErrorResponses(400, 401, 403)
  list(@Query() q: ListRolesQuery) {
    return this.roles.list(q);
  }

  @Post()
  @RequirePermission(Perm.ROLES_MANAGE)
  @Audited(AuditAction.ROLE_PERMISSION_CHANGE)
  @ApiOperation({ summary: 'Create a custom role. The protected permissions (BR-176) are refused with 422.' })
  @ApiCreatedResponse({ type: RoleResponse })
  @ApiErrorResponses(400, 401, 403, 409, 422)
  create(@Body() body: CreateRoleBody) {
    return this.roles.create(body);
  }

  @Get(':id')
  @RequirePermission(Perm.ROLES_MANAGE, Perm.SETTINGS_READ)
  @ApiOperation({ summary: 'One role with its permissions' })
  @ApiOkResponse({ type: RoleResponse })
  @ApiErrorResponses(401, 403, 404)
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.roles.get(id);
  }

  @Put(':id')
  @RequirePermission(Perm.ROLES_MANAGE)
  @Audited(AuditAction.ROLE_PERMISSION_CHANGE)
  @ApiOperation({
    summary:
      'Replace a role permission set (and name or description). 409 when it would remove settings.manage, users.manage or roles.manage from their last holder; 422 BR-176 for the protected codes. The permission cache is refreshed.',
  })
  @ApiOkResponse({ type: RoleResponse })
  @ApiErrorResponses(400, 401, 403, 404, 409, 422)
  update(@Param('id', ParseUUIDPipe) id: string, @Body() body: UpdateRoleBody) {
    return this.roles.update(id, body);
  }

  @Post(':id/clone')
  @RequirePermission(Perm.ROLES_MANAGE)
  @Audited(AuditAction.ROLE_PERMISSION_CHANGE)
  @ApiOperation({ summary: 'Clone a role into a new custom role (the protected permissions are not copied)' })
  @ApiCreatedResponse({ type: RoleResponse })
  @ApiErrorResponses(400, 401, 403, 404, 409)
  clone(@Param('id', ParseUUIDPipe) id: string, @Body() body: CloneRoleBody) {
    return this.roles.clone(id, body);
  }

  @Post(':id/deactivate')
  @RequirePermission(Perm.ROLES_MANAGE)
  @HttpCode(200)
  @Audited(AuditAction.ROLE_PERMISSION_CHANGE)
  @ApiOperation({ summary: 'Deactivate a custom role: it stops granting permissions, holders and history stay. System roles are refused.' })
  @ApiOkResponse({ type: RoleResponse })
  @ApiErrorResponses(400, 401, 403, 404, 409, 422)
  deactivate(@Param('id', ParseUUIDPipe) id: string, @Body() body: RoleReasonBody) {
    return this.roles.deactivate(id, body.reason);
  }

  @Delete(':id')
  @RequirePermission(Perm.ROLES_MANAGE)
  @HttpCode(204)
  @Audited(AuditAction.ROLE_PERMISSION_CHANGE)
  @ApiOperation({ summary: 'Delete a custom role nobody holds and nothing refers to (409 IN_USE otherwise). System roles are refused.' })
  @ApiNoContentResponse()
  @ApiErrorResponses(400, 401, 403, 404, 409, 422)
  async remove(@Param('id', ParseUUIDPipe) id: string, @Query() q: DeleteRoleQuery) {
    await this.roles.remove(id, q.reason);
  }
}
