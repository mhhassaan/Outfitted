import { Global, Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { BigIntSerializerInterceptor } from '../prisma/bigint.interceptor';
import { ClockService } from './clock.service';
import { AllExceptionsFilter } from './http-exception.filter';
import { DenyAllPermissionChecker, OriginGuard, PermissionGuard } from './guards';
import { PermissionChecker } from './permissions';
import { RequestContext } from './request-context.service';

/** Clock, request context, and the global filter, guards and interceptor. */
@Global()
@Module({
  providers: [
    ClockService,
    RequestContext,
    { provide: PermissionChecker, useClass: DenyAllPermissionChecker },
    OriginGuard,
    // Order matters: Origin check first (CSRF), then authentication and permission.
    { provide: APP_GUARD, useExisting: OriginGuard },
    { provide: APP_GUARD, useClass: PermissionGuard },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
    { provide: APP_INTERCEPTOR, useClass: BigIntSerializerInterceptor },
  ],
  exports: [ClockService, RequestContext, PermissionChecker],
})
export class CommonModule {}
