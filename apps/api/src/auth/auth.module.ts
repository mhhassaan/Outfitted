import { Global, Module, OnModuleInit } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { PermissionGuard } from '../common/guards';
import { PermissionChecker } from '../common/permissions';
import { APP_CONFIG, AppConfig } from '../config';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { DemoAccountsService } from './demo-accounts.service';
import { AuthMailer } from './auth-mailer.service';
import { AuthNotifier } from './auth-notifier.service';
import { JwtPermissionChecker } from './jwt-permission.checker';
import { LoginThrottleService } from './login-throttle.service';
import { PasswordService } from './password.service';
import { PermissionCacheService } from './permission-cache.service';
import { TokenService } from './token.service';

/**
 * Authentication and the permission guard. Binds the real PermissionChecker (replacing the foundation's
 * deny-all default) and registers the global PermissionGuard after the Origin guard of CommonModule.
 */
@Global()
@Module({
  controllers: [AuthController],
  providers: [
    {
      provide: JwtService,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) => new JwtService({ secret: config.jwt.secret, signOptions: { algorithm: 'HS256' }, verifyOptions: { algorithms: ['HS256'] } }),
    },
    DemoAccountsService,
    PasswordService,
    PermissionCacheService,
    LoginThrottleService,
    TokenService,
    AuthNotifier,
    AuthMailer,
    AuthService,
    JwtPermissionChecker,
    { provide: PermissionChecker, useExisting: JwtPermissionChecker },
    { provide: APP_GUARD, useClass: PermissionGuard },
  ],
  exports: [PermissionChecker, PasswordService, PermissionCacheService, LoginThrottleService, TokenService, AuthNotifier, AuthMailer, AuthService],
})
export class AuthModule implements OnModuleInit {
  constructor(private readonly passwords: PasswordService) {}

  async onModuleInit(): Promise<void> {
    await this.passwords.warm();
  }
}
