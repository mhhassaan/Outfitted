import { JobsModule } from './jobs/jobs.module';
import { DemoModule } from './demo/demo.module';
import { Module } from '@nestjs/common';
import { ClsModule } from 'nestjs-cls';
import { ApprovalsModule } from './approvals/approvals.module';
import { AssetsModule } from './assets/assets.module';
import { AuditModule } from './audit/audit.module';
import { AuthModule } from './auth/auth.module';
import { CommonModule } from './common/common.module';
import { EmployeesModule } from './employees/employees.module';
import { requestMetaFromHttp } from './common/request-context.service';
import { ConfigModule } from './config/config.module';
import { HealthModule } from './health/health.module';
import { LicensesModule } from './licenses/licenses.module';
import { MeModule } from './me/me.module';
import { MaintenanceModule } from './maintenance/maintenance.module';
import { MasterModule } from './master/master.module';
import { PrismaModule } from './prisma/prisma.module';
import { RbacModule } from './rbac/rbac.module';
import { RequestsModule } from './requests/requests.module';
import { SettingsModule } from './settings/settings.module';
import { LoansModule } from './loans/loans.module';
import { StockModule } from './stock/stock.module';
import { UsersModule } from './users/users.module';

import { PurchasesModule } from './purchases/purchases.module';
import { ReceiptsModule } from './receipts/receipts.module';
import { DisposalsModule } from './disposals/disposals.module';
import { SnapshotModule } from './snapshots/snapshot.module';
import { ReportsModule } from './reports/reports.module';
import { DashboardModule } from './dashboard/dashboard.module';
import { NotificationsModule } from './notifications/notifications.module';
@Module({
  imports: [
    ConfigModule,
    // Request-scoped storage: transaction, actor and request metadata (SRS FR-AUD-038). The middleware
    // opens the context before guards run, so the guard can set the actor and the filter can read it.
    ClsModule.forRoot({
      global: true,
      middleware: {
        mount: true,
        setup: (cls, req, res) => {
          const meta = requestMetaFromHttp(req);
          cls.set('ctx.meta', meta);
          res.setHeader('x-request-id', meta.requestId ?? '');
        },
      },
    }),
    PrismaModule,
    CommonModule,
    AuditModule,
    SettingsModule,
    AuthModule,
    EmployeesModule,
    UsersModule,
    RbacModule,
    HealthModule,
    MasterModule,
    AssetsModule,
    ApprovalsModule,
    RequestsModule,
    StockModule,
    LicensesModule,
    MaintenanceModule,
    LoansModule,
    PurchasesModule,
    ReceiptsModule,
    DisposalsModule,
    SnapshotModule,
    ReportsModule,
    DashboardModule,
    NotificationsModule,
    MeModule,
    JobsModule,
    DemoModule,
  ],
})
export class AppModule {}
