import { Module } from '@nestjs/common';
import { ApprovalsModule } from '../approvals/approvals.module';
import { MeController } from './me.controller';
import { AcknowledgementsWaitingSource } from './sources/acknowledgements.source';
import { ApprovalsWaitingSource } from './sources/approvals.source';
import { ClearancesWaitingSource } from './sources/clearances.source';
import { ContractsWaitingSource } from './sources/contracts.source';
import { FulfilmentsWaitingSource } from './sources/fulfilments.source';
import { LossReviewsWaitingSource } from './sources/loss-reviews.source';
import { ReclaimNoticesWaitingSource } from './sources/reclaim.source';
import { ReservationOffersWaitingSource } from './sources/reservations.source';
import { VendorReturnsWaitingSource } from './sources/vendor-returns.source';
import { WaitingService } from './waiting.service';

/** "Waiting for me" (SRS FR-NTF-021, 5.2): one read-only source per kind of work, scoped to the caller. */
@Module({
  imports: [ApprovalsModule],
  controllers: [MeController],
  providers: [
    WaitingService,
    ApprovalsWaitingSource,
    FulfilmentsWaitingSource,
    AcknowledgementsWaitingSource,
    ClearancesWaitingSource,
    ReservationOffersWaitingSource,
    ReclaimNoticesWaitingSource,
    VendorReturnsWaitingSource,
    ContractsWaitingSource,
    LossReviewsWaitingSource,
  ],
  exports: [WaitingService],
})
export class MeModule {}
