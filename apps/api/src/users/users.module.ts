import { Module } from '@nestjs/common';
import { AdminGuardRails } from './admin-guard-rails.service';
import { PendingAdminChangeService, StubPendingAdminChangeService } from './pending-admin-change.service';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';

@Module({
  controllers: [UsersController],
  providers: [UsersService, AdminGuardRails, { provide: PendingAdminChangeService, useClass: StubPendingAdminChangeService }],
  exports: [UsersService, AdminGuardRails, PendingAdminChangeService],
})
export class UsersModule {}
