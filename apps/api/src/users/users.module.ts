import { Module } from '@nestjs/common';
import { EmployeesModule } from '../employees/employees.module';
import { AdminGuardRails } from './admin-guard-rails.service';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';

/** PendingAdminChangeService comes from the global RbacModule (two-person changes). */
@Module({
  imports: [EmployeesModule],
  controllers: [UsersController],
  providers: [UsersService, AdminGuardRails],
  exports: [UsersService, AdminGuardRails],
})
export class UsersModule {}
