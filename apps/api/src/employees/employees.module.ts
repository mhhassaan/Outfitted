import { Module } from '@nestjs/common';
import { AssetsModule } from '../assets/assets.module';
import { DisposalsModule } from '../disposals/disposals.module';
import { MasterModule } from '../master/master.module';
import { ApprovalsModule } from '../approvals/approvals.module';
import { LoansModule } from '../loans/loans.module';
import { RequestsModule } from '../requests/requests.module';
import { LicensesModule } from '../licenses/licenses.module';
import { ClearanceService } from './clearance.service';
import { DepartureService } from './departure.service';
import { EmployeeEventsController, ClearanceController } from './employee-events.controller';
import { EmployeeEventsService } from './employee-events.service';
import { EmployeeLifecycleService } from './employee-lifecycle.service';
import { EmployeesController, UserPeopleController } from './employees.controller';
import { EmployeesService } from './employees.service';
import { HoldingsPort } from './holdings.port';
import { KitResolver } from './kit.resolver';
import { PeopleQueries } from './people-queries';
import { RequestsAdapter } from './requests.adapter';

/**
 * People slice: employee directory, joiner/leaver/mover events, clearance, departure checklist (SRS 3.1, 3.5, 7.5, 7.6).
 * Reads and writes custody and request rows through HoldingsPort and RequestsAdapter only.
 */
@Module({
  imports: [MasterModule, ApprovalsModule, RequestsModule, LicensesModule, LoansModule, AssetsModule, DisposalsModule],
  // UserPeopleController comes first so /users/contracts-ending is matched before /users/:id of the UsersModule.
  controllers: [UserPeopleController, EmployeesController, EmployeeEventsController, ClearanceController],
  providers: [HoldingsPort, RequestsAdapter, KitResolver, PeopleQueries, EmployeesService, EmployeeEventsService, DepartureService, ClearanceService, EmployeeLifecycleService],
  exports: [DepartureService, EmployeeLifecycleService, EmployeeEventsService, ClearanceService],
})
export class EmployeesModule {}
