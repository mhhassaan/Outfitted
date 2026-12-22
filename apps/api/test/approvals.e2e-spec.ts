import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { AuditService } from '../src/audit/audit.service';
import { PeopleJobs } from '../src/jobs/people-jobs';
import { PrismaService } from '../src/prisma/prisma.service';
import { dayKey } from '../src/stock/stock-math';
import { World, buildWorld } from './requests-helpers';
import { Person, auditActions } from './rbac-helpers';

type Body = Record<string, any>;

describe('approvals: chain, delegation, escalation, executive decision, override, cancel (integration)', () => {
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

  const flush = () => app.get(AuditService).flushDenied();
  const line = (modelId: string, quantity = 1) => ({ itemModelId: modelId, quantity });
  const raise = async (who: Person, body: Body = {}): Promise<Body> => {
    const res = await who.c.post('/requests', {
      requestTypeId: w.types.NEW_ITEM,
      reason: 'Needed for the current project work',
      lines: [line(w.cat.headset.id)],
      submit: true,
      ...body,
    });
    expect(res.status).toBe(201);
    return res.body;
  };
  const stepOf = async (requestId: string, order: number) => owner.approval.findFirstOrThrow({ where: { subjectId: requestId, stepOrder: order }, orderBy: { attempt: 'desc' } });
  /** Replaces the rules of one request type by a rule with the given steps; returns a function to switch it off. */
  const ruleFor = async (
    typeKey: string,
    steps: { approverType: 'LINE_MANAGER' | 'DEPT_HEAD' | 'POSITION' | 'USER'; positionKey?: 'CEO' | 'CTO' | 'FINANCE_HEAD'; userId?: string }[],
    extra: Body = {},
  ) => {
    const rule = await owner.approvalRule.create({
      data: {
        name: `Rule ${typeKey} ${Date.now()}`,
        subject: 'REQUEST',
        requestTypeId: w.types[typeKey],
        priority: 500,
        ...extra,
        approvalRuleStepsByRule: { create: steps.map((s, i) => ({ stepOrder: i + 1, ...s })) },
      },
    });
    return async () => {
      await owner.approvalRule.update({ where: { id: rule.id }, data: { active: false } });
    };
  };

  it('skips the requester as approver, and routes the CEO to the Finance head', async () => {
    const off = await ruleFor('CONSUMABLE', [{ approverType: 'LINE_MANAGER' }, { approverType: 'POSITION', positionKey: 'CEO' }]);
    // The CTO is the requester: the line manager step falls to the CTO's own manager (none), so the fallback applies; the CEO step stays.
    const req = await raise(w.lead, { requestTypeId: w.types.CONSUMABLE });
    const rows = await owner.approval.findMany({ where: { subjectId: req.id }, orderBy: { stepOrder: 'asc' } });
    expect(rows.map((r) => r.approverId)).toContain(w.ceo.user.id);
    expect(rows.every((r) => r.approverId !== w.lead.user.id || r.status === 'SKIPPED')).toBe(true);
    await off();

    // CEO as requester: every step that would be the CEO is skipped and the Finance head decides.
    const ceoReq = await raise(w.ceo);
    const ceoRows = await owner.approval.findMany({ where: { subjectId: ceoReq.id }, orderBy: [{ stepOrder: 'asc' }, { attempt: 'asc' }] });
    expect(ceoRows.some((r) => r.approverId === w.fin.user.id && r.status === 'PENDING')).toBe(true);
    expect(ceoRows.some((r) => r.approverId === w.ceo.user.id && r.status !== 'SKIPPED')).toBe(false);
    const pending = ceoRows.find((r) => r.status === 'PENDING')!;
    const own = await w.ceo.c.post(`/approvals/${pending.id}/approve`, {});
    expect(own.status).toBe(403);
    expect(own.body.code).toBe('SELF_APPROVAL');
  });

  it('uses the fallback approver when the requester has no manager', async () => {
    const req = await raise(w.cto);
    const rows = await owner.approval.findMany({ where: { subjectId: req.id } });
    expect(rows.filter((r) => r.status === 'PENDING')).toHaveLength(1);
    expect(rows.find((r) => r.status === 'PENDING')!.approverId).toBe(w.fin.user.id);
    expect(rows.find((r) => r.status === 'PENDING')!.comment).toMatch(/^Fallback approver/);
    const detail = await w.cto.c.get(`/requests/${req.id}`);
    expect(detail.status).toBe(200);
  });

  it('walks a three step chain and keeps the saved chain when the rule is edited after submit', async () => {
    const off = await ruleFor('CONSUMABLE', [{ approverType: 'LINE_MANAGER' }, { approverType: 'POSITION', positionKey: 'CTO' }, { approverType: 'POSITION', positionKey: 'FINANCE_HEAD' }]);
    const req = await raise(w.emp, { requestTypeId: w.types.CONSUMABLE });
    expect(req.approvals.map((a: Body) => a.stepOrder)).toEqual([1, 2, 3]);
    await off();
    // add a step to the stored rule after submit: the chain of this request does not change
    const rule = await owner.approvalRule.findFirstOrThrow({ where: { requestTypeId: w.types.CONSUMABLE } });
    await owner.approvalRuleStep.create({ data: { ruleId: rule.id, stepOrder: 4, approverType: 'POSITION', positionKey: 'CEO' } });
    expect(await owner.approval.count({ where: { subjectId: req.id } })).toBe(3);

    const first = await w.lead.c.post(`/approvals/${req.approvals[0].id}/approve`, {});
    expect(first.status).toBe(200);
    expect(first.body.subject.status).toBe('PENDING_APPROVAL');
    expect((await owner.request.findUniqueOrThrow({ where: { id: req.id } })).currentStep).toBe(2);
    // step 3 cannot be decided before step 2
    expect((await w.fin.c.post(`/approvals/${req.approvals[2].id}/approve`, {})).status).toBeGreaterThanOrEqual(400);
    expect((await w.cto.c.post(`/approvals/${req.approvals[1].id}/approve`, {})).status).toBe(200);
    const last = await w.fin.c.post(`/approvals/${req.approvals[2].id}/approve`, {});
    expect(last.status).toBe(200);
    expect(last.body.subject.status).toBe('APPROVED');
    expect(await owner.approval.count({ where: { subjectId: req.id } })).toBe(3);
  });

  describe('delegation', () => {
    const day = (offset: number, hour = 12) => {
      const date = dayKey(new Date(Date.now() + offset * 86400000));
      return `${date}T${String(hour).padStart(2, '0')}:00:00+05:00`;
    };

    it('validates, lets the delegate decide on behalf, and ends', async () => {
      const bad = await w.lead.c.post('/delegations', { delegateId: w.lead.user.id, startsAt: day(0), endsAt: day(2) });
      expect(bad.status).toBe(400);
      const backwards = await w.lead.c.post('/delegations', { delegateId: w.other.user.id, startsAt: day(3), endsAt: day(1) });
      expect(backwards.status).toBe(400);
      const created = await w.lead.c.post('/delegations', { delegateId: w.cto.user.id, startsAt: day(0, 0), endsAt: day(2), reason: 'Away on leave for two days' });
      expect(created.status).toBe(201);
      const overlap = await w.lead.c.post('/delegations', { delegateId: w.hr.user.id, startsAt: day(1), endsAt: day(2), reason: 'Overlapping window test' });
      expect(overlap.status).toBe(409);
      const mine = await w.lead.c.get('/delegations');
      expect(mine.status).toBe(200);

      const req = await raise(w.emp);
      const approvalId = req.approvals[0].id as string;
      expect((await w.hr.c.post(`/approvals/${approvalId}/approve`, {})).status).toBe(403);
      const done = await w.cto.c.post(`/approvals/${approvalId}/approve`, { comment: 'Covering for the lead' });
      expect(done.status).toBe(200);
      const row = await owner.approval.findUniqueOrThrow({ where: { id: approvalId } });
      expect(row).toMatchObject({ status: 'APPROVED', decidedById: w.cto.user.id, delegationId: created.body.id });
      const audit = await owner.auditLog.findFirstOrThrow({ where: { entityId: approvalId, action: 'approval.approve' } });
      expect(audit.onBehalfOfId).toBe(w.lead.user.id);

      const ended = await w.lead.c.del(`/delegations/${created.body.id}?reason=Back%20from%20leave%20today`);
      expect(ended.status).toBe(204);
      const req2 = await raise(w.emp);
      expect((await w.cto.c.post(`/approvals/${req2.approvals[0].id}/approve`, {})).status).toBe(403);
    });

    it('shows the Approvals menu to a delegate without requests.approve while the delegation lasts (FR-REQ-047)', async () => {
      const menuKeys = async () => ((await w.other.c.get('/auth/me')).body.menu as { key: string }[]).map((m) => m.key);
      expect(await menuKeys()).not.toContain('approvals');
      const created = await w.lead.c.post('/delegations', { delegateId: w.other.user.id, startsAt: day(0, 0), endsAt: day(2), reason: 'Menu access test for a delegate' });
      expect(created.status).toBe(201);
      expect(await menuKeys()).toContain('approvals');
      expect((await w.other.c.get('/approvals')).status).toBe(200);
      expect((await w.lead.c.del(`/delegations/${created.body.id}?reason=Menu%20access%20test%20finished`)).status).toBe(204);
      expect(await menuKeys()).not.toContain('approvals');
    });

    it('delegates a single step with POST /approvals/:id/delegate', async () => {
      const req = await raise(w.emp);
      const approvalId = req.approvals[0].id as string;
      const res = await w.lead.c.post(`/approvals/${approvalId}/delegate`, { delegateId: w.fin.user.id });
      expect(res.status).toBeLessThan(300);
      const ok = await w.fin.c.post(`/approvals/${approvalId}/approve`, {});
      expect(ok.status).toBe(200);
      await w.lead.c.del(`/delegations/${(await owner.delegation.findFirstOrThrow({ where: { delegateId: w.fin.user.id } })).id}?reason=Single%20step%20handled`);
    });

    it('notifies both users when a future delegation opens and does not revoke it when the window ends', async () => {
      const created = await w.lead.c.post('/delegations', { delegateId: w.cto.user.id, startsAt: day(1), endsAt: day(3) });
      expect(created.status).toBe(201);
      const id = created.body.id as string;
      const notices = () => owner.notification.findMany({ where: { type: 'DELEGATION_STARTED', entityId: id } });
      const jobs = app.get(PeopleJobs);
      expect(await notices()).toHaveLength(0);
      for (const offset of [1, 1, 3]) {
        expect((await jobs.run('delegation-window', { trigger: 'SCHEDULE', asOf: day(offset).slice(0, 10) })).status).toBe('SUCCESS');
      }
      expect((await notices()).map((n) => n.userId).sort()).toEqual([w.lead.user.id, w.cto.user.id].sort());
      expect((await owner.delegation.findUniqueOrThrow({ where: { id } })).revokedAt).toBeNull();
    });
  });

  describe('reminders and escalation', () => {
    const addDays = (n: number) => dayKey(new Date(Date.now() + n * 86400000));

    it('reminds, then escalates, with a replacement row, supersede both ways, and is idempotent', async () => {
      const req = await raise(w.emp);
      const first = req.approvals[0].id as string;
      // far enough ahead for four working days whatever the weekday
      const asOf = addDays(7);
      expect((await w.emp.c.post('/jobs/approval-reminders/run', { asOf })).status).toBe(403);
      const run = await w.sa.c.post('/jobs/approval-reminders/run', { asOf });
      expect(run.status).toBeLessThan(300);
      expect(run.body.escalated).toBeGreaterThanOrEqual(1);
      const rows = await owner.approval.findMany({ where: { subjectId: req.id }, orderBy: { attempt: 'asc' } });
      expect(rows.map((r) => r.status)).toEqual(['ESCALATED', 'PENDING']);
      expect(rows[1]).toMatchObject({ stepOrder: 1, attempt: 2, escalatedFromId: first });
      expect(rows[1].approverId).not.toBe(w.lead.user.id);
      expect(await owner.notification.count({ where: { userId: rows[1].approverId, type: 'ESCALATION' } })).toBeGreaterThanOrEqual(1);

      // idempotent: a second run does nothing for this request
      const again = await w.sa.c.post('/jobs/approval-reminders/run', { asOf });
      expect(again.body.escalated).toBe(0);
      expect(await owner.approval.count({ where: { subjectId: req.id } })).toBe(2);
      expect(await owner.jobRun.count({ where: { jobName: 'approval-reminders' } })).toBeGreaterThanOrEqual(2);

      // the original approver can still decide the escalated step; the replacement is then superseded
      const done = await w.lead.c.post(`/approvals/${first}/approve`, {});
      expect(done.status).toBeLessThan(300);
      const after = await owner.approval.findMany({ where: { subjectId: req.id }, orderBy: { attempt: 'asc' } });
      expect(after.map((r) => r.status)).toEqual(['APPROVED', 'SKIPPED']);
      expect((await w.cto.c.post(`/approvals/${rows[1].id}/approve`, {})).status).toBe(409);
    });

    it('lets the escalation target decide and supersedes the original', async () => {
      const req = await raise(w.emp);
      await w.sa.c.post('/jobs/approval-reminders/run', { asOf: addDays(7) });
      const rows = await owner.approval.findMany({ where: { subjectId: req.id }, orderBy: { attempt: 'asc' } });
      const replacement = rows.find((r) => r.attempt === 2)!;
      const target = [w.cto, w.fin, w.ceo].find((p) => p.user.id === replacement.approverId)!;
      const done = await target.c.post(`/approvals/${replacement.id}/approve`, {});
      expect(done.status).toBe(200);
      expect(done.body.subject.status).toBe('APPROVED');
      expect((await w.lead.c.post(`/approvals/${rows[0].id}/approve`, {})).status).toBe(409);
    });
  });

  describe('executive decision', () => {
    it('lets a holder of approvals.decide.any decide a step that is not theirs, flagged as executive', async () => {
      const req = await raise(w.emp);
      const approvalId = req.approvals[0].id as string;
      const done = await w.ceo.c.post(`/approvals/${approvalId}/approve`, { comment: 'Executive decision on the request' });
      expect(done.status).toBe(200);
      const row = await owner.approval.findUniqueOrThrow({ where: { id: approvalId } });
      expect(row).toMatchObject({ status: 'APPROVED', decidedById: w.ceo.user.id, isExecutiveDecision: true });
      expect(await auditActions(owner, approvalId)).toContain('approval.approve.executive');
    });

    it('records an executive rejection', async () => {
      const req = await raise(w.emp);
      const rejected = await w.ceo.c.post(`/approvals/${req.approvals[0].id}/reject`, { comment: 'Rejected from the executive floor' });
      expect(rejected.status).toBe(200);
      expect(rejected.body.subject.status).toBe('REJECTED');
    });
  });

  describe('override', () => {
    it('approves ahead, skipping later steps, with reason, and refuses the wrong callers', async () => {
      const off = await ruleFor('CONSUMABLE', [{ approverType: 'LINE_MANAGER' }, { approverType: 'POSITION', positionKey: 'CTO' }, { approverType: 'POSITION', positionKey: 'FINANCE_HEAD' }]);
      const req = await raise(w.emp, { requestTypeId: w.types.CONSUMABLE });
      await off();
      const [s1, s2, s3] = req.approvals as Body[];

      expect((await w.ceo.c.post(`/approvals/${s1.id}/override`, { reason: 'short' })).status).toBe(400);
      expect((await w.sa.c.post(`/approvals/${s1.id}/override`, { reason: 'System admin must not be able to' })).status).toBe(403);
      expect((await w.lead.c.post(`/approvals/${s1.id}/override`, { reason: 'Team lead has no override right' })).status).toBe(403);
      // not the current step
      expect((await w.ceo.c.post(`/approvals/${s3.id}/override`, { reason: 'Skipping to the last step is wrong' })).status).toBe(409);

      const done = await w.ceo.c.post(`/approvals/${s1.id}/override`, { reason: 'Urgent client delivery, approved by the CEO' });
      expect(done.status).toBe(200);
      expect(done.body.status).toBe('APPROVED');
      const rows = await owner.approval.findMany({ where: { subjectId: req.id }, orderBy: [{ stepOrder: 'asc' }] });
      expect(rows.filter((r) => r.isOverride)).toHaveLength(1);
      expect(rows.find((r) => r.id === s2.id)!.status).toBe('SKIPPED_BY_OVERRIDE');
      expect(rows.find((r) => r.id === s3.id)!.status).toBe('SKIPPED_BY_OVERRIDE');
      expect(await owner.notification.count({ where: { userId: w.emp.user.id, type: 'APPROVAL_OVERRIDDEN' } })).toBeGreaterThanOrEqual(1);
      expect(await owner.auditLog.count({ where: { action: 'approval.override', entityId: rows.find((r) => r.isOverride)!.id } })).toBe(1);

      // wrong state: the subject is no longer pending
      expect((await w.ceo.c.post(`/approvals/${s2.id}/override`, { reason: 'Second override on an approved request' })).status).toBe(409);
      await flush();
      expect(await owner.auditLog.count({ where: { action: 'approval.override.denied' } })).toBeGreaterThanOrEqual(2);
    });

    it('refuses an override by the requester', async () => {
      const req = await raise(w.ceo);
      const pending = (await owner.approval.findMany({ where: { subjectId: req.id, status: 'PENDING' } }))[0];
      const res = await w.ceo.c.post(`/approvals/${pending.id}/override`, { reason: 'The requester cannot override own' });
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('SELF_APPROVAL');
      await flush();
      expect(await owner.auditLog.count({ where: { entityId: pending.id, action: 'approval.override.denied' } })).toBe(1);
    });
  });

  describe('cancel rules', () => {
    it('lets the requester cancel at DRAFT, PENDING and APPROVED but not once in fulfilment', async () => {
      const draft = await raise(w.emp, { submit: false });
      expect((await w.emp.c.post(`/requests/${draft.id}/cancel`, {})).status).toBe(200);

      const pending = await raise(w.emp);
      const c = await w.emp.c.post(`/requests/${pending.id}/cancel`, {});
      expect(c.status).toBe(200);
      expect(c.body.status).toBe('CANCELLED');
      expect((await stepOf(pending.id, 1)).status).not.toBe('PENDING');
      // a decision on a cancelled request is refused
      expect((await w.lead.c.post(`/approvals/${pending.approvals[0].id}/approve`, {})).status).toBe(409);
      // final state: cancelling again is a 409
      expect((await w.emp.c.post(`/requests/${pending.id}/cancel`, {})).status).toBe(409);

      const approved = await raise(w.emp);
      await w.lead.c.post(`/approvals/${approved.approvals[0].id}/approve`, {});
      expect((await w.emp.c.post(`/requests/${approved.id}/cancel`, {})).status).toBe(200);

      const inFulfil = await raise(w.emp, { lines: [line(w.cat.headset.id), line(w.cat.headset.id)] });
      await w.lead.c.post(`/approvals/${inFulfil.approvals[0].id}/approve`, {});
      const asset = await owner.asset.create({ data: { tag: 'OFT-TST-90001', itemModelId: w.cat.headset.id, status: 'IN_STOCK', serial: 'SN-CANCEL-1' } });
      const part = await w.it.c.post(`/requests/${inFulfil.id}/fulfil`, { lines: [{ lineId: inFulfil.lines[0].id, assetId: asset.id }] });
      expect(part.status).toBe(200);
      expect(part.body.status).toBe('IN_FULFILMENT');
      const refused = await w.emp.c.post(`/requests/${inFulfil.id}/cancel`, {});
      expect(refused.status).toBe(409);
      expect(refused.body.code).toBe('INVALID_TRANSITION');
    });

    it('needs a reason from a fulfiller who cancels', async () => {
      const req = await raise(w.emp);
      await w.lead.c.post(`/approvals/${req.approvals[0].id}/approve`, {});
      expect((await w.it.c.post(`/requests/${req.id}/cancel`, {})).status).toBe(400);
      expect((await w.it.c.post(`/requests/${req.id}/cancel`, { reason: 'short' })).status).toBe(400);
      const ok = await w.it.c.post(`/requests/${req.id}/cancel`, { reason: 'Item discontinued by the vendor' });
      expect(ok.status).toBe(200);
      expect((await w.other.c.post(`/requests/${req.id}/cancel`, {})).status).toBe(404);
    });

    it('resolves an approve against a cancel without a deadlock', async () => {
      const req = await raise(w.emp);
      const [a, b] = await Promise.all([w.lead.c.post(`/approvals/${req.approvals[0].id}/approve`, {}), w.emp.c.post(`/requests/${req.id}/cancel`, {})]);
      expect([200, 409]).toContain(a.status);
      expect([200, 409]).toContain(b.status);
      expect(a.status === 200 || b.status === 200).toBe(true);
      const state = await owner.request.findUniqueOrThrow({ where: { id: req.id } });
      expect(['APPROVED', 'CANCELLED']).toContain(state.status);
    });
  });

  describe('scope and denials', () => {
    it('hides other requests with 404 and lets approvers read what they approve (FR-REQ-046)', async () => {
      const req = await raise(w.emp);
      expect((await w.other.c.get(`/requests/${req.id}`)).status).toBe(404);
      expect((await w.emp.c.get(`/requests/${req.id}`)).status).toBe(200);
      expect((await w.lead.c.get(`/requests/${req.id}`)).status).toBe(200);
      const detail = await w.lead.c.get(`/approvals/${req.approvals[0].id}`);
      expect(detail.status).toBe(200);
      expect((await w.other.c.get(`/approvals/${req.approvals[0].id}`)).status).toBe(404);
      const list = await w.other.c.get('/requests');
      expect(list.body.items.map((i: Body) => i.id)).not.toContain(req.id);
    });

    it('audits a denied on-behalf request', async () => {
      const res = await w.other.c.post('/requests', {
        requestTypeId: w.types.NEW_ITEM,
        reason: 'Raised for somebody else without right',
        lines: [line(w.cat.headset.id)],
        requesterId: w.emp.user.id,
      });
      expect([400, 403]).toContain(res.status);
      await flush();
      if (res.status === 403) expect(await owner.auditLog.count({ where: { action: { in: ['request.create.denied', 'access.denied'] } } })).toBeGreaterThanOrEqual(1);
    });

    it('lets IT raise a walk-up request on behalf of an employee', async () => {
      const res = await w.it.c.post('/requests', {
        requestTypeId: w.types.NEW_ITEM,
        reason: 'Walk-up request taken at the IT desk',
        lines: [line(w.cat.headset.id)],
        requesterId: w.emp.user.id,
        submit: true,
      });
      expect(res.status).toBe(201);
      expect(res.body.requester.id).toBe(w.emp.user.id);
      expect(res.body.createdBy?.id ?? res.body.createdById).toBe(w.it.user.id);
    });
  });

  describe('urgent requests', () => {
    it('needs a reason', async () => {
      const res = await w.emp.c.post('/requests', { requestTypeId: w.types.NEW_ITEM, reason: 'Needed for the current project work', lines: [line(w.cat.headset.id)], urgent: true });
      expect(res.status).toBe(400);
    });

    it('fulfils under the limit before approval and completes on approval; over the limit is refused', async () => {
      const req = await raise(w.emp, { urgent: true, urgentReason: 'Client call starts tomorrow morning' });
      expect(await owner.notification.count({ where: { userId: w.lead.user.id, type: 'URGENT_REQUEST' } })).toBeGreaterThanOrEqual(1);
      const asset = await owner.asset.create({ data: { tag: 'OFT-TST-90002', itemModelId: w.cat.headset.id, status: 'IN_STOCK', serial: 'SN-URG-1' } });
      const lineId = req.lines[0].id as string;
      // not urgent-flagged path: without the flag the request is not fully approved
      const plain = await raise(w.emp);
      const asset2 = await owner.asset.create({ data: { tag: 'OFT-TST-90003', itemModelId: w.cat.headset.id, status: 'IN_STOCK', serial: 'SN-URG-2' } });
      const refusedPlain = await w.it.c.post(`/requests/${plain.id}/fulfil`, { lines: [{ lineId: plain.lines[0].id, assetId: asset2.id }], urgentBeforeApproval: true });
      expect(refusedPlain.status).toBe(409);
      expect(refusedPlain.body.code).toBe('NOT_FULLY_APPROVED');

      const early = await w.it.c.post(`/requests/${req.id}/fulfil`, { lines: [{ lineId, assetId: asset.id }], urgentBeforeApproval: true });
      expect(early.status).toBe(200);
      expect(early.body.status).toBe('IN_FULFILMENT');
      expect(early.body.fulfilledBeforeApproval).toBe(true);
      const approved = await w.lead.c.post(`/approvals/${req.approvals[0].id}/approve`, {});
      expect(approved.status).toBe(200);
      expect((await owner.request.findUniqueOrThrow({ where: { id: req.id } })).status).toBe('COMPLETED');

      const big = await raise(w.emp, { lines: [line(w.cat.monitor.id)], urgent: true, urgentReason: 'Presentation needs a second screen' });
      const over = await w.it.c.post(`/requests/${big.id}/fulfil`, { lines: [{ lineId: big.lines[0].id, assetId: asset2.id }], urgentBeforeApproval: true });
      expect(over.status).toBe(403);
      expect(JSON.stringify(over.body)).toMatch(/50000|limit/i);
    });

    it('rejects after an early fulfilment and keeps the flag', async () => {
      const req = await raise(w.emp, { urgent: true, urgentReason: 'Client call starts tomorrow morning' });
      const asset = await owner.asset.create({ data: { tag: 'OFT-TST-90004', itemModelId: w.cat.headset.id, status: 'IN_STOCK', serial: 'SN-URG-3' } });
      await w.it.c.post(`/requests/${req.id}/fulfil`, { lines: [{ lineId: req.lines[0].id, assetId: asset.id }], urgentBeforeApproval: true });
      const rejected = await w.lead.c.post(`/approvals/${req.approvals[0].id}/reject`, { comment: 'Not justified at all, return it' });
      expect(rejected.status).toBe(200);
      const state = await owner.request.findUniqueOrThrow({ where: { id: req.id } });
      expect(state).toMatchObject({ status: 'REJECTED', fulfilledBeforeApproval: true });
    });
  });

  describe('inbox history and list context', () => {
    it('shows the steps a user decided under filter[decided] and who a pending request waits on', async () => {
      const req = await raise(w.emp, { lines: [line(w.cat.monitor.id)] });
      const list = await w.emp.c.get('/requests?pageSize=100');
      expect(list.body.items.find((r: any) => r.id === req.id).currentApprover.id).toBe(w.lead.user.id);
      expect((await w.lead.c.post(`/approvals/${req.approvals[0].id}/approve`, {})).status).toBe(200);
      const done = await w.lead.c.get('/approvals?filter[decided]=true');
      expect(done.status).toBe(200);
      expect(done.body.items.map((a: any) => a.id)).toContain(req.approvals[0].id);
      const waiting = await w.lead.c.get('/approvals?filter[mine]=true&filter[status]=PENDING,ESCALATED');
      expect(waiting.status).toBe(200);
      expect(waiting.body.items.map((a: any) => a.id)).not.toContain(req.approvals[0].id);
    });
  });

  describe('costs and fulfilment ports', () => {
    it('lets IT correct a line cost with an audit row and refuses the requester', async () => {
      const req = await raise(w.emp, { lines: [line(w.cat.monitor.id)] });
      const lineId = req.lines[0].id as string;
      expect((await w.emp.c.patch(`/requests/${req.id}/lines/${lineId}/cost`, { estimatedUnitCost: '1.00', reason: 'I would like it cheaper' })).status).toBe(403);
      const res = await w.it.c.patch(`/requests/${req.id}/lines/${lineId}/cost`, { estimatedUnitCost: '55000.00', reason: 'Vendor quote received today' });
      expect(res.status).toBe(200);
      expect(await auditActions(owner, req.id)).toContain('request.estimate.update');
    });

    it('issues a consumable line from stock when fulfilled and refuses when the store cannot cover it', async () => {
      const cat = await owner.category.create({ data: { name: 'Stationery (test)', kind: 'CONSUMABLE' } });
      const pens = await owner.itemModel.create({ data: { categoryId: cat.id, name: 'Gel pens', unit: 'box', isSerialised: false, defaultUnitCost: '120' } });
      const req = await raise(w.emp, { requestTypeId: w.types.CONSUMABLE, lines: [line(pens.id, 2)] });
      await w.lead.c.post(`/approvals/${req.approvals[0].id}/approve`, {});
      const loc = await owner.stockLocation.create({ data: { name: 'Main store', kind: 'STORE' } });
      const short = await w.store.c.post(`/requests/${req.id}/fulfil`, { lines: [{ lineId: req.lines[0].id, quantity: 2, stockLocationId: loc.id }] });
      expect(short.status).toBe(409);
      expect(short.body.code).toBe('INSUFFICIENT_STOCK');
      await owner.stockLevel.create({ data: { itemModelId: pens.id, stockLocationId: loc.id, quantity: 5 } });
      const ok = await w.store.c.post(`/requests/${req.id}/fulfil`, { lines: [{ lineId: req.lines[0].id, quantity: 2, stockLocationId: loc.id }] });
      expect(ok.status).toBe(200);
      expect(ok.body.status).toBe('COMPLETED');
      const lvl = await owner.stockLevel.findFirstOrThrow({ where: { itemModelId: pens.id, stockLocationId: loc.id } });
      expect(Number(lvl.quantity)).toBe(3);
      expect(await owner.stockMovement.count({ where: { requestId: req.id, type: 'ISSUE' } })).toBe(1);
    });
  });

  it('comments are stored and audited', async () => {
    const req = await raise(w.emp);
    const res = await w.lead.c.post(`/requests/${req.id}/comments`, { body: 'Please attach the quote for this item' });
    expect(res.status).toBe(201);
    const list = await w.emp.c.get(`/requests/${req.id}/comments`);
    expect(list.status).toBe(200);
    expect(await owner.auditLog.count({ where: { entityId: res.body.id, action: 'request.comment' } })).toBe(1);
  });
});
