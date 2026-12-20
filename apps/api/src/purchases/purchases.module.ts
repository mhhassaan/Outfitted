import { Module } from '@nestjs/common';
import { ApprovalsModule } from '../approvals/approvals.module';
import { MasterModule } from '../master/master.module';
import { PurchaseAccess } from './purchase-access.service';
import { PurchaseApprovalHandler } from './purchase-approval.handler';
import { PurchaseOrdersService } from './purchase-orders.service';
import { PurchaseQuotesService } from './purchase-quotes.service';
import { PurchaseShortClose } from './purchase-short-close.handler';
import { PurchaseSources } from './purchase-sources.service';
import { PurchaseSpendController } from './purchase-spend.controller';
import { PurchaseViews } from './purchase-view';
import { PurchaseOrdersController, PurchasesController } from './purchases.controller';
import { PurchasesService } from './purchases.service';

@Module({
  imports: [ApprovalsModule, MasterModule],
  controllers: [PurchasesController, PurchaseOrdersController, PurchaseSpendController],
  providers: [PurchaseApprovalHandler, PurchaseShortClose, PurchasesService, PurchaseOrdersService, PurchaseQuotesService, PurchaseAccess, PurchaseSources, PurchaseViews],
  exports: [PurchasesService, PurchaseOrdersService, PurchaseQuotesService, PurchaseAccess],
})
export class PurchasesModule {}
