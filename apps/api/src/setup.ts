import { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import { timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import helmet from 'helmet';
import { APP_CONFIG, AppConfig } from './config/config.module';
import { createValidationPipe } from './common/validation';

export const API_PREFIX = 'api/v1';

/**
 * Shared bootstrap for main.ts and the integration tests: prefix, helmet, cookies, CORS allowlist,
 * validation, Swagger. The global filter, guards and interceptor are providers in CommonModule.
 */
export function setupApp(app: INestApplication): void {
  const config = app.get<AppConfig>(APP_CONFIG);
  const http = app.getHttpAdapter().getInstance() as { set?: (k: string, v: unknown) => void; disable?: (k: string) => void };
  http.disable?.('x-powered-by');
  if (config.trustProxy !== undefined) {
    const v = config.trustProxy;
    http.set?.('trust proxy', v === 'true' ? true : v === 'false' ? false : /^\d+$/.test(v) ? Number(v) : v);
  }

  app.setGlobalPrefix(API_PREFIX);
  app.use(helmet({ referrerPolicy: { policy: 'same-origin' }, frameguard: { action: 'deny' } }));
  app.use(cookieParser(config.cookie.secret));
  app.use(`/${API_PREFIX}/auth`, noStore); // sign-in, session and profile responses are never cached by browsers or proxies
  app.enableCors({
    origin: (origin: string | undefined, cb: (err: Error | null, allow?: boolean) => void) => cb(null, !origin || config.allowedOrigins.includes(origin.replace(/\/+$/, ''))),
    credentials: true,
    exposedHeaders: ['x-request-id', 'Retry-After'],
  });
  // CORS first, so that a 429 answer also carries the CORS headers and the browser can read it.
  if (config.rateLimitPerMinute > 0) app.use(`/${API_PREFIX}`, rateLimit(config.rateLimitPerMinute));
  app.useGlobalPipes(createValidationPipe());
  setupDocs(app, config);
}

function noStore(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader('Cache-Control', 'no-store');
  next();
}

/** Fixed-window request limit per client IP over the whole API (a floor under the stricter sign-in throttle). */
export function rateLimit(perMinute: number, windowMs = 60_000) {
  const hits = new Map<string, { n: number; resetAt: number }>();
  const sweep = setInterval(() => {
    const now = Date.now();
    for (const [k, v] of hits) if (v.resetAt <= now) hits.delete(k);
  }, windowMs);
  sweep.unref();
  return (req: Request, res: Response, next: NextFunction): void => {
    const now = Date.now();
    const key = req.ip ?? 'unknown';
    let e = hits.get(key);
    if (!e || e.resetAt <= now) hits.set(key, (e = { n: 0, resetAt: now + windowMs }));
    e.n += 1;
    if (e.n > perMinute) {
      const retry = Math.max(1, Math.ceil((e.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retry));
      res.status(429).json({ statusCode: 429, code: 'RATE_LIMITED', message: 'Too many requests, slow down', details: { retryAfterSeconds: retry } });
      return;
    }
    next();
  };
}

function basicAuth(user: string, password: string) {
  const safe = (a: string, b: string) => {
    const x = Buffer.from(a);
    const y = Buffer.from(b);
    return x.length === y.length && timingSafeEqual(x, y);
  };
  return (req: Request, res: Response, next: NextFunction) => {
    const h = req.headers.authorization ?? '';
    if (h.startsWith('Basic ')) {
      const [u, ...p] = Buffer.from(h.slice(6), 'base64').toString('utf8').split(':');
      if (safe(u, user) && safe(p.join(':'), password)) return next();
    }
    res.setHeader('WWW-Authenticate', 'Basic realm="Outfitted API docs"');
    res.status(401).json({ statusCode: 401, code: 'UNAUTHENTICATED', message: 'Authentication required', details: {} });
  };
}

/** Swagger at /api/docs and /api/docs-json. Production: off, or behind basic auth when configured (NFR-SEC-05). */
function setupDocs(app: INestApplication, config: AppConfig): void {
  if (config.isProduction && !config.docs.basicAuth) return;
  if (config.docs.basicAuth && config.isProduction) {
    app.use(['/api/docs', '/api/docs-json'], basicAuth(config.docs.basicAuth.user, config.docs.basicAuth.password));
  }
  const doc = new DocumentBuilder()
    .setTitle('Outfitted IMS API')
    .setDescription(
      'Office inventory management system. Sign in with POST /auth/login first; the access_token cookie is then ' + 'sent by "Try it out". State-changing requests need an allowed Origin header.',
    )
    .setVersion('0.1.0')
    .addCookieAuth('access_token')
    .build();
  SwaggerModule.setup('api/docs', app, SwaggerModule.createDocument(app, doc), { jsonDocumentUrl: 'api/docs-json' });
}
