import { Module } from '@nestjs/common';
import { ApprovalEngine } from './approval-engine.service';
import { ApprovalNotifier } from './approval-notifier';
import { ApprovalQueries } from './approval-queries.service';
import { ApprovalRemindersJob } from './approval-reminders.job';
import { ApprovalSubjectRegistry } from './approval-subject';
import { ApprovalsController } from './approvals.controller';
import { ChainPortFactory } from './chain-port';
import { DelegationsController } from './delegations.controller';
import { DelegationsService } from './delegations.service';
import { ApprovalJobsController } from './jobs.controller';
import { ApprovalRulesController } from './rules/approval-rules.controller';
import { ApprovalRulesService } from './rules/approval-rules.service';

/**
 * The generic approval engine (SRS 3.7): chain builder, decide, delegation, escalation, executive decision and
 * override, the inbox, and the `approval-reminders` job. Subject modules import this module and register an
 * `ApprovalSubjectHandler` with `ApprovalSubjectRegistry` (see approval-subject.ts for the contract and an example).
 */
@Module({
  controllers: [ApprovalsController, DelegationsController, ApprovalJobsController, ApprovalRulesController],
  providers: [ApprovalSubjectRegistry, ApprovalNotifier, ChainPortFactory, ApprovalEngine, ApprovalQueries, DelegationsService, ApprovalRemindersJob, ApprovalRulesService],
  exports: [ApprovalSubjectRegistry, ApprovalNotifier, ApprovalEngine, ApprovalQueries, DelegationsService, ApprovalRemindersJob],
})
export class ApprovalsModule {}
