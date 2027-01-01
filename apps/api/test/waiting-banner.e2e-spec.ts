import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { createTestApp, insertUser, ownerClient, principalHeader } from './helpers';

describe('GET /me/waiting/banner (FR-NTF-022)', () => {
  let app: INestApplication;
  let owner: PrismaClient;
  let userId: string;

  beforeAll(async () => {
    owner = ownerClient();
    app = await createTestApp();
    userId = await insertUser(owner, 640);
  });

  afterAll(async () => {
    await app?.close();
    await owner?.$disconnect();
  });

  it('requires authentication', async () => {
    await request(app.getHttpServer()).get('/api/v1/me/waiting/banner').expect(401);
  });

  it('returns the three banner values and no waiting items', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/me/waiting/banner')
      .set('x-test-principal', principalHeader({ userId, permissions: [] }))
      .expect(200);
    expect(res.body).toEqual({ showBanner: true, escalationDays: expect.any(Number), reminderDays: expect.any(Number), overdueApprovals: 0, escalatedApprovals: 0 });
  });

  it('reads one setting once for each request and sees a change in the next request', async () => {
    const get = () =>
      request(app.getHttpServer())
        .get('/api/v1/me/waiting/banner')
        .set('x-test-principal', principalHeader({ userId, permissions: [] }));
    await owner.$executeRaw`INSERT INTO settings (key, category_id, value, value_type, "group", description) VALUES ('ntf.showBanner', NULL, 'false'::jsonb, 'boolean', 'approvals', 'test') ON CONFLICT (key) WHERE category_id IS NULL DO UPDATE SET value = 'false'::jsonb`;
    try {
      expect((await get().expect(200)).body.showBanner).toBe(false);
    } finally {
      await owner.$executeRaw`DELETE FROM settings WHERE key = 'ntf.showBanner' AND category_id IS NULL`;
    }
    expect((await get().expect(200)).body.showBanner).toBe(true);
  });
});
