import { Body, Controller, Param, ParseUUIDPipe, Put, Res } from '@nestjs/common';
import { ApiAcceptedResponse, ApiCookieAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { AuditAction } from '../audit/audit-actions';
import { Audited } from '../audit/audited.decorator';
import { CurrentPrincipal } from '../auth/current-principal.decorator';
import { ApiErrorResponses } from '../common/api-docs';
import { Perm, Principal, RequirePermission } from '../common/permissions';
import { SetUserRolesBody, SetUserRolesResponse } from './rbac.dto';
import { UserRolesService } from './user-roles.service';

@ApiTags('users')
@ApiCookieAuth()
@Controller('users')
export class UserRolesController {
  constructor(private readonly userRoles: UserRolesService) {}

  @Put(':id/roles')
  @RequirePermission(Perm.USERS_MANAGE)
  @Audited(AuditAction.USER_ROLE_CHANGE)
  @ApiOperation({
    summary:
      'Set the complete role set of a user. Ordinary roles apply at once (200). Adding or removing SYSTEM_ADMIN or SUPER_ADMIN creates a pending two-person change (202); a change touching SUPER_ADMIN also needs superadmin.manage.',
  })
  @ApiOkResponse({ type: SetUserRolesResponse })
  @ApiAcceptedResponse({ type: SetUserRolesResponse })
  @ApiErrorResponses(400, 401, 403, 404, 409, 422)
  async setRoles(@Param('id', ParseUUIDPipe) id: string, @Body() body: SetUserRolesBody, @CurrentPrincipal() principal: Principal, @Res({ passthrough: true }) res: Response) {
    const r = await this.userRoles.setRoles(id, body, principal);
    res.status(r.pending ? 202 : 200);
    return { user: r.user, adminChanges: r.adminChanges };
  }
}
