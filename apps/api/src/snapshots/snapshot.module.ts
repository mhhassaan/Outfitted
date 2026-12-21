import { Body, Controller, HttpCode, Inject, Module, Post } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RunJobBody } from '../approvals/jobs.controller';
import { AuditAction } from '../audit/audit-actions';
import { Audited } from '../audit/audited.decorator';
import { CurrentPrincipal } from '../auth/current-principal.decorator';
import { ApiError } from '../common/api-error';
import { Perm, Principal, RequirePermission } from '../common/permissions';
import { APP_CONFIG, AppConfig } from '../config';
import { SnapshotService } from './snapshot.service';

@ApiTags('jobs')
@ApiCookieAuth()
@Controller('jobs')
class SnapshotController {
  constructor(
    private readonly snapshots: SnapshotService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}
  private close(annual: boolean, principal: Principal, { asOf }: RunJobBody) {
    if (!principal.permissions.has('reports.finance')) throw ApiError.forbidden();
    if (asOf !== undefined) {
      if (this.config.nodeEnv === 'production' && !this.config.demoMode) throw new ApiError('ENV_NOT_ALLOWED', 'asOf is not allowed in production');
      if (!asOf || !Number.isFinite(Date.parse(asOf)) || new Date(asOf).toISOString().slice(0, 10) !== asOf) throw ApiError.validation([{ field: 'asOf', message: 'Enter a valid date' }]);
    }
    return this.snapshots.run(annual, { trigger: 'MANUAL', userId: principal.userId, asOf });
  }
  @Post('year-end-snapshot/run')
  @HttpCode(200)
  @RequirePermission(Perm.JOBS_RUN)
  @Audited(AuditAction.JOB_RUN)
  @ApiOperation({ summary: 'Freeze the June closing register and financial year totals' })
  annual(@CurrentPrincipal() principal: Principal, @Body() body: RunJobBody) {
    return this.close(true, principal, body);
  }
  @Post('monthly-depreciation/run')
  @HttpCode(200)
  @RequirePermission(Perm.JOBS_RUN)
  @Audited(AuditAction.JOB_RUN)
  @ApiOperation({ summary: 'Freeze month-end book values' })
  monthly(@CurrentPrincipal() principal: Principal, @Body() body: RunJobBody) {
    return this.close(false, principal, body);
  }
}
@Module({ controllers: [SnapshotController], providers: [SnapshotService], exports: [SnapshotService] })
export class SnapshotModule {}
