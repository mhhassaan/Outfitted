import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { AuditService } from '../src/audit/audit.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { client } from './auth-helpers';
import { giveAsset, giveSeat } from './people-fixtures';
import { Person } from './rbac-helpers';
import { World, buildWorld } from './requests-helpers';

type Body = Record<string, any>;

/** The lines of the new request wizard (SCR-11): license lines and RETURN lines of assets and seats the requester holds. */
describe('request lines: licenses and returns (FR-REQ-001, FR-REQ-003)', () => {
  let w: World;
  let app: INestApplication;
  let owner: PrismaClient;

  beforeAll(async () => {
    w = await buildWorld();
    app = w.app;
    owner = w.owner;
  });
  afterAll(async () => {
    await app.get(AuditService).flushDenied();
    await app.get(PrismaService).$disconnect();
    await owner.$disconnect();
    await app.close();
  });

  const draft = (who: Person, typeKey: string, lines: Body[], extra: Body = {}) =>
    who.c.post('/requests', { requestTypeId: w.types[typeKey], reason: 'Needed for the current project work', lines, submit: false, ...extra });
  const fieldsOf = (res: { body: Body }) => ((res.body.error?.details?.fields ?? res.body.details?.fields ?? []) as { field: string; message: string }[]).map((f) => f.field);

  describe('GET /licenses/catalogue', () => {
    it('lists active licenses for every requester without costs, and needs a login', async () => {
      const res = await w.emp.c.get('/licenses/catalogue?q=claude');
      expect(res.status).toBe(200);
      const item = res.body.items.find((l: Body) => l.id === w.cat.claude.id);
      expect(item).toMatchObject({ name: 'Claude Code', hasFreeSeats: true });
      expect(JSON.stringify(item)).not.toMatch(/cost|price/i);
      expect((await w.emp.c.get('/licenses/catalogue?q=zzzz-none')).body.items).toEqual([]);
      expect((await client(app).get('/licenses/catalogue')).status).toBe(401);
    });

    it('hides archived and expired licenses and says when no seat is free', async () => {
      const lic = await owner.softwareLicense.create({
        data: { name: 'Small tool', categoryId: w.cat.licCat.id, seatsBought: 1, seatsAssigned: 1, costPerSeat: '100.00', startDate: new Date('2026-01-01') },
      });
      expect((await w.emp.c.get('/licenses/catalogue?q=Small tool')).body.items[0]).toMatchObject({ id: lic.id, hasFreeSeats: false });
      await owner.softwareLicense.update({ where: { id: lic.id }, data: { status: 'EXPIRED' } });
      expect((await w.emp.c.get('/licenses/catalogue?q=Small tool')).body.items).toEqual([]);
    });
  });

  describe('LICENSE requests', () => {
    it('takes one license per line with quantity 1 and builds the normal chain', async () => {
      const res = await draft(w.emp, 'SOFTWARE', [{ softwareLicenseId: w.cat.claude.id, quantity: 1 }], { submit: true });
      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({ kind: 'LICENSE', status: 'PENDING_APPROVAL' });
      const lines = await owner.requestLine.findMany({ where: { requestId: res.body.id } });
      expect(lines.map((l) => [l.softwareLicenseId, l.itemModelId, l.assetId])).toEqual([[w.cat.claude.id, null, null]]);
      const chain = await owner.approval.findMany({ where: { subjectId: res.body.id } });
      expect(chain.map((a) => [a.approverType, a.approverId])).toEqual([['LINE_MANAGER', w.lead.user.id]]);
    });

    it('refuses a catalogue item, a quantity above 1, two lines for one license and an expired license', async () => {
      expect((await draft(w.emp, 'SOFTWARE', [{ itemModelId: w.cat.headset.id, quantity: 1 }])).status).toBe(400);
      expect((await draft(w.emp, 'SOFTWARE', [{ softwareLicenseId: w.cat.claude.id, quantity: 2 }])).status).toBe(400);
      const dup = await draft(w.emp, 'SOFTWARE', [
        { softwareLicenseId: w.cat.claude.id, quantity: 1 },
        { softwareLicenseId: w.cat.claude.id, quantity: 1 },
      ]);
      expect(dup.status).toBe(400);
      expect(fieldsOf(dup)).toContain('lines[1]');
      const expired = await owner.softwareLicense.create({
        data: { name: 'Old suite', categoryId: w.cat.licCat.id, seatsBought: 5, costPerSeat: '100.00', startDate: new Date('2025-01-01'), status: 'EXPIRED' },
      });
      const res = await draft(w.emp, 'SOFTWARE', [{ softwareLicenseId: expired.id, quantity: 1 }]);
      expect(res.status).toBe(400);
      expect(fieldsOf(res)).toContain('lines[0].softwareLicenseId');
      expect((await draft(w.emp, 'SOFTWARE', [{ softwareLicenseId: '3f2b8f0e-0000-4000-8000-000000000000', quantity: 1 }])).status).toBe(400);
    });
  });

  describe('RETURN requests', () => {
    it('accepts an asset the requester holds and refuses one held by someone else', async () => {
      const mine = await giveAsset(owner, { tag: 'OFT-TST-91001', modelId: w.cat.laptop.id, userId: w.emp.user.id, byId: w.it.user.id });
      const theirs = await giveAsset(owner, { tag: 'OFT-TST-92002', modelId: w.cat.laptop.id, userId: w.other.user.id, byId: w.it.user.id });
      const ok = await draft(w.emp, 'RETURN', [{ assetId: mine.asset.id, quantity: 1 }]);
      expect(ok.status).toBe(201);
      expect(ok.body).toMatchObject({ kind: 'RETURN', status: 'DRAFT' });
      const bad = await draft(w.emp, 'RETURN', [{ assetId: theirs.asset.id, quantity: 1 }]);
      expect(bad.status).toBe(400);
      expect(fieldsOf(bad)).toContain('lines[0].assetId');
    });

    it('accepts a license seat the requester holds and refuses a license they hold no seat of', async () => {
      const held = await owner.softwareLicense.create({ data: { name: 'Held tool', categoryId: w.cat.licCat.id, seatsBought: 3, costPerSeat: '100.00', startDate: new Date('2026-01-01') } });
      await giveSeat(owner, held.id, w.emp.user.id, w.it.user.id);
      const ok = await draft(w.emp, 'RETURN', [{ softwareLicenseId: held.id, quantity: 1 }]);
      expect(ok.status).toBe(201);
      const lines = await owner.requestLine.findMany({ where: { requestId: ok.body.id } });
      expect(lines[0]).toMatchObject({ softwareLicenseId: held.id, assetId: null });
      const bad = await draft(w.emp, 'RETURN', [{ softwareLicenseId: w.cat.claude.id, quantity: 1 }]);
      expect(bad.status).toBe(400);
      expect(fieldsOf(bad)).toContain('lines[0].softwareLicenseId');
      // Someone else's seat does not count for the requester.
      expect(fieldsOf(await draft(w.other, 'RETURN', [{ softwareLicenseId: held.id, quantity: 1 }]))).toContain('lines[0].softwareLicenseId');
    });

    it('mixes an asset and a seat on one request, and a revoked seat no longer counts', async () => {
      const a = await giveAsset(owner, { tag: 'OFT-TST-93003', modelId: w.cat.laptop.id, userId: w.emp.user.id, byId: w.it.user.id });
      const lic = await owner.softwareLicense.create({ data: { name: 'Second tool', categoryId: w.cat.licCat.id, seatsBought: 3, costPerSeat: '100.00', startDate: new Date('2026-01-01') } });
      const seat = await giveSeat(owner, lic.id, w.emp.user.id, w.it.user.id);
      const both = await draft(w.emp, 'RETURN', [
        { assetId: a.asset.id, quantity: 1 },
        { softwareLicenseId: lic.id, quantity: 1 },
      ]);
      expect(both.status).toBe(201);
      await owner.licenseSeat.update({ where: { id: seat.id }, data: { revokedAt: new Date(), revokedById: w.it.user.id } });
      expect((await draft(w.emp, 'RETURN', [{ softwareLicenseId: lic.id, quantity: 1 }])).status).toBe(400);
    });

    it("IT logging a walk-up return names the requester's own things", async () => {
      const a = await giveAsset(owner, { tag: 'OFT-TST-94004', modelId: w.cat.laptop.id, userId: w.emp.user.id, byId: w.it.user.id });
      const res = await draft(w.it, 'RETURN', [{ assetId: a.asset.id, quantity: 1 }], { requesterId: w.emp.user.id });
      expect(res.status).toBe(201);
      expect(res.body.requester?.id ?? res.body.requesterId).toBe(w.emp.user.id);
      // The asset must be held by the requester, not by the person typing.
      expect([400, 403]).toContain((await draft(w.it, 'RETURN', [{ assetId: a.asset.id, quantity: 1 }])).status);
    });
  });
});
