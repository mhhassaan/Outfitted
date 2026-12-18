import { ApiError } from '../common/api-error';
import { ChainPort, ChainUser, PositionKey, RuleFacts, RuleLite, orderAdditiveRules, planChain, ruleMatches, ruleSpecificity, selectBaseRule } from './approval-chain';

const rule = (o: Partial<RuleLite> & { id: string; name?: string }): RuleLite => ({
  name: o.id,
  requestTypeId: null,
  categoryId: null,
  departmentId: null,
  minAmount: null,
  maxAmount: null,
  isAdditive: false,
  priority: 100,
  steps: [{ stepOrder: 1, approverType: 'LINE_MANAGER' }],
  ...o,
});

const facts = (o: Partial<RuleFacts> = {}): RuleFacts => ({ requestTypeId: 'rt', categoryChain: ['cat-it', 'cat-root'], departmentId: 'dept', amount: 1000, ...o });

class FakePort implements ChainPort {
  users = new Map<string, ChainUser>();
  heads = new Map<string, string>();
  parents = new Map<string, string>();
  roles = new Map<string, string[]>();
  positions = new Map<PositionKey, string>();
  fb: string | null = null;
  add(id: string, o: Partial<ChainUser> = {}): this {
    this.users.set(id, { id, active: true, managerId: null, departmentId: null, isSuperAdmin: false, ...o });
    return this;
  }
  async user(id: string) {
    return this.users.get(id) ?? null;
  }
  async departmentHead(d: string) {
    return this.heads.get(d) ?? null;
  }
  async departmentParent(d: string) {
    return this.parents.get(d) ?? null;
  }
  async roleHolders(r: string) {
    return this.roles.get(r) ?? [];
  }
  async position(k: PositionKey) {
    return this.positions.get(k) ?? null;
  }
  async fallback() {
    return this.fb;
  }
}

describe('rule matching (steps 2 to 4)', () => {
  it('treats an empty condition as a match and every set condition as required', () => {
    expect(ruleMatches(rule({ id: 'a' }), facts())).toBe(true);
    expect(ruleMatches(rule({ id: 'a', requestTypeId: 'other' }), facts())).toBe(false);
    expect(ruleMatches(rule({ id: 'a', departmentId: 'dept' }), facts())).toBe(true);
    expect(ruleMatches(rule({ id: 'a', departmentId: 'x' }), facts())).toBe(false);
  });

  it('matches a rule on the category or on one of its ancestors', () => {
    expect(ruleMatches(rule({ id: 'a', categoryId: 'cat-it' }), facts())).toBe(true);
    expect(ruleMatches(rule({ id: 'a', categoryId: 'cat-root' }), facts())).toBe(true);
    expect(ruleMatches(rule({ id: 'a', categoryId: 'cat-other' }), facts())).toBe(false);
  });

  it('uses the half open band [from, to): 500,000 is in the upper band only', () => {
    const low = rule({ id: 'low', maxAmount: 500000 });
    const high = rule({ id: 'high', minAmount: 500000 });
    expect(ruleMatches(low, facts({ amount: 499999.99 }))).toBe(true);
    expect(ruleMatches(low, facts({ amount: 500000 }))).toBe(false);
    expect(ruleMatches(high, facts({ amount: 500000 }))).toBe(true);
    expect(ruleMatches(high, facts({ amount: 499999.99 }))).toBe(false);
  });

  it('selects the base rule by priority, then specificity, then name', () => {
    const a = rule({ id: 'a', name: 'Beta', priority: 100 });
    const b = rule({ id: 'b', name: 'Alpha', priority: 100 });
    const c = rule({ id: 'c', name: 'Zed', priority: 100, categoryId: 'cat-it' });
    const d = rule({ id: 'd', name: 'Low', priority: 10, categoryId: 'cat-it', departmentId: 'dept' });
    expect(selectBaseRule([a, b])?.id).toBe('b');
    expect(selectBaseRule([a, b, c])?.id).toBe('c');
    expect(selectBaseRule([a, b, c, d])?.id).toBe('c');
    expect(selectBaseRule([rule({ id: 'e', priority: 200, name: 'X' }), c])?.id).toBe('e');
    expect(selectBaseRule([rule({ id: 'f', isAdditive: true })])).toBeNull();
    expect(ruleSpecificity(d)).toBe(2);
  });

  it('orders additive rules by priority descending, then id', () => {
    const rules = [rule({ id: 'b', isAdditive: true, priority: 50 }), rule({ id: 'a', isAdditive: true, priority: 50 }), rule({ id: 'c', isAdditive: true, priority: 90 }), rule({ id: 'x' })];
    expect(orderAdditiveRules(rules).map((r) => r.id)).toEqual(['c', 'a', 'b']);
  });
});

