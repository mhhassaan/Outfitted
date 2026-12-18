import { Module } from '@nestjs/common';
import { ClsModule } from 'nestjs-cls';
import { AssetsModule } from '../assets/assets.module';
import { AuditModule } from '../audit/audit.module';
import { AuthModule } from '../auth/auth.module';
import { CommonModule } from '../common/common.module';
import { ConfigModule } from '../config/config.module';
import { PrismaModule } from '../prisma/prisma.module';
import { RbacModule } from '../rbac/rbac.module';
import { SettingsModule } from '../settings/settings.module';
import { EmployeesModule } from '../employees/employees.module';
import { ApprovalsModule } from '../approvals/approvals.module';
import { RequestsModule } from '../requests/requests.module';
import { LoansModule } from '../loans/loans.module';
import { UsersModule } from '../users/users.module';
import { SeedAssetsService } from './seed-assets.service';
import { SeedCatalogueService } from './seed-catalogue.service';
import { SeedMasterService } from './seed-master.service';
import { SeedPeopleEventsService } from './seed-people-events.service';
import { SeedLoansService } from './seed-loans.service';
import { SeedRequestsService } from './seed-requests.service';
import { SeedRecorder } from './seed-recorder.service';
import { SeedStockService } from './seed-stock.service';
import { SeedLicensesService } from './seed-licenses.service';
import { StockModule } from '../stock/stock.module';
import { LicensesModule } from '../licenses/licenses.module';
import { MaintenanceModule } from '../maintenance/maintenance.module';
import { SeedMaintenanceService } from './seed-maintenance.service';
import { SeedUsersService } from './seed-users.service';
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
    SeedRunner,
  ],
  exports: [SeedRunner, SeedUsersService],
})
export class SeedModule {}
