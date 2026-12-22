import { buildConfig, envSchema, loadConfig } from './env.schema';

const base = {
  DATABASE_URL: 'postgresql://u:p@localhost:5432/ims',
  AUDIT_HMAC_KEY: 'test-audit-hmac-key',
  JWT_SECRET: 'test-jwt-secret',
};

describe('env validation', () => {
  it('accepts a minimal development environment and applies defaults', () => {
    const c = loadConfig({ ...base, NODE_ENV: 'development' });
    expect(c.port).toBe(3001);
    expect(c.jwt.accessTtlSeconds).toBe(900);
    expect(c.jwt.refreshTtlDays).toBe(7);
    expect(c.cookie.secure).toBe(false);
    expect(c.allowedOrigins).toEqual(['http://localhost:3000']);
    expect(c.mail.driver).toBe('log');
  });

  it('accepts the demo environment and makes cookies secure there', () => {
    const c = loadConfig({ ...base, NODE_ENV: 'demo', DEMO_MODE: 'true' });
    expect(c.nodeEnv).toBe('demo');
    expect(c.demoMode).toBe(true);
    expect(c.cookie.secure).toBe(true);
    expect(c.isProduction).toBe(false);
  });

  it('reports every missing required variable', () => {
    expect(() => loadConfig({ NODE_ENV: 'test' })).toThrow(/DATABASE_URL[\s\S]*AUDIT_HMAC_KEY[\s\S]*JWT_SECRET/);
  });

  it('rejects an unknown NODE_ENV', () => {
    expect(envSchema.safeParse({ ...base, NODE_ENV: 'staging' }).success).toBe(false);
  });

  it('uses PUBLIC_WEB_URL for QR links, else the first allowed origin, without a trailing slash', () => {
    expect(loadConfig({ ...base, PUBLIC_WEB_URL: 'https://ims.example.com/' }).publicWebUrl).toBe('https://ims.example.com');
    expect(loadConfig({ ...base, WEB_ORIGIN: 'https://web.example.com/' }).publicWebUrl).toBe('https://web.example.com');
    expect(loadConfig({ ...base, PUBLIC_WEB_URL: '', WEB_ORIGIN: 'https://a.test' }).publicWebUrl).toBe('https://a.test');
  });

  it('splits and trims the origin allowlist, CORS_ORIGIN winning over WEB_ORIGIN', () => {
    const a = loadConfig({ ...base, WEB_ORIGIN: 'http://a.test/' });
    expect(a.allowedOrigins).toEqual(['http://a.test']);
    const b = loadConfig({ ...base, WEB_ORIGIN: 'http://a.test', CORS_ORIGIN: 'https://x.test, https://y.test/' });
    expect(b.allowedOrigins).toEqual(['https://x.test', 'https://y.test']);
  });

  describe('production', () => {
    const prod = { ...base, NODE_ENV: 'production', CORS_ORIGIN: 'https://ims.example.test' };
    it('refuses placeholder or short secrets', () => {
      expect(() => loadConfig({ ...prod, AUDIT_HMAC_KEY: 'change-me', JWT_SECRET: 'x'.repeat(40) })).toThrow(/AUDIT_HMAC_KEY/);
      expect(() => loadConfig({ ...prod, AUDIT_HMAC_KEY: 'x'.repeat(40), JWT_SECRET: 'short-secret' })).toThrow(/JWT_SECRET/);
    });
    it('needs an explicit origin allowlist and no demo mode', () => {
      const ok = { ...prod, AUDIT_HMAC_KEY: 'a'.repeat(40), JWT_SECRET: 'b'.repeat(40) };
      expect(loadConfig(ok).cookie.secure).toBe(true);
      expect(() => loadConfig({ ...ok, CORS_ORIGIN: '' })).toThrow(/CORS_ORIGIN/);
      expect(() => loadConfig({ ...ok, DEMO_MODE: 'true' })).toThrow(/DEMO_MODE/);
    });
  });

  it('needs SMTP_HOST for the smtp mail driver and both docs credentials or neither', () => {
    expect(() => loadConfig({ ...base, MAIL_DRIVER: 'smtp' })).toThrow(/SMTP_HOST/);
    expect(() => loadConfig({ ...base, DOCS_BASIC_AUTH_USER: 'u' })).toThrow(/DOCS_BASIC_AUTH/);
    expect(buildConfig(envSchema.parse({ ...base, DOCS_BASIC_AUTH_USER: 'u', DOCS_BASIC_AUTH_PASSWORD: 'p' })).docs.basicAuth).toEqual({ user: 'u', password: 'p' });
  });
});
