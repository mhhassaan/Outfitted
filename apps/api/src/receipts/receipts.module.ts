import { Module, OnModuleInit } from '@nestjs/common';
import { ApprovalsModule } from '../approvals/approvals.module';
import { AssetsModule } from '../assets/assets.module';
import { AttachmentOwnerRegistry } from '../master/attachments/attachment-owner.registry';
import { MasterModule } from '../master/master.module';
import { PurchaseAccess, PURCHASE_READ } from '../purchases/purchase-access.service';
import { StockModule } from '../stock/stock.module';
import { ReceiptReader } from './receipt-reader.service';
import { ReceiptReversal } from './receipt-reversal.service';
import { ReceiptSupport } from './receipt-support';
import { ReceiptsController, VendorReturnsController, WithholdingReportController } from './receipts.controller';
import { ReceiptsService } from './receipts.service';
import { VendorReturnsService } from './vendor-returns.service';
import { WithholdingReport } from './withholding-report.service';

@Module({
  imports: [ApprovalsModule, AssetsModule, MasterModule, StockModule],
  controllers: [ReceiptsController, VendorReturnsController, WithholdingReportController],
  providers: [PurchaseAccess, ReceiptReader, ReceiptReversal, ReceiptSupport, ReceiptsService, VendorReturnsService, WithholdingReport],
  exports: [ReceiptsService, VendorReturnsService],
})
export class ReceiptsModule implements OnModuleInit {
  constructor(
    private readonly attachments: AttachmentOwnerRegistry,
    private readonly reader: ReceiptReader,
  ) {}

  onModuleInit() {
    this.attachments.register({
      ownerType: 'GOODS_RECEIPT',
      costReadPermissions: [PURCHASE_READ],
      canRead: async (principal, id) => !!((await this.reader.findReceipt(id, principal)) ?? (await this.reader.findReceipt(id, principal, true))),
      canWrite: async (principal, id) => !!(await this.reader.findReceipt(id, principal, true)),
    });
    this.attachments.register({
      ownerType: 'VENDOR_RETURN',
      costReadPermissions: [PURCHASE_READ],
      canRead: async (principal, id) => !!((await this.reader.findVendorReturn(id, principal)) ?? (await this.reader.findVendorReturn(id, principal, true))),
      canWrite: async (principal, id) => !!(await this.reader.findVendorReturn(id, principal, true)),
    });
  }
}
