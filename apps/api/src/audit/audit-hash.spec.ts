import { createHmac } from 'node:crypto';
import { HashedAuditFields, ZERO_HASH, canonicalAuditContent, canonicalJson, computeRowHash } from './audit-hash';

const fields: HashedAuditFields = {
  sequence: '7',
  createdAt: '2026-12-17T09:30:15.123Z',
  actorType: 'USER',
  actorId: '11111111-1111-4111-8111-111111111111',
  jobName: null,
  onBehalfOfId: null,
  sessionId: 'sess-1',
  correlationId: '22222222-2222-4222-8222-222222222222',
  action: 'asset.update',
  outcome: 'SUCCESS',
  entityType: 'asset',
  entityId: null,
  reason: null,
  before: { b: 1, a: { z: 1, y: [3, { d: 1, c: 2 }] } },
  after: null,
  ip: '10.0.0.1',
  userAgent: 'jest',
  requestId: 'req-12345678',
};

describe('audit hash', () => {
  it('sorts keys at every level and writes nulls', () => {
    expect(canonicalJson({ b: 1, a: { d: undefined, c: null } })).toBe('{"a":{"c":null,"d":null},"b":1}');
    expect(canonicalJson({ x: [{ b: 1, a: 2 }] })).toBe('{"x":[{"a":2,"b":1}]}');
  });

  it('covers exactly the listed fields and leaves actorName out', () => {
    const parsed = JSON.parse(canonicalAuditContent({ ...fields, actorName: 'Someone' } as HashedAuditFields));
    expect(Object.keys(parsed)).toEqual([
      'action',
      'actorId',
      'actorType',
      'after',
      'before',
      'correlationId',
      'createdAt',
      'entityId',
      'entityType',
      'ip',
      'jobName',
      'onBehalfOfId',
      'outcome',
      'reason',
      'requestId',
      'sequence',
      'sessionId',
      'userAgent',
    ]);
    expect(parsed.sequence).toBe('7');
  });

  it('is HMAC-SHA-256 over prevHash followed by the canonical content', () => {
    const expected = createHmac('sha256', 'k')
      .update(ZERO_HASH + canonicalAuditContent(fields))
      .digest('hex');
    expect(computeRowHash('k', ZERO_HASH, fields)).toBe(expected);
    expect(expected).toMatch(/^[0-9a-f]{64}$/);
  });

  it('changes when any hashed field, the key or the previous hash changes', () => {
    const h = computeRowHash('k', ZERO_HASH, fields);
    expect(computeRowHash('k2', ZERO_HASH, fields)).not.toBe(h);
    expect(computeRowHash('k', 'f'.repeat(64), fields)).not.toBe(h);
    for (const patch of [{ reason: 'x' }, { after: { a: 1 } }, { createdAt: '2026-12-17T09:30:15.124Z' }, { sequence: '8' }, { ip: '10.0.0.2' }]) {
      expect(computeRowHash('k', ZERO_HASH, { ...fields, ...patch })).not.toBe(h);
    }
  });
});
