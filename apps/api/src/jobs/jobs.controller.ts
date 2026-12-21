import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { ApiCookieAuth, ApiTags, ApiPropertyOptional } from '@nestjs/swagger';
import { IsString, ValidateIf } from 'class-validator';
import { AuditAction } from '../audit/audit-actions';
import { Audited } from '../audit/audited.decorator';
import { CurrentPrincipal } from '../auth/current-principal.decorator';
import { Perm, Principal, RequirePermission } from '../common/permissions';
import { jobName } from './catalogue';
import { JobDispatcher } from './dispatcher';
import { Operations } from './operations';

class RunBody {
  @ApiPropertyOptional({ example: '2026-12-21' })
  @ValidateIf((_, v) => v !== undefined)
  @IsString()
  asOf?: string;
}

@ApiTags('jobs')
@ApiCookieAuth()
@Controller()
export class JobsController {
  constructor(
    private readonly operations: Operations,
    private readonly jobs: JobDispatcher,
  ) {}
  @Get('jobs')
  @RequirePermission(Perm.JOBS_RUN)
  list(@CurrentPrincipal() p: Principal) {
    return this.operations.list(p);
  }
  @Get('jobs/runs')
  @RequirePermission(Perm.JOBS_RUN)
  runs(@Query() q: Record<string, unknown>) {
    return this.operations.runs(q);
  }
  @Post('jobs/:name/run')
  @HttpCode(200)
  @RequirePermission(Perm.JOBS_RUN)
  @Audited(AuditAction.JOB_RUN)
  run(@Param('name') raw: string, @CurrentPrincipal() p: Principal, @Body() body: RunBody) {
    return this.jobs.manual(jobName(raw), p, body?.asOf);
  }
  @Get('admin/status')
  @RequirePermission(Perm.SETTINGS_READ)
  status(@CurrentPrincipal() p: Principal) {
    return this.operations.status(p);
  }
}
