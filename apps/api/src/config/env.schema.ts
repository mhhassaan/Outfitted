import { join, resolve } from 'node:path';
import { z } from 'zod';

/**
 * Environment validation (SRS NFR-SEC-19, 9.2 "config/ zod env validation").
 * Secrets come from the environment or a secret store, never from the repository.
 */
const bool = z.union([z.boolean(), z.string()]).transform((v) => (typeof v === 'boolean' ? v : ['1', 'true', 'yes', 'on'].includes(v.trim().toLowerCase())));

const optionalString = z
  .string()
  .optional()
  .transform((v) => (v === undefined || v.trim() === '' ? undefined : v.trim()));

const csv = z
  .string()
  .optional()
  .transform((v) =>
    (v ?? '')
      .split(',')
      .map((s) => s.trim().replace(/\/+$/, ''))
      .filter(Boolean),
  );

const PLACEHOLDERS = new Set(['change-me', 'changeme', 'secret', 'password']);

export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production', 'demo']).default('development'),
    API_PORT: z.coerce.number().int().min(1).max(65535).default(3001),
    LOG_LEVEL: z.enum(['error', 'warn', 'log', 'debug', 'verbose']).default('log'),
    TRUST_PROXY: optionalString, // 'true', a hop count or a subnet list, passed to express "trust proxy"
    API_PUBLIC_ORIGIN: optionalString, // the API's own origin, added to the Origin allowlist outside production
    RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(0).default(600), // per client IP across the whole API, 0 = off; sign-in has its own stricter throttle
    DEMO_MODE: bool.default(false),
    SEED_MODE: z.enum(['small', 'full', 'none']).optional(),
    SCHEDULER_ENABLED: bool.default(true),
    ENABLE_DB_RESET: bool.optional(),
    BACKUP_DIR: optionalString,
    DATABASE_VOLUME_DIR: optionalString,
    DATABASE_HOST_TYPE: z.enum(['auto', 'cloud', 'own']).default('auto'),

    // Database (SRS 4.6.13). The retention jobs have their own restricted role.
    DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
    DATABASE_OWNER_URL: optionalString,
    DATABASE_RETENTION_URL: optionalString,

    // Audit chain key, held outside the database (FR-AUD-020).
    AUDIT_HMAC_KEY: z.string().min(8, 'AUDIT_HMAC_KEY must be at least 8 characters'),
    AUDIT_ANCHOR_PATH: optionalString,
    AUDIT_ARCHIVE_DIR: optionalString,

    // Tokens and cookies (NFR-SEC-03, NFR-SEC-04).
    JWT_SECRET: z.string().min(8, 'JWT_SECRET must be at least 8 characters'),
    JWT_ACCESS_TTL_SECONDS: z.coerce
      .number()
      .int()
      .positive()
      .default(15 * 60),
    JWT_REFRESH_TTL_DAYS: z.coerce.number().int().positive().default(7),
    COOKIE_SECRET: optionalString,
    COOKIE_DOMAIN: optionalString,
    COOKIE_SECURE: bool.optional(), // default: true in production and demo
    COOKIE_SAMESITE: z.enum(['lax', 'strict']).default('lax'),

    // Origin allowlist (FR-AUTH-007, NFR-SEC-05, NFR-SEC-18). CORS_ORIGIN wins over WEB_ORIGIN.
    CORS_ORIGIN: csv,
    WEB_ORIGIN: csv,
    // The address people open the web app at, written into printed QR labels (FR-AST-015). Defaults to the first allowed origin.
    PUBLIC_WEB_URL: optionalString,

    // Swagger in production is off unless basic auth credentials are set (NFR-SEC-05, 9.1.6).
    DOCS_BASIC_AUTH_USER: optionalString,
    DOCS_BASIC_AUTH_PASSWORD: optionalString,

    // Attachments (FR-MDS-018): files live on a local volume outside any served path; ATTACH_SCAN=on sends each upload to ClamAV.
    ATTACHMENT_DIR: optionalString,
    ATTACH_SCAN: bool.default(false),
    CLAMAV_HOST: optionalString,
    CLAMAV_PORT: z.coerce.number().int().min(1).max(65535).default(3310),

    // Mail (module comes later).
    MAIL_DRIVER: z.enum(['log', 'smtp']).default('log'),
    MAIL_FROM: optionalString,
    SMTP_HOST: optionalString,
    SMTP_PORT: z.coerce.number().int().min(1).max(65535).optional(),
    SMTP_USER: optionalString,
    SMTP_PASSWORD: optionalString,
    SMTP_SECURE: bool.default(false),
  })
  .superRefine((env, ctx) => {
    const prodLike = env.NODE_ENV === 'production';
    if (prodLike) {
      for (const k of ['AUDIT_HMAC_KEY', 'JWT_SECRET'] as const) {
        if (PLACEHOLDERS.has(env[k].toLowerCase()) || env[k].length < 32) {
          ctx.addIssue({ code: 'custom', path: [k], message: `${k} must be a random value of at least 32 characters in production` });
        }
      }
      if (env.CORS_ORIGIN.length + env.WEB_ORIGIN.length === 0) {
        ctx.addIssue({ code: 'custom', path: ['CORS_ORIGIN'], message: 'CORS_ORIGIN (or WEB_ORIGIN) is required in production' });
      }
      if (env.DEMO_MODE) {
        ctx.addIssue({ code: 'custom', path: ['DEMO_MODE'], message: 'DEMO_MODE cannot be on in production' });
      }
    }
    if (env.MAIL_DRIVER === 'smtp' && !env.SMTP_HOST) {
      ctx.addIssue({ code: 'custom', path: ['SMTP_HOST'], message: 'SMTP_HOST is required when MAIL_DRIVER=smtp' });
    }
    if (Boolean(env.DOCS_BASIC_AUTH_USER) !== Boolean(env.DOCS_BASIC_AUTH_PASSWORD)) {
      ctx.addIssue({ code: 'custom', path: ['DOCS_BASIC_AUTH_USER'], message: 'set both DOCS_BASIC_AUTH_USER and DOCS_BASIC_AUTH_PASSWORD or neither' });
    }
  });

