import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { ApiCookieAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsOptional, IsString, Matches } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';
import { AuditAction } from '../audit/audit-actions';
import { Audited } from '../audit/audited.decorator';
import { CurrentPrincipal } from '../auth/current-principal.decorator';
import { ApiErrorResponses } from '../common/api-docs';
import { Perm, Principal, RequirePermission } from '../common/permissions';
import { ApprovalRemindersJob } from './approval-reminders.job';

export class RunJobBody {
  @ApiProperty({ required: false, example: '2026-12-21', description: 'Run as if today were this date. Development, test and demo only; 422 ENV_NOT_ALLOWED otherwise.' })
  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  asOf?: string;
}

/** `POST /jobs/{name}/run` for the approval job (SRS 5.4). The other jobs add their own routes in their modules. */
@ApiTags('jobs')
@ApiCookieAuth()
@Controller('jobs')
export class ApprovalJobsController {
  constructor(private readonly job: ApprovalRemindersJob) {}

  @Post('approval-reminders/run')
  @HttpCode(200)
  @RequirePermission(Perm.JOBS_RUN)
  @Audited(AuditAction.JOB_RUN)
  @ApiOperation({ summary: 'Run the approval reminders and escalation job now. Safe to repeat.' })
  @ApiOkResponse({ description: 'Counts of reminders sent, steps escalated and steps skipped, with the JobRun id' })
  @ApiErrorResponses(400, 401, 403, 422)
  run(@Body() body: RunJobBody, @CurrentPrincipal() principal: Principal) {
    return this.job.run({ asOf: this.job.resolveAsOf(body.asOf), triggeredBy: 'MANUAL', triggeredById: principal.userId });
  }
}
