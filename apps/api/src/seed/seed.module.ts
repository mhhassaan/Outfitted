import { Module } from '@nestjs/common';
import { ClsModule } from 'nestjs-cls';
import { AssetsModule } from '../assets/assets.module';
import { AuditModule } from '../audit/audit.module';
import { AuthModule } from '../auth/auth.module';
import { CommonModule } from '../common/common.module';
import { ConfigModule } from '../config/config.module';
import { DisposalsModule } from '../disposals/disposals.module';
import { MasterModule } from '../master/master.module';
import { PrismaModule } from '../prisma/prisma.module';
import { PurchasesModule } from '../purchases/purchases.module';
import { RbacModule } from '../rbac/rbac.module';
import { ReceiptsModule } from '../receipts/receipts.module';
import { SettingsModule } from '../settings/settings.module';
import { EmployeesModule } from '../employees/employees.module';
import { ApprovalsModule } from '../approvals/approvals.module';
import { RequestsModule } from '../requests/requests.module';
import { LoansModule } from '../loans/loans.module';
import { UsersModule } from '../users/users.module';
import { SeedAssetsService } from './seed-assets.service';
import { SeedCatalogueService } from './seed-catalogue.service';
import { SeedDisposalsService } from './seed-disposals.service';
import { SeedMasterService } from './seed-master.service';
import { SeedPeopleEventsService } from './seed-people-events.service';
import { SeedLoansService } from './seed-loans.service';
import { SeedPurchasesService } from './seed-purchases.service';
import { SeedRequestsService } from './seed-requests.service';
import { SeedRecorder } from './seed-recorder.service';
import { SeedStockService } from './seed-stock.service';
import { SeedLicensesService } from './seed-licenses.service';
import { StockModule } from '../stock/stock.module';
import { LicensesModule } from '../licenses/licenses.module';
import { MaintenanceModule } from '../maintenance/maintenance.module';
import { SeedMaintenanceService } from './seed-maintenance.service';
import { SeedUsersService } from './seed-users.service';
import { SeedWorkflows } from './seed-workflows';
import { SeedRunner } from './seed.runner';

/**
 * Standalone application context of the seed and of `admin:create` (no HTTP server). It loads the same modules
 * as the API, so the seed goes through the same PrismaService (ims_app), AuditService and settings code.
 */
@Module({
  imports: [
    ConfigModule,
    ClsModule.forRoot({ global: true }),
    PrismaModule,
    CommonModule,
    AuditModule,
    SettingsModule,
    AuthModule,
    UsersModule,
    EmployeesModule,
    RbacModule,
    AssetsModule,
    ApprovalsModule,
    RequestsModule,
    StockModule,
    LicensesModule,
    MaintenanceModule,
    LoansModule,
    MasterModule,
    PurchasesModule,
    ReceiptsModule,
    DisposalsModule,
  ],
  providers: [
    SeedRecorder,
    SeedAssetsService,
    SeedMasterService,
    SeedCatalogueService,
    SeedUsersService,
    SeedPeopleEventsService,
    SeedRequestsService,
    SeedStockService,
    SeedLicensesService,
    SeedMaintenanceService,
    SeedLoansService,
    SeedPurchasesService,
    SeedDisposalsService,
    SeedWorkflows,
    SeedRunner,
  ],
  exports: [SeedRunner, SeedUsersService],
})
export class SeedModule {}
