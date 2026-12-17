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
  app.enableCors({
    origin: (origin: string | undefined, cb: (err: Error | null, allow?: boolean) => void) => cb(null, !origin || config.allowedOrigins.includes(origin.replace(/\/+$/, ''))),
    credentials: true,
    exposedHeaders: ['x-request-id', 'Retry-After'],
  });
  app.useGlobalPipes(createValidationPipe());
  setupDocs(app, config);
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
      'Office inventory management system. Sign in with POST /auth/login first; the access_token cookie is then ' +
        'sent by "Try it out". State-changing requests need an allowed Origin header.',
    )
    .setVersion('0.1.0')
    .addCookieAuth('access_token')
    .build();
  SwaggerModule.setup('api/docs', app, SwaggerModule.createDocument(app, doc), { jsonDocumentUrl: 'api/docs-json' });
}
