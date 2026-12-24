import { Module } from '@nestjs/common';
import { ApprovalsModule } from '../approvals/approvals.module';
import { AssetsModule } from '../assets/assets.module';
import { LicensesModule } from '../licenses/licenses.module';
import { LicenseSeatPortAdapter } from '../licenses/license-seat-port';
import { RequestApprovalHandler } from './request-approval.handler';
import { RequestCosts } from './request-costs.service';
import { RequestReadyNotifier } from './request-ready-notifier';
import { RequestsSystem } from './request-system.service';
import { RequestFulfilment } from './request-fulfilment.service';
import { LICENSE_SEAT_PORT, STOCK_ISSUE_PORT, UnboundStockIssuePort } from './request-ports';
import { RequestTypesController, RequestsController } from './requests.controller';
import { RequestTypesService } from './request-types.service';
import { RequestsService } from './requests.service';

/**
 * Request engine (SRS 3.7): requests, lines, server-set costs, comments, cancel rules and fulfilment. Approval is the
 * generic ApprovalEngine of ApprovalsModule; this module only registers the REQUEST subject handler.
 * Consumable lines are issued through STOCK_ISSUE_PORT, which the stock module binds (see request-ports.ts).
 */
@Module({
  imports: [ApprovalsModule, AssetsModule, LicensesModule],
  controllers: [RequestsController, RequestTypesController],
  providers: [
    RequestCosts,
    RequestApprovalHandler,
    RequestsService,
    RequestTypesService,
    RequestFulfilment,
    RequestsSystem,
    RequestReadyNotifier,
    { provide: STOCK_ISSUE_PORT, useClass: UnboundStockIssuePort },
    { provide: LICENSE_SEAT_PORT, useExisting: LicenseSeatPortAdapter },
  ],
  exports: [RequestReadyNotifier, RequestsService, RequestsSystem, RequestFulfilment, RequestApprovalHandler, RequestCosts, STOCK_ISSUE_PORT, LICENSE_SEAT_PORT],
})
export class RequestsModule {}
