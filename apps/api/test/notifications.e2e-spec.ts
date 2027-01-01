import { INestApplication } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import request from 'supertest';
import { AuditAction } from '../src/audit/audit-actions';
import { AuditService } from '../src/audit/audit.service';
import { createTestApp, insertUser, ORIGIN, ownerClient, principalHeader } from './helpers';

const PATH = '/api/v1/notifications';

describe('Notification inbox (FR-NTF-003, FR-NTF-020)', () => {
  let app: INestApplication;
  let owner: PrismaClient;
  let mine: string;
  let other: string;

  const as = (userId = mine) => principalHeader({ userId, permissions: [] });
  const http = () => request(app.getHttpServer());
  const list = (suffix = '') => http().get(`${PATH}${suffix}`).set('x-test-principal', as());
  const post = (suffix: string) => http().post(`${PATH}/${suffix}`).set('Origin', ORIGIN).set('x-test-principal', as());
  const dismiss = (id: string) => http().delete(`${PATH}/${id}`).set('Origin', ORIGIN).set('x-test-principal', as());
  const add = (dedupeKey: string, data: Partial<Prisma.NotificationUncheckedCreateInput> = {}) =>
    owner.notification.create({ data: { userId: mine, dedupeKey, type: 'REQUEST_DECIDED', title: 'Request decided', message: 'Your request was approved.', link: '/requests', ...data } });

  beforeAll(async () => {
    owner = ownerClient();
    app = await createTestApp();
  });

  beforeEach(async () => {
    mine = await insertUser(owner, 602);
    other = await insertUser(owner, 603);
  });

  afterAll(async () => {
    await app?.close();
    await owner?.$disconnect();
  });

  it('requires authentication for listing, counting and changing inbox items', async () => {
    await http().get(PATH).expect(401);
    await http().get(`${PATH}/unread-count`).expect(401);
    await http().post(`${PATH}/read-all`).set('Origin', ORIGIN).expect(401);
  });

  it('paginates newest first and filters by unread status, type and inclusive Karachi dates', async () => {
    const previousDay = new Date('2026-12-16T18:59:59.999Z');
    const midnight = new Date('2026-12-16T19:00:00.000Z');
    const lastMoment = new Date('2026-12-17T18:59:59.999Z');
    const nextDay = new Date('2026-12-17T19:00:00.000Z');
    const older = await add('older', { createdAt: previousDay });
    const first = await add('first', { createdAt: midnight });
    const last = await add('last', { createdAt: lastMoment, readAt: nextDay });
    const newest = await add('newest', { createdAt: nextDay, type: 'LOAN_DUE' });
    await add('hidden', { createdAt: lastMoment, dismissedAt: nextDay });
    await add('foreign', { userId: other, createdAt: lastMoment });

    const a = await list('?pageSize=2').expect(200);
    expect(a.body).toMatchObject({ total: 4, page: 1, pageSize: 2 });
    expect(a.body.items.map(({ id }: { id: string }) => id)).toEqual([newest.id, last.id]);
    const b = await list('?page=2&pageSize=2').expect(200);
    expect(b.body.items.map(({ id }: { id: string }) => id)).toEqual([first.id, older.id]);
    await list('/unread-count').expect(200, { count: 3 });

    const filtered = await list('?unread=true&type=REQUEST_DECIDED&from=2026-12-17&to=2026-12-17').expect(200);
    expect(filtered.body.total).toBe(1);
    expect(filtered.body.items[0]).toMatchObject({ id: first.id, readAt: null, link: '/requests', createdAt: midnight.toISOString() });
    expect(filtered.body.items[0]).not.toHaveProperty('dedupeKey');
    const read = await list('?filter[unread]=false&filter[type]=REQUEST_DECIDED&filter[to]=2026-12-17').expect(200);
    expect(read.body.items.map(({ id }: { id: string }) => id)).toEqual([last.id]);
    for (const suffix of ['?type=unknown', '?unread=1', '?from=2026-02-30', '?from=2026-12-18&to=2026-12-17', '?pageSize=101']) {
      const refused = await list(suffix).expect(400);
      expect(refused.body.code).toBe('INVALID_FILTER');
    }
  });

  it('applies single and bulk transitions once, preserves dismissed records, and audits changed state', async () => {
    const first = await add('first');
    const second = await add('second');
    const foreign = await add('foreign', { userId: other });
    for (const operation of ['read', 'unread']) {
      await post(`${foreign.id}/${operation}`).expect(404);
    }
    await dismiss(foreign.id).expect(404);

    const responses = await Promise.all([post(`${first.id}/read`).expect(200), post(`${first.id}/read`).expect(200)]);
    expect(responses[0].body.readAt).toEqual(expect.any(String));
    expect(responses[0].body.readAt).toEqual(responses[1].body.readAt);
    await list('/unread-count').expect(200, { count: 1 });
    const unread = await post(`${first.id}/unread`).expect(200);
    expect(unread.body.readAt).toBeNull();

    await dismiss(second.id).expect(204);
    await dismiss(second.id).expect(404);
    await post(`${second.id}/read`).expect(404);
    await post('read-all').expect(200, { updated: 1 });
    await post('read-all').expect(200, { updated: 0 });
    await list('/unread-count').expect(200, { count: 0 });
    await post('unread-all').expect(200, { updated: 1 });
    await post('unread-all').expect(200, { updated: 0 });
    await list('/unread-count').expect(200, { count: 1 });
    expect(await owner.notification.findUnique({ where: { id: foreign.id } })).toMatchObject({ readAt: null, dismissedAt: null });
    expect(await owner.notification.findUnique({ where: { id: second.id } })).toMatchObject({ readAt: null, dismissedAt: expect.any(Date) });

    const audit = await owner.auditLog.findMany({
      where: { actorId: mine, entityType: 'notification', outcome: 'SUCCESS' },
      orderBy: { sequence: 'asc' },
      select: { action: true, entityId: true, before: true, after: true },
    });
    expect(audit).toMatchObject([
      { action: AuditAction.NOTIFICATION_READ, entityId: first.id, before: { readAt: null }, after: { readAt: responses[0].body.readAt } },
      { action: AuditAction.NOTIFICATION_UNREAD, entityId: first.id, after: { readAt: null } },
      { action: AuditAction.NOTIFICATION_DISMISS, entityId: second.id, after: { dismissedAt: expect.any(String) } },
      { action: AuditAction.NOTIFICATION_READ_ALL, after: { updated: 1, readAt: expect.any(String) } },
      { action: AuditAction.NOTIFICATION_UNREAD_ALL, after: { updated: 1, readAt: null } },
    ]);
  });

  it('rolls back a notification change if the audit write fails', async () => {
    const row = await add('rollback');
    const audit = jest.spyOn(app.get(AuditService), 'record').mockRejectedValueOnce(new Error('Audit unavailable'));
    try {
      await post(`${row.id}/read`).expect(500);
      await list('/unread-count').expect(200, { count: 1 });
      expect((await owner.notification.findUniqueOrThrow({ where: { id: row.id } })).readAt).toBeNull();
    } finally {
      audit.mockRestore();
    }
  });
  describe('preferences (FR-NTF-017)', () => {
    const put = (items: unknown) => http().put(`${PATH}/preferences`).set('Origin', ORIGIN).set('x-test-principal', as()).send({ items });
    const off = (...types: string[]) => types.map((type) => ({ type, enabled: false }));
    const dbNotifications = (userId = mine) => owner.notification.findMany({ where: { userId }, select: { type: true } });
    const insertRaw = (userId: string, type: 'LICENSE_UNUSED' | 'APPROVAL_NEEDED', key: string) =>
      owner.notification.createMany({ data: [{ userId, type, dedupeKey: key, title: 'Title', message: 'Message' }], skipDuplicates: true });

    it('requires authentication', async () => {
      await http().get(`${PATH}/preferences`).expect(401);
      await http().put(`${PATH}/preferences`).set('Origin', ORIGIN).send({ items: [] }).expect(401);
    });

    it('lists optional types as enabled and critical types apart', async () => {
      const res = await http().get(`${PATH}/preferences`).set('x-test-principal', as()).expect(200);
      const types = res.body.items.map((i: { type: string }) => i.type);
      expect(types).toContain('LICENSE_UNUSED');
      expect(types).not.toContain('APPROVAL_NEEDED');
      expect(res.body.items.every((i: { enabled: boolean }) => i.enabled)).toBe(true);
      expect(res.body.criticalTypes).toContain('APPROVAL_NEEDED');
    });

    it('saves opt-outs, audits the change and skips the opted-out type but never a critical type', async () => {
      const saved = await put(off('LICENSE_UNUSED')).expect(200);
      expect(saved.body.items.find((i: { type: string }) => i.type === 'LICENSE_UNUSED').enabled).toBe(false);
      expect(saved.body.items.find((i: { type: string }) => i.type === 'LOW_STOCK').enabled).toBe(true);

      const audit = await owner.auditLog.findMany({ where: { action: AuditAction.NOTIFICATION_PREFERENCES_UPDATE, entityId: mine } });
      expect(audit).toHaveLength(1);

      expect((await insertRaw(mine, 'LICENSE_UNUSED', 'pref-1')).count).toBe(0);
      expect((await insertRaw(mine, 'APPROVAL_NEEDED', 'pref-2')).count).toBe(1);
      expect((await insertRaw(other, 'LICENSE_UNUSED', 'pref-3')).count).toBe(1);
      expect((await dbNotifications()).map((n) => n.type)).toEqual(['APPROVAL_NEEDED']);

      // Saving the same choice again writes no second audit row. An empty list changes nothing. enabled: true turns the type on again.
      await put(off('LICENSE_UNUSED')).expect(200);
      expect(await owner.auditLog.count({ where: { action: AuditAction.NOTIFICATION_PREFERENCES_UPDATE, entityId: mine } })).toBe(1);
      await put([]).expect(200);
      expect((await insertRaw(mine, 'LICENSE_UNUSED', 'pref-3b')).count).toBe(0);
      await put([{ type: 'LICENSE_UNUSED', enabled: true }]).expect(200);
      expect((await insertRaw(mine, 'LICENSE_UNUSED', 'pref-4')).count).toBe(1);
    });

    it('refuses a critical or unknown type and a list that is not an array', async () => {
      await put(off('APPROVAL_NEEDED')).expect(400);
      await put(off('NOT_A_TYPE')).expect(400);
      await put([{ type: 'LICENSE_UNUSED' }]).expect(400);
      await put('LICENSE_UNUSED').expect(400);
    });
  });
});
