import { Global, Module } from '@nestjs/common';
import { UsersModule } from '../users/users.module';
import { PendingAdminChangeService } from '../users/pending-admin-change.service';
import { AdminChangeApplierRegistry } from './admin-change-appliers';
import { TwoPersonAdminChangeService } from './admin-change.service';
import { AdminChangesController } from './admin-changes.controller';
import { RbacSeedService } from './rbac-seed.service';
import { PermissionsController, RolesController } from './roles.controller';
import { RolesService } from './roles.service';
import { UserRolesController } from './user-roles.controller';
import { UserRolesService } from './user-roles.service';

/**
 * Roles, permissions and the two-person admin change (Phase 1). Global so that UsersModule and SettingsModule
 * resolve the real PendingAdminChangeService without importing this module (no import cycle).
 */
@Global()
@Module({
  imports: [UsersModule],
  controllers: [PermissionsController, RolesController, AdminChangesController, UserRolesController],
  providers: [
    RolesService,
    UserRolesService,
    RbacSeedService,
    AdminChangeApplierRegistry,
    TwoPersonAdminChangeService,
    { provide: PendingAdminChangeService, useExisting: TwoPersonAdminChangeService },
  ],
  exports: [RolesService, RbacSeedService, AdminChangeApplierRegistry, TwoPersonAdminChangeService, PendingAdminChangeService],
})
export class RbacModule {}
