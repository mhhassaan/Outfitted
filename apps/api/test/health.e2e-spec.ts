import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createTestApp, resetDatabase } from './helpers';

describe('health and docs (e2e)', () => {
  let app: INestApplication;
  beforeAll(async () => {
    resetDatabase();
    app = await createTestApp();
  });
  afterAll(() => app.close());

  it('GET /api/v1/health is public liveness', async () => {
    const r = await request(app.getHttpServer()).get('/api/v1/health').expect(200);
    expect(r.body).toMatchObject({ status: 'ok', service: 'outfitted-api' });
    expect(r.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('GET /api/v1/health/ready checks database, migrations and the audit chain head', async () => {
    const r = await request(app.getHttpServer()).get('/api/v1/health/ready').expect(200);
    expect(r.body.status).toBe('ok');
    expect(r.body.checks.database.ok).toBe(true);
    expect(r.body.checks.migrations.ok).toBe(true);
    expect(r.body.checks.auditChain).toMatchObject({ ok: true, headSequence: '0' });
  });

  it('sends helmet headers and no x-powered-by', async () => {
    const r = await request(app.getHttpServer()).get('/api/v1/health');
    expect(r.headers['x-content-type-options']).toBe('nosniff');
    expect(r.headers['x-frame-options']).toBe('DENY');
    expect(r.headers['referrer-policy']).toBe('same-origin');
    expect(r.headers['x-powered-by']).toBeUndefined();
  });

  it('echoes a valid incoming x-request-id and replaces a bad one', async () => {
    const good = await request(app.getHttpServer()).get('/api/v1/health').set('x-request-id', 'client-req-0001');
    expect(good.headers['x-request-id']).toBe('client-req-0001');
    const bad = await request(app.getHttpServer()).get('/api/v1/health').set('x-request-id', 'bad id with spaces!');
    expect(bad.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('serves Swagger at /api/docs and /api/docs-json with cookie auth outside production', async () => {
    await request(app.getHttpServer()).get('/api/docs').expect(200);
    const doc = await request(app.getHttpServer()).get('/api/docs-json').expect(200);
    expect(doc.body.components.securitySchemes.cookie).toMatchObject({ type: 'apiKey', in: 'cookie', name: 'access_token' });
    expect(Object.keys(doc.body.paths)).toEqual(expect.arrayContaining(['/api/v1/health', '/api/v1/health/ready', '/api/v1/audit/logs', '/api/v1/audit/verify', '/api/v1/settings/{key}']));
  });
});

describe('production docs and readiness failure (e2e)', () => {
  const prod = {
    NODE_ENV: 'production',
    CORS_ORIGIN: 'https://ims.example.test',
    AUDIT_HMAC_KEY: 'a'.repeat(40),
    JWT_SECRET: 'b'.repeat(40),
  };

  it('disables Swagger in production', async () => {
    const app = await createTestApp(prod);
    try {
      await request(app.getHttpServer()).get('/api/docs').expect(404);
      await request(app.getHttpServer()).get('/api/docs-json').expect(404);
    } finally {
      await app.close();
    }
  });

  it('protects Swagger with basic auth in production when credentials are configured', async () => {
    const app = await createTestApp({ ...prod, DOCS_BASIC_AUTH_USER: 'docs', DOCS_BASIC_AUTH_PASSWORD: 'secret-pass' });
    try {
      await request(app.getHttpServer()).get('/api/docs-json').expect(401);
      await request(app.getHttpServer()).get('/api/docs-json').auth('docs', 'wrong').expect(401);
      await request(app.getHttpServer()).get('/api/docs-json').auth('docs', 'secret-pass').expect(200);
    } finally {
      await app.close();
    }
  });
});
