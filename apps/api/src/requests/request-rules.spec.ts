import { cancelDecision, centsToDecimal, lineProblems, lineValueCents, requestValue, urgentBypass } from './request-rules';

describe('request line rules', () => {
  it('needs exactly one reference that the kind accepts', () => {
    expect(lineProblems('NEW_ITEM', { itemModelId: 'm', quantity: 2 })).toEqual([]);
    expect(lineProblems('NEW_ITEM', { quantity: 1 })).toHaveLength(1);
    expect(lineProblems('NEW_ITEM', { itemModelId: 'm', assetId: 'a', quantity: 1 })).toHaveLength(1);
    expect(lineProblems('NEW_ITEM', { assetId: 'a', quantity: 1 })[0]).toMatch(/takes itemModelId/);
    expect(lineProblems('LICENSE', { softwareLicenseId: 's', quantity: 1 })).toEqual([]);
    expect(lineProblems('TRANSFER', { assetId: 'a', quantity: 1 })).toEqual([]);
    expect(lineProblems('RETURN', { softwareLicenseId: 's', quantity: 1 })).toEqual([]);
  });

  it('keeps quantity a whole number from 1 to 1,000 and 1 for assets and licenses', () => {
    expect(lineProblems('CONSUMABLE', { itemModelId: 'm', quantity: 0 })).toHaveLength(1);
    expect(lineProblems('CONSUMABLE', { itemModelId: 'm', quantity: 1001 })).toHaveLength(1);
    expect(lineProblems('CONSUMABLE', { itemModelId: 'm', quantity: 1.5 })).toHaveLength(1);
    expect(lineProblems('CONSUMABLE', { itemModelId: 'm', quantity: 1000 })).toEqual([]);
    expect(lineProblems('FAULT', { assetId: 'a', quantity: 2 })).toHaveLength(1);
  });
});

describe('request value', () => {
  it('computes in whole cents', () => {
    expect(lineValueCents(3, '9000.50')).toBe(2700150n);
    expect(centsToDecimal(2700150n)).toBe('27001.50');
    expect(centsToDecimal(5n)).toBe('0.05');
    expect(
      requestValue([
        { quantity: 2, unitCost: '60000.00' },
        { quantity: 1, unitCost: '9000.10' },
      ]),
    ).toBe('129000.10');
    expect(requestValue([])).toBe('0.00');
  });
});

describe('cancel rules (FR-REQ-005, FR-REQ-006)', () => {
  const requester = { isRequester: true, holdsFulfil: false };
  const fulfiller = { isRequester: false, holdsFulfil: true };
  it('lets the requester cancel until the final decision, and while APPROVED', () => {
    for (const s of ['DRAFT', 'SUBMITTED', 'PENDING_APPROVAL', 'APPROVED'] as const) expect(cancelDecision(s, requester)).toMatchObject({ ok: true, byFulfiller: false });
  });
  it('refuses the requester once the request is IN_FULFILMENT, and lets a fulfiller cancel with a reason', () => {
    expect(cancelDecision('IN_FULFILMENT', requester)).toMatchObject({ ok: false, code: 'INVALID_TRANSITION' });
    expect(cancelDecision('IN_FULFILMENT', fulfiller)).toEqual({ ok: true, byFulfiller: true, reasonRequired: true });
    expect(cancelDecision('IN_FULFILMENT', { isRequester: true, holdsFulfil: true })).toMatchObject({ ok: true, byFulfiller: true });
  });
  it('refuses a stranger and every final status', () => {
    expect(cancelDecision('PENDING_APPROVAL', fulfiller)).toMatchObject({ ok: false, code: 'FORBIDDEN' });
    for (const s of ['COMPLETED', 'REJECTED', 'CANCELLED'] as const) expect(cancelDecision(s, requester)).toMatchObject({ ok: false, code: 'INVALID_TRANSITION' });
  });
});

describe('urgent fulfil before approval (FR-REQ-023, FR-REQ-045)', () => {
  const base = { urgent: true, allowUrgent: true, lineUnitCostsKnown: true, valueCents: 4_999_999n, limitCents: 5_000_000n };
  it('allows a value under the limit', () => expect(urgentBypass(base)).toEqual({ ok: true }));
  it('refuses at or over the limit and names it', () => {
    const r = urgentBypass({ ...base, valueCents: 5_000_000n });
    expect(r).toMatchObject({ ok: false, code: 'FORBIDDEN' });
    expect((r as { message: string }).message).toContain('50000.00');
  });
  it('refuses a line with an unknown cost and a request that is not urgent', () => {
    expect(urgentBypass({ ...base, lineUnitCostsKnown: false })).toMatchObject({ ok: false, code: 'FORBIDDEN' });
    expect(urgentBypass({ ...base, urgent: false })).toMatchObject({ ok: false, code: 'NOT_FULLY_APPROVED' });
  });
});
