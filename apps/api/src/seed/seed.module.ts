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
import { UsersModule } from '../users/users.module';
import { SeedAssetsService } from './seed-assets.service';
import { SeedCatalogueService } from './seed-catalogue.service';
import { SeedMasterService } from './seed-master.service';
import { SeedPeopleEventsService } from './seed-people-events.service';
import { SeedRecorder } from './seed-recorder.service';
import { SeedStockService } from './seed-stock.service';
import { StockModule } from '../stock/stock.module';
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
    StockModule,
  ],
  providers: [SeedRecorder, SeedAssetsService, SeedMasterService, SeedCatalogueService, SeedUsersService, SeedPeopleEventsService, SeedStockService, SeedRunner],
  exports: [SeedRunner, SeedUsersService],
})
export class SeedModule {}
