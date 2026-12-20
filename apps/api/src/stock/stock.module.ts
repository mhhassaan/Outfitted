import { Module } from '@nestjs/common';
import { ApprovalsModule } from '../approvals/approvals.module';
import { MasterModule } from '../master/master.module';
import { STOCK_ISSUE_IMPLEMENTATION } from '../requests/request-ports';
import { CsvExportService } from '../master/csv/csv-export.service';
import { EngineStockApprovalPort, StockAdjustmentSubject, StockIssueAdapter } from './stock-approval-wiring';
import { StockAdjustmentApprovalHandler } from './stock-adjustment-approval.handler';
import { StockAdjustmentsService } from './stock-adjustments.service';
import { StockAdjustmentAttachmentOwner } from './stock-attachment-owner';
import { StockCountsService } from './stock-counts.service';
import { STOCK_APPROVAL_PORT } from './stock-approval.port';
import { StockIssueService } from './stock-issue.service';
import { STOCK_ISSUE_PORT } from './stock-issue.port';
import { StockJobsService } from './stock-jobs.service';
import { StockLedgerService } from './stock-ledger.service';
import { StockLocationsService } from './stock-locations.service';
import { StockNotifier } from './stock-notifier.service';
import { StockQueryService } from './stock-query.service';
import { StockController, StockLocationsController } from './stock.controller';
import { StockJobsController, StockReportsController } from './stock-reports.controller';

/**
 * Consumable stock (SRS 3.8): locations, the ledger, issues, bulk issue, transfers, adjustments with approval, reversals,
 * counts, reports and the two stock jobs.
 *
 * For other modules: bind the request fulfilment to `STOCK_ISSUE_PORT` (StockIssueService.issueForRequestLine), and
 * bind the approval engine to `STOCK_APPROVAL_PORT` and register `StockAdjustmentApprovalHandler` for the subject
 * STOCK_ADJUSTMENT (see stock-approval.port.ts). Override STOCK_APPROVAL_PORT in the importing module.
 */
@Module({
  imports: [MasterModule, ApprovalsModule],
  controllers: [StockLocationsController, StockController, StockReportsController, StockJobsController],
  providers: [
    CsvExportService,
    StockNotifier,
    StockLedgerService,
    StockIssueService,
    StockAdjustmentsService,
    StockAdjustmentApprovalHandler,
    StockCountsService,
    StockLocationsService,
    StockQueryService,
    StockJobsService,
    StockAdjustmentAttachmentOwner,
    { provide: STOCK_ISSUE_PORT, useExisting: StockIssueService },
    StockAdjustmentSubject,
    StockIssueAdapter,
    { provide: STOCK_ISSUE_IMPLEMENTATION, useExisting: StockIssueAdapter },
    { provide: STOCK_APPROVAL_PORT, useClass: EngineStockApprovalPort },
  ],
  exports: [
    StockQueryService,
    StockIssueService,
    StockCountsService,
    StockLedgerService,
    StockAdjustmentsService,
    StockAdjustmentApprovalHandler,
    StockJobsService,
    StockNotifier,
    STOCK_ISSUE_PORT,
    STOCK_ISSUE_IMPLEMENTATION,
    STOCK_APPROVAL_PORT,
  ],
})
export class StockModule {}
