import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Req, Res } from '@nestjs/common';
import { ApiBody, ApiCookieAuth, ApiNoContentResponse, ApiOkResponse, ApiAcceptedResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { AuditAction } from '../audit/audit-actions';
import { Audited } from '../audit/audited.decorator';
import { ApiErrorResponses } from '../common/api-docs';
import { AllowWhilePasswordChangePending, Authenticated, Principal, Public } from '../common/permissions';
import { Inject } from '@nestjs/common';
import { APP_CONFIG, AppConfig } from '../config';
import { REFRESH_COOKIE } from './auth.constants';
import { ChangePasswordBody, ForgotPasswordBody, LoginBody, LoginResponse, MeResponse, MessageResponse, ResetPasswordBody, SessionDto } from './auth.dto';
import { AuthService } from './auth.service';
import { DemoAccountsService } from './demo-accounts.service';
import { clearAuthCookies, setAccessCookie, setAuthCookies } from './auth-cookies';
import { CurrentPrincipal } from './current-principal.decorator';

const NEUTRAL = 'If that email belongs to an account, a reset link has been sent. If email is not set up, ask HR or an administrator for a reset.';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly demo: DemoAccountsService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  @Post('login')
  @Public()
  @HttpCode(200)
  @Audited(AuditAction.AUTH_LOGIN_SUCCESS)
  @ApiOperation({ summary: 'Sign in with email and password; sets the access_token (15 min) and refresh_token (7 days) cookies' })
  @ApiOkResponse({ type: LoginResponse })
  @ApiErrorResponses(400, 401, 403, 423, 429)
  async login(@Body() body: LoginBody, @Res({ passthrough: true }) res: Response): Promise<LoginResponse> {
    const { pair, body: out } = await this.auth.login(body);
    setAuthCookies(res, this.config, pair);
    return out;
  }

  @Get('demo-accounts')
  @Public()
  @ApiOperation({ summary: 'Seeded demo users and the shared demo password for the login picker. 404 unless DEMO_MODE is on and NODE_ENV is not production (UI-023, R-31).' })
  @ApiErrorResponses(404)
  demoAccounts() {
    return this.demo.list();
  }

  @Post('refresh')
  @Public()
  @HttpCode(204)
  @Audited(AuditAction.AUTH_SESSION_REVOKE)
  @ApiOperation({ summary: 'Rotate the refresh token (cookie) and issue new cookies. A repeat inside the grace window returns the same pair; reuse after it revokes the session.' })
  @ApiNoContentResponse({ description: 'New cookies set.' })
  @ApiErrorResponses(401)
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<void> {
    try {
      const pair = await this.auth.refresh((req.cookies as Record<string, string> | undefined)?.[REFRESH_COOKIE]);
      setAuthCookies(res, this.config, pair);
    } catch (e) {
      clearAuthCookies(res, this.config);
      throw e;
    }
  }

  @Post('logout')
  @Authenticated()
  @AllowWhilePasswordChangePending()
  @HttpCode(204)
  @Audited(AuditAction.AUTH_LOGOUT)
  @ApiCookieAuth()
  @ApiOperation({ summary: 'Revoke the current session and clear both cookies' })
  @ApiNoContentResponse()
  @ApiErrorResponses(401)
  async logout(@CurrentPrincipal() principal: Principal, @Res({ passthrough: true }) res: Response): Promise<void> {
    await this.auth.logout(principal);
    clearAuthCookies(res, this.config);
  }

  @Post('forgot-password')
  @Public()
  @HttpCode(202)
  @Audited(AuditAction.AUTH_PASSWORD_RESET)
  @ApiOperation({ summary: 'Request a password reset link. Always answers 202 with the same message.' })
  @ApiAcceptedResponse({ type: MessageResponse })
  @ApiErrorResponses(400, 429)
  async forgotPassword(@Body() body: ForgotPasswordBody): Promise<MessageResponse> {
    await this.auth.forgotPassword(body.email);
    return { message: NEUTRAL };
  }

  @Post('reset-password')
  @Public()
  @HttpCode(204)
  @Audited(AuditAction.AUTH_PASSWORD_RESET)
  @ApiOperation({ summary: 'Set a new password with a single-use reset token; every session of the user is revoked' })
  @ApiNoContentResponse()
  @ApiErrorResponses(400, 422)
  async resetPassword(@Body() body: ResetPasswordBody): Promise<void> {
    await this.auth.resetPassword(body);
  }

  @Get('me')
  @Authenticated()
  @AllowWhilePasswordChangePending()
  @ApiCookieAuth()
  @ApiOperation({ summary: 'Profile, roles, permissions with scope, and menu entries of the caller' })
  @ApiOkResponse({ type: MeResponse })
  @ApiErrorResponses(401)
  me(@CurrentPrincipal() principal: Principal) {
    return this.auth.me(principal);
  }

  @Post('change-password')
  @Authenticated()
  @AllowWhilePasswordChangePending()
  @HttpCode(204)
  @Audited(AuditAction.AUTH_PASSWORD_CHANGE)
  @ApiCookieAuth()
  @ApiOperation({ summary: 'Change the own password. Clears mustChangePassword and signs out every other session.' })
  @ApiBody({ type: ChangePasswordBody })
  @ApiNoContentResponse()
  @ApiErrorResponses(400, 401, 429)
  async changePassword(@CurrentPrincipal() principal: Principal, @Body() body: ChangePasswordBody, @Res({ passthrough: true }) res: Response): Promise<void> {
    const access = await this.auth.changePassword(principal, body);
    setAccessCookie(res, this.config, access);
  }

  @Get('sessions')
  @Authenticated()
  @ApiCookieAuth()
  @ApiOperation({ summary: 'List the own active sessions' })
  @ApiOkResponse({ type: [SessionDto] })
  @ApiErrorResponses(401, 403)
  listSessions(@CurrentPrincipal() principal: Principal): Promise<SessionDto[]> {
    return this.auth.listSessions(principal);
  }

  @Post('sessions/revoke-others')
  @Authenticated()
  @HttpCode(204)
  @Audited(AuditAction.AUTH_SESSION_REVOKE)
  @ApiCookieAuth()
  @ApiOperation({ summary: 'Sign out every session except the current one' })
  @ApiNoContentResponse()
  @ApiErrorResponses(401, 403)
  revokeOthers(@CurrentPrincipal() principal: Principal): Promise<void> {
    return this.auth.revokeOtherSessions(principal);
  }

  @Delete('sessions/:id')
  @Authenticated()
  @HttpCode(204)
  @Audited(AuditAction.AUTH_SESSION_REVOKE)
  @ApiCookieAuth()
  @ApiOperation({ summary: 'Sign out one other own session' })
  @ApiNoContentResponse()
  @ApiErrorResponses(401, 403, 404, 422)
  revokeOne(@CurrentPrincipal() principal: Principal, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.auth.revokeSession(principal, id);
  }
}
