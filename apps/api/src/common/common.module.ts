import { Global, Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { BigIntSerializerInterceptor } from '../prisma/bigint.interceptor';
import { ClockService } from './clock.service';
import { AllExceptionsFilter } from './http-exception.filter';
import { OriginGuard } from './guards';
import { RequestContext } from './request-context.service';

/** Clock, request context, and the global filter, guards and interceptor. */
@Global()
@Module({
  providers: [
    ClockService,
    RequestContext,
    OriginGuard,
    // The Origin check (CSRF) runs first; AuthModule registers the PermissionGuard and the PermissionChecker.
    { provide: APP_GUARD, useExisting: OriginGuard },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
    { provide: APP_INTERCEPTOR, useClass: BigIntSerializerInterceptor },
  ],
  exports: [ClockService, RequestContext],
})
export class CommonModule {}
