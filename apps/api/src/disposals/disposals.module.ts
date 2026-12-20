import { Module, forwardRef } from '@nestjs/common';
import { ApprovalsModule } from '../approvals/approvals.module';
import { AssetsModule } from '../assets/assets.module';
import { MasterModule } from '../master/master.module';
import { DisposalApprovalHandler, WriteOffApprovalHandler } from './disposal-approval.handler';
import { DisposalAttachmentOwner } from './disposal-attachment-owner';
import { DisposalsQuery } from './disposals-query.service';
import { AssetLossController, DisposalsController } from './disposals.controller';
import { DisposalsService } from './disposals.service';

@Module({
  imports: [ApprovalsModule, forwardRef(() => AssetsModule), MasterModule],
  controllers: [DisposalsController, AssetLossController],
  providers: [DisposalsQuery, DisposalsService, DisposalApprovalHandler, WriteOffApprovalHandler, DisposalAttachmentOwner],
  exports: [DisposalsService],
})
export class DisposalsModule {}