export type Env = z.infer<typeof envSchema>;

export interface AppConfig {
  nodeEnv: Env['NODE_ENV'];
  isProduction: boolean;
  /** development, test or demo: the environments where seed reset, time travel and Swagger Origin are allowed. */
  isNonProduction: boolean;
  demoMode: boolean;
  schedulerEnabled: boolean;
  enableDbReset: boolean;
  backupDir: string;
  databaseVolumeDir?: string;
  /** True when BACKUP_DIR is set in the environment (the default folder is only a guess). */
  backupDirConfigured: boolean;
  /** Where the database runs: a managed cloud service or our own server. `auto` detects it from the host name. */
  databaseHostType: 'cloud' | 'own';
  port: number;
  logLevel: Env['LOG_LEVEL'];
  trustProxy: string | undefined;
  rateLimitPerMinute: number;
  apiPublicOrigin: string | undefined;
  databaseUrl: string;
  databaseOwnerUrl: string | undefined;
  databaseRetentionUrl: string | undefined;
  auditHmacKey: string;
  auditAnchorPath: string | undefined;
  auditArchiveDir: string | undefined;
  jwt: { secret: string; accessTtlSeconds: number; refreshTtlDays: number };
  cookie: { secret: string | undefined; domain: string | undefined; secure: boolean; sameSite: 'lax' | 'strict' };
  /** Configured Origin allowlist (CORS and the state-changing Origin check). */
  allowedOrigins: string[];
  /** Public address of the web app without a trailing slash, used in QR label links. */
  publicWebUrl: string;
  /** Absolute directory of the attachment volume (ATTACHMENT_DIR; default `<cwd>/storage/attachments`). */
  attachmentDir: string;
  attachScan: { enabled: boolean; host: string; port: number };
  docs: { basicAuth: { user: string; password: string } | undefined };
  mail: { driver: 'log' | 'smtp'; from: string | undefined; host: string | undefined; port: number | undefined; user: string | undefined; password: string | undefined; secure: boolean };
}

