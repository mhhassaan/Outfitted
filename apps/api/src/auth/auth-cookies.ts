import type { CookieOptions, Response } from 'express';
import type { AppConfig } from '../config';
import { ACCESS_COOKIE, ACCESS_COOKIE_PATH, REFRESH_COOKIE, REFRESH_COOKIE_PATH } from './auth.constants';

function base(config: AppConfig, path: string): CookieOptions {
  return {
    httpOnly: true,
    secure: config.cookie.secure,
    sameSite: config.cookie.sameSite,
    path,
    ...(config.cookie.domain ? { domain: config.cookie.domain } : {}),
  };
}

export function setAccessCookie(res: Response, config: AppConfig, token: string): void {
  res.cookie(ACCESS_COOKIE, token, { ...base(config, ACCESS_COOKIE_PATH), maxAge: config.jwt.accessTtlSeconds * 1000 });
}

export function setRefreshCookie(res: Response, config: AppConfig, token: string): void {
  res.cookie(REFRESH_COOKIE, token, { ...base(config, REFRESH_COOKIE_PATH), maxAge: config.jwt.refreshTtlDays * 86_400_000 });
}

export function setAuthCookies(res: Response, config: AppConfig, pair: { accessToken: string; refreshToken: string }): void {
  setAccessCookie(res, config, pair.accessToken);
  setRefreshCookie(res, config, pair.refreshToken);
}

export function clearAuthCookies(res: Response, config: AppConfig): void {
  res.clearCookie(ACCESS_COOKIE, base(config, ACCESS_COOKIE_PATH));
  res.clearCookie(REFRESH_COOKIE, base(config, REFRESH_COOKIE_PATH));
}