describe('planChain (steps 5 to 8)', () => {
  const base = () =>
    new FakePort()
      .add('req', { managerId: 'mgr', departmentId: 'dept' })
      .add('mgr', { managerId: 'dir', departmentId: 'dept' })
      .add('dir', { managerId: null })
      .add('fin')
      .add('cto')
      .add('ceo', { isSuperAdmin: true })
      .add('fb');

  const run = (port: FakePort, rules: RuleLite[], f = facts(), requesterId = 'req') => planChain({ rules, facts: f, requester: port.users.get(requesterId)!, port });

  it('resolves LINE_MANAGER to the manager of the requester', async () => {
    const plan = await run(base(), [rule({ id: 'r' })]);
    expect(plan.steps).toEqual([expect.objectContaining({ stepOrder: 1, approverId: 'mgr', approverType: 'LINE_MANAGER', status: 'PENDING', ruleId: 'r', fallback: false })]);
    expect(plan.baseRuleId).toBe('r');
  });

  it('resolves DEPT_HEAD, POSITION and USER steps in order and appends additive steps', async () => {
    const port = base();
    port.heads.set('dept', 'dir');
    port.positions.set('FINANCE_HEAD', 'fin').set('CTO', 'cto');
    const rules = [
      rule({
        id: 'base',
        steps: [
          { stepOrder: 1, approverType: 'DEPT_HEAD' },
          { stepOrder: 2, approverType: 'POSITION', positionKey: 'FINANCE_HEAD' },
        ],
      }),
      rule({ id: 'cto', isAdditive: true, priority: 50, categoryId: 'cat-it', steps: [{ stepOrder: 1, approverType: 'POSITION', positionKey: 'CTO' }] }),
    ];
    const plan = await run(port, rules);
    expect(plan.steps.map((s) => [s.stepOrder, s.approverId, s.ruleId])).toEqual([
      [1, 'dir', 'base'],
      [2, 'fin', 'base'],
      [3, 'cto', 'cto'],
    ]);
  });

  it('does not add an additive step twice when its user is already in the chain', async () => {
    const port = base();
    port.positions.set('FINANCE_HEAD', 'fin');
    const rules = [
      rule({ id: 'base', steps: [{ stepOrder: 1, approverType: 'POSITION', positionKey: 'FINANCE_HEAD' }] }),
      rule({ id: 'extra', isAdditive: true, steps: [{ stepOrder: 1, approverType: 'POSITION', positionKey: 'FINANCE_HEAD' }] }),
    ];
    expect((await run(port, rules)).steps.map((s) => s.approverId)).toEqual(['fin']);
  });

  it('collapses the same user in two consecutive steps', async () => {
    const port = base();
    port.heads.set('dept', 'mgr');
    const rules = [
      rule({
        id: 'r',
        steps: [
          { stepOrder: 1, approverType: 'LINE_MANAGER' },
          { stepOrder: 2, approverType: 'DEPT_HEAD' },
        ],
      }),
    ];
    expect((await run(port, rules)).steps.map((s) => s.approverId)).toEqual(['mgr']);
  });

  it('keeps the first live active holder of a role and lists the group, excluding the requester', async () => {
    const port = base().add('s1').add('s2');
    port.roles.set('store', ['req', 's1', 's2']);
    const plan = await run(port, [rule({ id: 'r', steps: [{ stepOrder: 1, approverType: 'ROLE', roleId: 'store' }] })]);
    expect(plan.steps).toHaveLength(1);
    expect(plan.steps[0]).toMatchObject({ approverId: 's1', approverType: 'ROLE', groupApproverIds: ['s1', 's2'] });
  });

  it('skips a self-approval, records it as SKIPPED and inserts the manager of the approver', async () => {
    const port = base();
    // The requester is the head of the department: the step is skipped and the head's own manager decides.
    port.users.set('req', { id: 'req', active: true, managerId: 'mgr', departmentId: 'dept', isSuperAdmin: false });
    port.heads.set('dept', 'req');
    const plan = await run(port, [rule({ id: 'r', steps: [{ stepOrder: 1, approverType: 'DEPT_HEAD' }] })]);
    expect(plan.steps.map((s) => [s.stepOrder, s.approverId, s.status, s.skipReason])).toEqual([
      [1, 'req', 'SKIPPED', 'SELF_APPROVAL'],
      [2, 'mgr', 'PENDING', null],
    ]);
  });

  it('walks up at most five levels and then uses the fallback', async () => {
    const port = new FakePort().add('req', { managerId: 'm1' }).add('fb');
    port.fb = 'fb';
    // m1 .. m6 chain back to the requester: nobody above is usable.
    for (let i = 1; i <= 6; i++) port.add(`m${i}`, { managerId: i === 6 ? 'req' : `m${i + 1}`, active: false });
    port.users.set('req', { id: 'req', active: true, managerId: 'req', departmentId: null, isSuperAdmin: false });
    const plan = await run(port, [rule({ id: 'r' })]);
    // LINE_MANAGER resolves to the requester itself, so the step is a self-approval skip and then the fallback decides.
    expect(plan.steps.map((s) => [s.approverId, s.status, s.fallback])).toEqual([
      ['req', 'SKIPPED', false],
      ['fb', 'PENDING', true],
    ]);
  });

  it('sends the CEO and any Super Admin to the Finance head, then the fallback', async () => {
    const port = base();
    port.positions.set('FINANCE_HEAD', 'fin');
    port.fb = 'fb';
    const rules = [rule({ id: 'r', steps: [{ stepOrder: 1, approverType: 'POSITION', positionKey: 'CEO' }] })];
    port.positions.set('CEO', 'ceo');
    const toFinance = await run(port, rules, facts(), 'ceo');
    expect(toFinance.steps.map((s) => [s.approverId, s.status])).toEqual([
      ['ceo', 'SKIPPED'],
      ['fin', 'PENDING'],
    ]);
    // The CEO has no manager, so a LINE_MANAGER rule also lands on the Finance head with the skip row.
    const viaManagerRule = await run(port, [rule({ id: 'r2' })], facts(), 'ceo');
    expect(viaManagerRule.steps.map((s) => [s.approverId, s.status])).toEqual([
      ['ceo', 'SKIPPED'],
      ['fin', 'PENDING'],
    ]);
    // When the Finance head is the Super Admin requester, the fallback decides.
    port.positions.set('FINANCE_HEAD', 'ceo');
    const toFallback = await run(port, rules, facts(), 'ceo');
    expect(toFallback.steps.filter((s) => s.status === 'PENDING').map((s) => [s.approverId, s.fallback])).toEqual([['fb', true]]);
  });

  it('replaces an unresolved or inactive approver by the fallback and marks the step', async () => {
    const port = base();
    port.add('ghost', { active: false });
    port.users.set('req', { id: 'req', active: true, managerId: 'ghost', departmentId: 'dept', isSuperAdmin: false });
    port.fb = 'fb';
    const plan = await run(port, [rule({ id: 'r' })]);
    expect(plan.steps).toEqual([expect.objectContaining({ approverId: 'fb', approverType: 'LINE_MANAGER', fallback: true, status: 'PENDING' })]);
  });

  it('uses the fallback as the single approver when no rule matches', async () => {
    const port = base();
    port.fb = 'fb';
    const plan = await run(port, [rule({ id: 'r', requestTypeId: 'nope' })]);
    expect(plan.baseRuleId).toBeNull();
    expect(plan.steps.map((s) => [s.approverId, s.fallback, s.ruleId])).toEqual([['fb', true, null]]);
  });

  it('fails with 409 NO_APPROVER when the fallback is needed and unset or is the requester', async () => {
    const port = base();
    await expect(run(port, [])).rejects.toMatchObject({ code: 'NO_APPROVER' });
    port.fb = 'req';
    const err = await run(port, []).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).getStatus()).toBe(409);
    expect((err as ApiError).code).toBe('NO_APPROVER');
  });

  it('numbers the steps 1..n including skipped rows', async () => {
    const port = base();
    port.users.set('req', { id: 'req', active: true, managerId: 'req', departmentId: 'dept', isSuperAdmin: false });
    port.positions.set('FINANCE_HEAD', 'fin');
    port.fb = 'fb';
    const rules = [
      rule({
        id: 'r',
        steps: [
          { stepOrder: 1, approverType: 'LINE_MANAGER' },
          { stepOrder: 2, approverType: 'POSITION', positionKey: 'FINANCE_HEAD' },
        ],
      }),
    ];
    const plan = await run(port, rules);
    expect(plan.steps.map((s) => s.stepOrder)).toEqual(plan.steps.map((_, i) => i + 1));
  });
});
