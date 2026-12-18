import { RuleInput, describeConditions, ruleProblems } from './approval-rule-shape';

const rule = (over: Partial<RuleInput> = {}): RuleInput => ({
  name: 'Purchase 100,000 to under 500,000',
  subject: 'PURCHASE',
  requestTypeId: null,
  categoryId: null,
  departmentId: null,
  minAmount: '100000',
  maxAmount: '500000',
  isAdditive: false,
  priority: 100,
  active: true,
  steps: [{ approverType: 'DEPT_HEAD' }, { approverType: 'POSITION', positionKey: 'FINANCE_HEAD' }],
  ...over,
});

describe('approval rule shape', () => {
  it('accepts a normal rule', () => {
    expect(ruleProblems(rule())).toEqual([]);
  });

  it('needs a name and at least one step', () => {
    expect(ruleProblems(rule({ name: '  ', steps: [] })).map((p) => p.field)).toEqual(['name', 'steps']);
  });

  it('refuses a band whose upper amount is not above the lower amount', () => {
    expect(ruleProblems(rule({ minAmount: '500000', maxAmount: '500000.00' })).map((p) => p.field)).toEqual(['maxAmount']);
    expect(ruleProblems(rule({ minAmount: null, maxAmount: '10' }))).toEqual([]);
  });

  it('refuses a bad amount', () => {
    expect(ruleProblems(rule({ minAmount: '12.345' })).map((p) => p.field)).toContain('minAmount');
  });

  it('a request type applies to REQUEST rules only', () => {
    expect(ruleProblems(rule({ requestTypeId: 'x' })).map((p) => p.field)).toContain('requestTypeId');
    expect(ruleProblems(rule({ subject: 'REQUEST', requestTypeId: 'x', minAmount: null, maxAmount: null }))).toEqual([]);
  });

  it('each approver type takes its own value and nothing else', () => {
    const fields = (steps: RuleInput['steps']) => ruleProblems(rule({ steps })).map((p) => p.field);
    expect(fields([{ approverType: 'ROLE' }])).toEqual(['steps[0].roleId']);
    expect(fields([{ approverType: 'USER' }])).toEqual(['steps[0].userId']);
    expect(fields([{ approverType: 'POSITION' }])).toEqual(['steps[0].positionKey']);
    expect(fields([{ approverType: 'LINE_MANAGER', roleId: 'r' }])).toEqual(['steps[0].roleId']);
    expect(fields([{ approverType: 'ROLE', roleId: 'r' }])).toEqual([]);
  });

  it('priority is a bounded whole number', () => {
    expect(ruleProblems(rule({ priority: -1 })).map((p) => p.field)).toEqual(['priority']);
    expect(ruleProblems(rule({ priority: 1.5 })).map((p) => p.field)).toEqual(['priority']);
  });

  it('describes the band', () => {
    expect(describeConditions({ minAmount: '5', maxAmount: null })).toBe('PKR 5 and above');
    expect(describeConditions({ minAmount: null, maxAmount: null })).toBe('any amount');
  });
});
