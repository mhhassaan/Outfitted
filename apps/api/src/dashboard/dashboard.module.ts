import { Module } from '@nestjs/common';
import { ApprovalsModule } from '../approvals/approvals.module';
import { DashboardController } from './dashboard.controller';
import { DashboardFinance } from './dashboard-finance';
import { DashboardOperations } from './dashboard-operations';
import { DashboardPeople } from './dashboard-people';
import { DashboardTrends } from './dashboard-trends';
import { DashboardService } from './dashboard.service';

@Module({
  imports: [ApprovalsModule],
  controllers: [DashboardController],
  providers: [DashboardService, DashboardOperations, DashboardPeople, DashboardFinance, DashboardTrends],
})
export class DashboardModule {}
