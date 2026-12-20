import { Module } from '@nestjs/common';
import { DisposalsModule } from '../disposals/disposals.module';
import { AssetsModule } from '../assets/assets.module';
import { LoanJobsService } from './loan-jobs.service';
import { LoanNotifier } from './loan-notifier';
import { LoanReservationsService } from './loan-reservations.service';
import { LoanRulesService } from './loan-rules.service';
import { LoanJobsController } from './loans-jobs.controller';
import { LoanReservationsController, LoansController } from './loans.controller';
import { LoansService } from './loans.service';

/**
 * Pool loans and reservations (SRS 3.5, 7.3): checkout, extension, check-in with condition and wipe, the reservation
 * queue per item model, the overdue ladder and reservation expiry jobs, the loss review.
 *
 * For other modules: the leaver clearance returns and flags loans through `LoansService.returnForClearance` and
 * `markLost`, and cancels queue places through `LoanReservationsService.cancelSystem` (see employees/holdings.port.ts).
 */
@Module({
  imports: [AssetsModule, DisposalsModule],
  controllers: [LoansController, LoanReservationsController, LoanJobsController],
  providers: [LoanNotifier, LoanRulesService, LoanReservationsService, LoansService, LoanJobsService],
  exports: [LoansService, LoanReservationsService, LoanJobsService, LoanRulesService],
})
export class LoansModule {}
