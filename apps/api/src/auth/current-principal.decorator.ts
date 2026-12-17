import { ExecutionContext, createParamDecorator } from '@nestjs/common';
import type { Principal } from '../common/permissions';

/** The authenticated Principal the PermissionGuard stored on the request. */
export const CurrentPrincipal = createParamDecorator((_data: unknown, ctx: ExecutionContext): Principal => {
  return ctx.switchToHttp().getRequest<{ principal: Principal }>().principal;
});
