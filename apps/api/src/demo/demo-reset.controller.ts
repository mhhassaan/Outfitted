import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { ApiAcceptedResponse, ApiCookieAuth, ApiOperation, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { Equals, IsBoolean, ValidateIf } from 'class-validator';
import { AuditAction } from '../audit/audit-actions';
import { Audited } from '../audit/audited.decorator';
import { CurrentPrincipal } from '../auth/current-principal.decorator';
import { ApiErrorResponses } from '../common/api-docs';
import { Perm, Principal, RequirePermission } from '../common/permissions';
import { DemoResetService } from './demo-reset.service';

export const DEMO_RESET_CONFIRMATION = 'RESET DEMO';

export class DemoResetBody {
  @ApiProperty({ enum: [DEMO_RESET_CONFIRMATION] })
  @Equals(DEMO_RESET_CONFIRMATION)
  confirm!: string;

  @ApiPropertyOptional({ default: false, description: 'Move seed scenario dates to the current date.' })
  @ValidateIf((_body, value) => value !== undefined)
  @IsBoolean()
  redate?: boolean;
}

@ApiTags('admin')
@ApiCookieAuth()
@Controller('admin/demo')
export class DemoResetController {
  constructor(private readonly resetService: DemoResetService) {}

  @Post('reset')
  @HttpCode(202)
  @RequirePermission(Perm.JOBS_RUN)
  @Audited(AuditAction.DEMO_RESET)
  @ApiOperation({ summary: 'Reset and reseed the demo database. Requires the System Admin role.' })
  @ApiAcceptedResponse({ description: 'Demo data reloaded and audit chain verified. Sign in again to use the new data.' })
  @ApiErrorResponses(400, 401, 403, 422, 503)
  reset(@Body() body: DemoResetBody, @CurrentPrincipal() principal: Principal) {
    return this.resetService.resetDemo(principal, body.redate === true);
  }
}
