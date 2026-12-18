import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { AuditService } from '../src/audit/audit.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { Person, auditActions } from './rbac-helpers';
import { World, buildWorld, setSetting } from './requests-helpers';

type Body = Record<string, any>;

describe('approval rules builder: list, propose, confirm, simulate (SCR-66, FR-AUD-026)', () => {
  let w: World;
  let app: INestApplication;
  let owner: PrismaClient;
  let proposer: Person; // SYSTEM_ADMIN: settings.manage
  let confirmer: Person; // SUPER_ADMIN: a second eligible administrator

  beforeAll(async () => {
    w = await buildWorld();
    app = w.app;
    owner = w.owner;
    proposer = w.sa;
    confirmer = w.ceo;
  });
  afterAll(async () => {
    await app.get(AuditService).flushDenied();
    await app.get(PrismaService).$disconnect();
    await owner.$disconnect();
    await app.close();
  });

  const REASON = 'Finance asked for a second look at big purchases';
  const rule = (over: Body = {}): Body => ({
    name: 'Purchase 100,000 to under 500,000',
    subject: 'PURCHASE',
    minAmount: '100000',
    maxAmount: '500000',
    priority: 100,
    isAdditive: false,
    steps: [
      { stepOrder: 1, approverType: 'DEPT_HEAD' },
      { stepOrder: 2, approverType: 'POSITION', positionKey: 'FINANCE_HEAD' },
    ],
    reason: REASON,
    ...over,
  });
  const live = (name: string) => owner.approvalRule.findFirst({ where: { name, archivedAt: null }, include: { approvalRuleStepsByRule: { orderBy: { stepOrder: 'asc' } } } });
  const confirm = async (changeId: string) => {
    const res = await confirmer.c.post(`/admin-changes/${changeId}/confirm`);
    expect(res.status).toBe(200);
    return res.body;
  };

  describe('access', () => {
    it('reads need settings.read or settings.manage, writes and simulate need settings.manage', async () => {
      expect((await proposer.c.get('/approval-rules')).status).toBe(200);
      expect((await confirmer.c.get('/approval-rules')).status).toBe(200); // SUPER_ADMIN reads settings (T-41)
      expect((await w.emp.c.get('/approval-rules')).status).toBe(403);
      expect((await w.hr.c.get('/approval-rules')).status).toBe(403);
      expect((await w.emp.c.post('/approval-rules', rule())).status).toBe(403);
      expect((await confirmer.c.post('/approval-rules', rule())).status).toBe(403); // SUPER_ADMIN is read-only on settings
      expect((await confirmer.c.post('/approval-rules/simulate', { subject: 'REQUEST', amount: '10' })).status).toBe(403);
    });
  });

  describe('create', () => {
    it("answers 202 with a pending APPROVAL_RULE change, saves nothing, and applies on a second admin's confirmation", async () => {
      const res = await proposer.c.post('/approval-rules', rule());
      expect(res.status).toBe(202);
      expect(res.body).toMatchObject({ changeType: 'APPROVAL_RULE', status: 'PENDING', ruleId: null, twoPersonSkipped: false });
      expect(await live('Purchase 100,000 to under 500,000')).toBeNull();

      // SCR-82 shows the proposed rule.
      const change = (await confirmer.c.get(`/admin-changes/${res.body.id}`)).body;
      expect(change).toMatchObject({ changeType: 'APPROVAL_RULE', status: 'PENDING', reason: REASON });
      expect(change.detail).toMatchObject({
        operation: 'create',
        rule: {
          name: 'Purchase 100,000 to under 500,000',
          subject: 'PURCHASE',
          minAmount: '100000',
          steps: [{ approverType: 'DEPT_HEAD' }, { approverType: 'POSITION', positionKey: 'FINANCE_HEAD' }],
        },
      });

      // The proposer cannot confirm their own change; a second administrator can.
      expect([403, 409]).toContain((await proposer.c.post(`/admin-changes/${res.body.id}/confirm`)).status);
      expect(await live('Purchase 100,000 to under 500,000')).toBeNull();
      await confirm(res.body.id);

      const saved = await live('Purchase 100,000 to under 500,000');
      expect(saved).toMatchObject({ subject: 'PURCHASE', priority: 100, isAdditive: false, active: true });
      expect(String(saved!.minAmount)).toBe('100000');
      expect(saved!.approvalRuleStepsByRule.map((s) => [s.stepOrder, s.approverType, s.positionKey])).toEqual([
        [1, 'DEPT_HEAD', null],
        [2, 'POSITION', 'FINANCE_HEAD'],
      ]);

      const audit = await owner.$queryRaw<{ action: string; reason: string; actor_id: string; after: any }[]>`
        SELECT action, reason, actor_id::text AS actor_id, "after" FROM audit_logs WHERE entity_id = ${saved!.id}::uuid ORDER BY sequence`;
      expect(audit.map((a) => a.action)).toEqual(['approvalrule.create']);
      expect(audit[0]).toMatchObject({ reason: REASON, actor_id: confirmer.user.id });
      expect(audit[0].after).toMatchObject({ proposerId: proposer.user.id, confirmerId: confirmer.user.id });
      expect(await auditActions(owner, res.body.id)).toEqual(expect.arrayContaining(['admin.change.request', 'admin.change.confirm']));
    });

    it('the list shows it with readable steps and filters by subject', async () => {
      const all = (await proposer.c.get('/approval-rules?pageSize=100')).body;
      const mine = all.items.find((r: Body) => r.name === 'Purchase 100,000 to under 500,000');
      expect(mine).toMatchObject({ subject: 'PURCHASE', minAmount: '100000.00', maxAmount: '500000.00', pendingChangeId: null });
      expect(mine.steps.map((s: Body) => s.label)).toEqual(['Department head', 'Finance head']);
      expect((await proposer.c.get('/approval-rules?subject=DISPOSAL')).body.items.find((r: Body) => r.id === mine.id)).toBeUndefined();
      expect((await proposer.c.get('/approval-rules?q=100,000')).body.items.map((r: Body) => r.id)).toContain(mine.id);
      expect((await proposer.c.get(`/approval-rules/${mine.id}`)).body.id).toBe(mine.id);
      expect((await proposer.c.get('/approval-rules?subject=NOPE')).status).toBe(400);
    });

    it('refuses bad definitions with 400 and field messages', async () => {
      const gap = await proposer.c.post(
        '/approval-rules',
        rule({
          name: 'Gap',
          steps: [
            { stepOrder: 1, approverType: 'DEPT_HEAD' },
            { stepOrder: 3, approverType: 'LINE_MANAGER' },
          ],
        }),
      );
      expect(gap.status).toBe(400);
      const cases: Body[] = [
        rule({ name: 'No role', steps: [{ approverType: 'ROLE' }] }),
        rule({ name: 'Unknown role', steps: [{ approverType: 'ROLE', roleId: '3f2b8f0e-0000-4000-8000-000000000000' }] }),
        rule({ name: 'Unknown approver', steps: [{ approverType: 'BOSS' }] }),
        rule({ name: 'Backwards band', minAmount: '500000', maxAmount: '100000' }),
        rule({ name: 'No steps', steps: [] }),
        rule({ name: 'Request type on a purchase rule', requestTypeId: w.types.NEW_ITEM }),
        rule({ name: 'Purchase 100,000 to under 500,000' }), // duplicate name
        rule({ name: 'Short reason', reason: 'too short' }),
      ];
      for (const body of cases) expect({ name: body.name, status: (await proposer.c.post('/approval-rules', body)).status }).toEqual({ name: body.name, status: 400 });
      expect(await owner.pendingAdminChange.count({ where: { changeType: 'APPROVAL_RULE', status: 'PENDING' } })).toBe(0);
    });

    it('a rule with a ROLE step and conditions is saved as written', async () => {
      const body = rule({
        name: 'Stock adjustments from the store',
        subject: 'STOCK_ADJUSTMENT',
        minAmount: undefined,
        maxAmount: undefined,
        categoryId: w.cat.licCat.id,
        departmentId: w.deptId,
        isAdditive: true,
        priority: 50,
        steps: [
          { approverType: 'ROLE', roleId: w.roles.ADMIN_STORE },
          { approverType: 'USER', userId: w.cto.user.id },
        ],
      });
      const res = await proposer.c.post('/approval-rules', body);
      expect(res.status).toBe(202);
      await confirm(res.body.id);
      const saved = await live('Stock adjustments from the store');
      expect(saved).toMatchObject({ isAdditive: true, priority: 50, categoryId: w.cat.licCat.id, departmentId: w.deptId, minAmount: null, maxAmount: null });
      expect(saved!.approvalRuleStepsByRule.map((s) => [s.approverType, s.roleId, s.userId])).toEqual([
        ['ROLE', w.roles.ADMIN_STORE, null],
        ['USER', null, w.cto.user.id],
      ]);
    });
  });

  describe('update and archive', () => {
    it('a saved chain never changes: only requests submitted after the confirmation use the new rule (FR-REQ-011)', async () => {
      const req = await w.emp.c.post('/requests', {
        requestTypeId: w.types.NEW_ITEM,
        reason: 'Needed for the current project work',
        lines: [{ itemModelId: w.cat.headset.id, quantity: 1 }],
        submit: true,
      });
      expect(req.status).toBe(201);
      const chainBefore = await owner.approval.findMany({ where: { subjectId: req.body.id }, orderBy: { stepOrder: 'asc' } });
      expect(chainBefore.map((a) => a.approverType)).toEqual(['LINE_MANAGER']);

      const res = await proposer.c.put(`/approval-rules/${w.ruleId}`, {
        steps: [{ approverType: 'LINE_MANAGER' }, { approverType: 'POSITION', positionKey: 'CTO' }],
        priority: 150,
        reason: 'Two levels for every request',
      });
      expect(res.status).toBe(202);
      expect(res.body).toMatchObject({ changeType: 'APPROVAL_RULE', status: 'PENDING', ruleId: w.ruleId });
      // Waiting for confirmation: the list says so, the rule is untouched, and a second proposal is refused.
      expect((await proposer.c.get(`/approval-rules/${w.ruleId}`)).body.pendingChangeId).toBe(res.body.id);
      expect(await owner.approvalRuleStep.count({ where: { ruleId: w.ruleId } })).toBe(1);
      expect((await proposer.c.put(`/approval-rules/${w.ruleId}`, { priority: 160, reason: 'Another change while one waits' })).status).toBe(409);
      await confirm(res.body.id);

      const after = await owner.approvalRule.findUniqueOrThrow({ where: { id: w.ruleId }, include: { approvalRuleStepsByRule: { orderBy: { stepOrder: 'asc' } } } });
      expect(after.priority).toBe(150);
      expect(after.approvalRuleStepsByRule.map((s) => s.approverType)).toEqual(['LINE_MANAGER', 'POSITION']);
      expect(await owner.approval.findMany({ where: { subjectId: req.body.id }, orderBy: { stepOrder: 'asc' } })).toEqual(chainBefore);
      const actions = await auditActions(owner, w.ruleId);
      expect(actions).toEqual(expect.arrayContaining(['approvalrule.update', 'approvalrule.step.update']));

      const next = await w.emp.c.post('/requests', {
        requestTypeId: w.types.NEW_ITEM,
        reason: 'Needed for the current project work',
        lines: [{ itemModelId: w.cat.headset.id, quantity: 1 }],
        submit: true,
      });
      expect((await owner.approval.findMany({ where: { subjectId: next.body.id } })).map((a) => a.approverType).sort()).toEqual(['LINE_MANAGER', 'POSITION']);
    });

    it('an update that changes nothing is a 400, and an unknown rule is a 404', async () => {
      expect((await proposer.c.put(`/approval-rules/${w.ruleId}`, { priority: 150, reason: 'Same value as before really' })).status).toBe(400);
      expect((await proposer.c.put('/approval-rules/3f2b8f0e-0000-4000-8000-000000000000', { priority: 1, reason: 'There is no such rule' })).status).toBe(404);
    });

    it('archive is a two-person change too and takes the rule out of use', async () => {
      const saved = (await live('Stock adjustments from the store'))!;
      const res = await proposer.c.post(`/approval-rules/${saved.id}/archive`, { reason: 'The store no longer signs adjustments' });
      expect(res.status).toBe(202);
      expect(await live('Stock adjustments from the store')).not.toBeNull();
      await confirm(res.body.id);
      expect(await live('Stock adjustments from the store')).toBeNull();
      expect((await proposer.c.get('/approval-rules?pageSize=100')).body.items.find((r: Body) => r.id === saved.id)).toBeUndefined();
      expect((await proposer.c.get('/approval-rules?archived=true&pageSize=100')).body.items.find((r: Body) => r.id === saved.id)?.archivedAt).toBeTruthy();
      expect(await auditActions(owner, saved.id)).toContain('approvalrule.archive');
      expect((await proposer.c.post(`/approval-rules/${saved.id}/archive`, {})).status).toBe(409);
    });

    it('a rejected proposal changes nothing', async () => {
      const res = await proposer.c.post('/approval-rules', rule({ name: 'Never saved' }));
      expect((await confirmer.c.post(`/admin-changes/${res.body.id}/reject`, { reason: 'Not needed after all' })).status).toBe(200);
      expect(await live('Never saved')).toBeNull();
    });
  });

  describe('simulate', () => {
    it('resolves the live chain for a sample amount', async () => {
      const res = await proposer.c.post('/approval-rules/simulate', { subject: 'REQUEST', amount: '9000', requesterId: w.emp.user.id });
      expect(res.status).toBe(200);
      expect(res.body.error).toBeNull();
      expect(res.body.steps.map((s: Body) => [s.stepOrder, s.approverType, s.approver.id])).toEqual([
        [1, 'LINE_MANAGER', w.lead.user.id],
        [2, 'POSITION', w.cto.user.id],
      ]);
      expect(res.body.matchedRules[0]).toMatchObject({ id: w.ruleId, base: true });
      // Nothing is written.
      expect(await owner.approval.count({ where: { subjectId: '00000000-0000-0000-0000-000000000000' } })).toBe(0);
    });

    it('tries an unsaved draft next to the live rules, and a draft in place of a live rule', async () => {
      const draft = { name: 'Big amounts to the CEO', isAdditive: true, priority: 10, minAmount: '100000', steps: [{ approverType: 'POSITION', positionKey: 'CEO' }] };
      const small = await proposer.c.post('/approval-rules/simulate', { subject: 'REQUEST', amount: '9000', requesterId: w.emp.user.id, draft });
      expect(small.body.steps).toHaveLength(2);
      const big = await proposer.c.post('/approval-rules/simulate', { subject: 'REQUEST', amount: '250000', requesterId: w.emp.user.id, draft: { ...draft } });
      expect(big.body.matchedRules.find((r: Body) => r.draft)).toBeDefined();
      expect(big.body.steps.map((s: Body) => s.approver.id)).toEqual(expect.arrayContaining([w.ceo.user.id]));
      const replaced = await proposer.c.post('/approval-rules/simulate', {
        subject: 'REQUEST',
        amount: '10',
        requesterId: w.emp.user.id,
        draftRuleId: w.ruleId,
        draft: { name: 'Item or seat request', steps: [{ approverType: 'DEPT_HEAD' }] },
      });
      expect(replaced.body.steps.map((s: Body) => [s.approverType, s.approver.id])).toEqual([['DEPT_HEAD', w.cto.user.id]]);
    });

    it('reports a chain that cannot be resolved instead of failing, and refuses bad input', async () => {
      const none = await proposer.c.post('/approval-rules/simulate', { subject: 'DISPOSAL', amount: '10' });
      expect(none.status).toBe(200);
      expect(none.body.error ?? none.body.steps).toBeDefined();
      expect((await proposer.c.post('/approval-rules/simulate', { subject: 'REQUEST', amount: 'lots' })).status).toBe(400);
      expect((await proposer.c.post('/approval-rules/simulate', { subject: 'REQUEST', amount: '10', requesterId: '3f2b8f0e-0000-4000-8000-000000000000' })).status).toBe(400);
    });
  });

  describe('when the two-person rule is skipped', () => {
    it('with the setting off a proposal is saved at once (201) and says so', async () => {
      await setSetting(app, 'security.twoPersonAdminChange', false);
      try {
        const res = await proposer.c.post('/approval-rules', rule({ name: 'Saved without a second person', minAmount: undefined, maxAmount: undefined }));
        expect(res.status).toBe(201);
        expect(res.body).toMatchObject({ status: 'CONFIRMED', twoPersonSkipped: true });
        expect(res.body.ruleId).toBeTruthy();
        expect(await live('Saved without a second person')).not.toBeNull();
      } finally {
        await setSetting(app, 'security.twoPersonAdminChange', true);
      }
    });
  });
});
