import { Module } from '@nestjs/common';
import { ApprovalsModule } from '../approvals/approvals.module';
import { MasterModule } from '../master/master.module';
import { LICENSE_SEAT_PORT } from '../requests/request-ports';
import { LicenseAttachmentOwner } from './license-attachment-owner';
import { LicenseImportAdapter } from './license-import.adapter';
import { LicenseJobsService } from './license-jobs.service';
import { LicenseNotifier } from './license-notifier';
import { LicenseReclaimService } from './license-reclaim.service';
import { LicenseRenewalsService } from './license-renewals.service';
import { LicenseReportsController } from './license-reports.controller';
import { LicenseReportsService } from './license-reports.service';
import { LicenseSeatPortAdapter } from './license-seat-port';
import { LicenseSeatsService } from './license-seats.service';
import { LicenseRenewalsController, LicenseSeatsController, LicensesController } from './licenses.controller';
import { LicensesService } from './licenses.service';

/**
 * Software licenses and subscriptions (SRS 3.6): catalogue, seats with a row lock, last used and reclaim, renewals with the
 * LICENSE_RENEWAL approval subject, spend reports and the three license jobs.
 *
 * For other modules: bind `LICENSE_SEAT_PORT` to `LicenseSeatPortAdapter` (RequestsModule does), and use
 * `LicenseSeatsService.revokeRow` for leaver and mover clearance (HoldingsPort does).
 */
@Module({
  imports: [MasterModule, ApprovalsModule],
  controllers: [LicensesController, LicenseSeatsController, LicenseRenewalsController, LicenseReportsController],
  providers: [
    LicenseNotifier,
    LicensesService,
    LicenseSeatsService,
    LicenseReclaimService,
    LicenseRenewalsService,
    LicenseReportsService,
    LicenseJobsService,
    LicenseImportAdapter,
    LicenseAttachmentOwner,
    LicenseSeatPortAdapter,
    { provide: LICENSE_SEAT_PORT, useExisting: LicenseSeatPortAdapter },
  ],
  exports: [LicensesService, LicenseSeatsService, LicenseReclaimService, LicenseRenewalsService, LicenseJobsService, LicenseSeatPortAdapter, LICENSE_SEAT_PORT],
})
export class LicensesModule {}
