import { Module } from '@nestjs/common';
import { AdminGuardRails } from './admin-guard-rails.service';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';

/** PendingAdminChangeService comes from the global RbacModule (two-person changes). */
@Module({
  controllers: [UsersController],
  providers: [UsersService, AdminGuardRails],
  exports: [UsersService, AdminGuardRails],
})
export class UsersModule {}
