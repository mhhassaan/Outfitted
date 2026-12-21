import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { ApprovalsModule } from '../approvals/approvals.module';
import { AssetsModule } from '../assets/assets.module';
import { EmployeesModule } from '../employees/employees.module';
import { HealthModule } from '../health/health.module';
import { LicensesModule } from '../licenses/licenses.module';
import { LoansModule } from '../loans/loans.module';
import { MaintenanceModule } from '../maintenance/maintenance.module';
import { MasterModule } from '../master/master.module';
import { MeModule } from '../me/me.module';
import { SnapshotModule } from '../snapshots/snapshot.module';
import { StockModule } from '../stock/stock.module';
import { CheckJobs } from './check-jobs';
import { JobDispatcher } from './dispatcher';
import { JobsController } from './jobs.controller';
import { Operations } from './operations';
import { PeopleJobs } from './people-jobs';
import { RetentionJobs } from './retention-jobs';

@Module({
  imports: [
    ScheduleModule.forRoot(),
    ApprovalsModule,
    AssetsModule,
    EmployeesModule,
    HealthModule,
    LicensesModule,
    LoansModule,
    MaintenanceModule,
    MasterModule,
    MeModule,
    SnapshotModule,
    StockModule,
  ],
  controllers: [JobsController],
  providers: [JobDispatcher, Operations, CheckJobs, PeopleJobs, RetentionJobs],
})
export class JobsModule {}
