import { Module } from '@nestjs/common';
import { DisposalsModule } from '../disposals/disposals.module';
import { LoansModule } from '../loans/loans.module';
import { AssetsModule } from '../assets/assets.module';
import { MasterModule } from '../master/master.module';
import { MaintenanceNotifier } from './maintenance-notifier.service';
import { MaintenanceJobsService } from './maintenance-jobs.service';
import { MaintenanceJobsController, MaintenanceSchedulesController, TicketsController } from './maintenance.controller';
import { SchedulesService } from './schedules.service';
import { TicketAssetService } from './ticket-asset.service';
import { TicketAttachmentOwner } from './ticket-attachment-owner';
import { TicketsQueryService } from './tickets-query.service';
import { TicketsService } from './tickets.service';

/**
 * Maintenance and repairs (SRS 3.9): fault tickets with loaners and repair-or-replace advice, preventive schedules and
 * the `maintenance-schedules` and `ticket-auto-close` jobs. It moves assets only through AssetLifecycle.
 */
@Module({
  imports: [AssetsModule, MasterModule, LoansModule, DisposalsModule],
  controllers: [TicketsController, MaintenanceSchedulesController, MaintenanceJobsController],
  providers: [MaintenanceNotifier, TicketAssetService, TicketsQueryService, TicketsService, SchedulesService, MaintenanceJobsService, TicketAttachmentOwner],
  exports: [TicketsService, TicketsQueryService, SchedulesService, MaintenanceJobsService],
})
export class MaintenanceModule {}