export function buildConfig(env: Env): AppConfig {
  const isProduction = env.NODE_ENV === 'production';
  const origins = env.CORS_ORIGIN.length ? env.CORS_ORIGIN : env.WEB_ORIGIN;
  return {
    nodeEnv: env.NODE_ENV,
    isProduction,
    isNonProduction: !isProduction,
    demoMode: env.DEMO_MODE,
    schedulerEnabled: env.SCHEDULER_ENABLED,
    enableDbReset: env.ENABLE_DB_RESET ?? env.NODE_ENV === 'demo',
    backupDir: resolve(env.BACKUP_DIR ?? '/backups'),
    backupDirConfigured: !!env.BACKUP_DIR,
    databaseHostType: detectHostType(env.DATABASE_HOST_TYPE, env.DATABASE_URL),
    databaseVolumeDir: env.DATABASE_VOLUME_DIR ? resolve(env.DATABASE_VOLUME_DIR) : undefined,
    port: env.API_PORT,
    logLevel: env.LOG_LEVEL,
    trustProxy: env.TRUST_PROXY,
    rateLimitPerMinute: env.NODE_ENV === 'test' ? 0 : env.RATE_LIMIT_PER_MINUTE,
    apiPublicOrigin: env.API_PUBLIC_ORIGIN?.replace(/\/+$/, ''),
    databaseUrl: env.DATABASE_URL,
    databaseOwnerUrl: env.DATABASE_OWNER_URL,
    databaseRetentionUrl: env.DATABASE_RETENTION_URL,
    auditHmacKey: env.AUDIT_HMAC_KEY,
    auditAnchorPath: env.AUDIT_ANCHOR_PATH,
    auditArchiveDir: env.AUDIT_ARCHIVE_DIR && resolve(env.AUDIT_ARCHIVE_DIR),
    jwt: { secret: env.JWT_SECRET, accessTtlSeconds: env.JWT_ACCESS_TTL_SECONDS, refreshTtlDays: env.JWT_REFRESH_TTL_DAYS },
    cookie: {
      secret: env.COOKIE_SECRET,
      domain: env.COOKIE_DOMAIN,
      secure: env.COOKIE_SECURE ?? (isProduction || env.NODE_ENV === 'demo'),
      sameSite: env.COOKIE_SAMESITE,
    },
    allowedOrigins: origins.length ? origins : ['http://localhost:3000'],
    publicWebUrl: (env.PUBLIC_WEB_URL ?? (origins.length ? origins[0] : 'http://localhost:3000')).replace(/\/+$/, ''),
    attachmentDir: resolve(env.ATTACHMENT_DIR ?? join(process.cwd(), 'storage', 'attachments')),
    attachScan: { enabled: env.ATTACH_SCAN, host: env.CLAMAV_HOST ?? 'localhost', port: env.CLAMAV_PORT },
    docs: {
      basicAuth: env.DOCS_BASIC_AUTH_USER && env.DOCS_BASIC_AUTH_PASSWORD ? { user: env.DOCS_BASIC_AUTH_USER, password: env.DOCS_BASIC_AUTH_PASSWORD } : undefined,
    },
    mail: {
      driver: env.MAIL_DRIVER,
      from: env.MAIL_FROM,
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      user: env.SMTP_USER,
      password: env.SMTP_PASSWORD,
      secure: env.SMTP_SECURE,
    },
  };
}

export function loadConfig(source: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  ${i.path.join('.') || '(env)'}: ${i.message}`);
    throw new Error(`Invalid environment:\n${lines.join('\n')}`);
  }
  return buildConfig(parsed.data);
}

const CLOUD_HOSTS =
  /(\.neon\.tech|\.supabase\.(co|com)|\.rds\.amazonaws\.com|\.database\.azure\.com|\.postgres\.database\.azure\.com|\.render\.com|\.aivencloud\.com|\.cockroachlabs\.cloud|\.planetscale\.com|\.railway\.app|\.herokuapp\.com|\.cloud\.google\.com|\.timescale\.com|\.tembo\.io)$/i;

/** DATABASE_HOST_TYPE=cloud|own wins. With `auto`, a known managed-service host name means cloud; everything else means our own server. */
export function detectHostType(setting: 'auto' | 'cloud' | 'own', databaseUrl: string): 'cloud' | 'own' {
  if (setting !== 'auto') return setting;
  try {
    return CLOUD_HOSTS.test(new URL(databaseUrl).hostname) ? 'cloud' : 'own';
  } catch {
    return 'own';
  }
}
