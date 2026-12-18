import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { ApiCookieAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuditAction } from '../audit/audit-actions';
import { Audited } from '../audit/audited.decorator';
import { CurrentPrincipal } from '../auth/current-principal.decorator';
import { ApiErrorResponses } from '../common/api-docs';
import { Principal, RequirePermission } from '../common/permissions';
import { LOAN_LADDER_JOB, LoanJobsService, RESERVATION_EXPIRY_JOB } from './loan-jobs.service';
import { LoanPerm } from './loans-permissions';
import { RunLoanJobBody } from './loans.dto';

/** On demand runs of the loan jobs (SRS 5.4, FR-NTF-013). No scheduler is started here. */
@ApiTags('jobs')
@ApiCookieAuth()
@Controller('jobs')
export class LoanJobsController {
  constructor(private readonly jobs: LoanJobsService) {}

  @Post('loan-ladder/run')
  @HttpCode(200)
  @RequirePermission(LoanPerm.JOBS_RUN)
  @Audited(AuditAction.JOB_RUN)
  @ApiOperation({ summary: 'Run the loan ladder now: LOAN_DUE, overdue marking, +1/+3/+7 notices, +14 loss review flag. Safe to repeat. asOf is refused (destructive job).' })
  @ApiOkResponse({ description: 'The JobRun with the counts processed, created and skipped' })
  @ApiErrorResponses(400, 401, 403, 422)
  ladder(@Body() body: RunLoanJobBody, @CurrentPrincipal() p: Principal) {
    this.jobs.checkAsOf(LOAN_LADDER_JOB, body.asOf);
    return this.jobs.runLadder({ trigger: 'MANUAL', userId: p.userId });
  }

  @Post('reservation-expiry/run')
  @HttpCode(200)
  @RequirePermission(LoanPerm.JOBS_RUN)
  @Audited(AuditAction.JOB_RUN)
  @ApiOperation({ summary: 'Expire reservation holds that were not collected and offer the asset to the next in the queue. Safe to repeat.' })
  @ApiOkResponse({ description: 'The JobRun with the counts' })
  @ApiErrorResponses(400, 401, 403, 422)
  expiry(@Body() body: RunLoanJobBody, @CurrentPrincipal() p: Principal) {
    this.jobs.checkAsOf(RESERVATION_EXPIRY_JOB, body.asOf);
    return this.jobs.runReservationExpiry({ trigger: 'MANUAL', userId: p.userId, asOf: body.asOf });
  }
}
