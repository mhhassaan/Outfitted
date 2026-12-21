import { Injectable } from '@nestjs/common';
import { DelegationsService } from '../approvals/delegations.service';
import { endOfLocalDay } from '../approvals/working-days';
import { ClockService } from '../common/clock.service';
import { JobOptions, JobRunner } from '../common/job-runner';
import { ClearanceService } from '../employees/clearance.service';
import { EmployeeLifecycleService } from '../employees/employee-lifecycle.service';
import { TwoPersonAdminChangeService } from '../rbac/admin-change.service';

@Injectable()
export class PeopleJobs {
  constructor(
    private readonly runner: JobRunner,
    private readonly clock: ClockService,
    private readonly lifecycle: EmployeeLifecycleService,
    private readonly clearance: ClearanceService,
    private readonly delegations: DelegationsService,
    private readonly adminChanges: TwoPersonAdminChangeService,
  ) {}

  run(name: string, opts: JobOptions) {
    switch (name) {
      case 'employee-events':
        return this.runner.run(name, { ...opts, independent: true }, async (asOf) => {
          const at = opts.asOf ? new Date(`${asOf}T00:30:00+05:00`) : this.clock.now();
          const report = await this.clock.runAt(at, () => this.lifecycle.applyDueEvents());
          const applied = report.moversApplied + report.joinersStarted + report.leaversInProgress + report.completed + report.deactivated;
          return {
            processed: applied + report.failures.length,
            created: 0,
            skipped: 0,
            details: { ...report },
            error: report.failures.length ? report.failures.map(({ eventId, userId, message }) => `${eventId ?? userId}: ${message}`).join('; ') : undefined,
          };
        });
      case 'contract-expiry':
        return this.runner.run(name, { ...opts, independent: true }, async (asOf) => {
          const at = opts.asOf ? new Date(`${asOf}T08:20:00+05:00`) : this.clock.now();
          const report = await this.clock.runAt(at, () => this.lifecycle.checkContracts(asOf));
          return {
            processed: report.processed,
            created: report.alerts + report.leavers,
            skipped: report.skipped,
            details: { ...report },
            error: report.failures.length ? report.failures.map(({ userId, message }) => `${userId}: ${message}`).join('; ') : undefined,
          };
        });
      case 'clearance-reminders':
        return this.runner.run(name, opts, (asOf) => this.clearance.sendReminders(asOf));
      case 'delegation-window':
        return this.runner.run(name, opts, (asOf) => {
          const at = opts.asOf ? endOfLocalDay(asOf) : this.clock.now();
          return this.clock.runAt(at, () => this.delegations.notifyActiveWindows());
        });
      case 'admin-change-expiry':
        return this.runner.run(name, opts, async (asOf) => {
          const at = opts.asOf ? endOfLocalDay(asOf) : this.clock.now();
          const expired = await this.clock.runAt(at, () => this.adminChanges.expireDue());
          return { processed: expired, created: expired, skipped: 0, details: { expired } };
        });
      default:
        throw new Error(`Unknown people job: ${name}`);
    }
  }
}
