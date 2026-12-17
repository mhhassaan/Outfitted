import { AssetStatus } from '@prisma/client';
import { ApiError } from '../common/api-error';
import { ASSET_TRANSITIONS, FLOW_ONLY, MANUAL_TRANSITIONS, allowedTargets, assertTransition, isAllowedTransition } from './asset-transitions';

const ALL: AssetStatus[] = ['ORDERED', 'IN_STOCK', 'ASSIGNED', 'ON_LOAN', 'IN_REPAIR', 'LOST', 'RETIRED', 'DISPOSED'];

describe('asset transition map (BR-113, 4.5.1)', () => {
  it('has an entry for every status and DISPOSED is terminal', () => {
    expect(Object.keys(ASSET_TRANSITIONS).sort()).toEqual([...ALL].sort());
    expect(ASSET_TRANSITIONS.DISPOSED).toEqual([]);
  });

  it('matches BR-113 move by move', () => {
    expect(allowedTargets('ORDERED')).toEqual(['IN_STOCK']);
    expect(allowedTargets('IN_STOCK').sort()).toEqual(['ASSIGNED', 'IN_REPAIR', 'LOST', 'ON_LOAN', 'RETIRED'].sort());
    expect(allowedTargets('ASSIGNED').sort()).toEqual(['IN_REPAIR', 'IN_STOCK', 'LOST']);
    expect(allowedTargets('ON_LOAN').sort()).toEqual(['IN_REPAIR', 'IN_STOCK', 'LOST']);
    expect(allowedTargets('IN_REPAIR').sort()).toEqual(['ASSIGNED', 'IN_STOCK', 'RETIRED']);
    expect(allowedTargets('LOST').sort()).toEqual(['DISPOSED', 'IN_STOCK']);
    expect(allowedTargets('RETIRED')).toEqual(['DISPOSED']);
  });

  it('keeps the receipt reversal (IN_STOCK to ORDERED) out of every manual and ordinary path', () => {
    expect(FLOW_ONLY).toContainEqual(['IN_STOCK', 'ORDERED']);
    expect(isAllowedTransition('IN_STOCK', 'ORDERED')).toBe(false);
    expect(isAllowedTransition('IN_STOCK', 'ORDERED', true)).toBe(false);
  });

  it('every manual transition is on the full map', () => {
    for (const from of ALL) for (const to of MANUAL_TRANSITIONS[from]) expect(ASSET_TRANSITIONS[from]).toContain(to);
  });

  it('the manual endpoints reach only lost, found and receive', () => {
    expect(MANUAL_TRANSITIONS).toEqual({ ORDERED: ['IN_STOCK'], IN_STOCK: ['LOST'], ASSIGNED: ['LOST'], ON_LOAN: ['LOST'], IN_REPAIR: [], LOST: ['IN_STOCK'], RETIRED: [], DISPOSED: [] });
  });

  it('every pair outside the map is refused (exhaustive)', () => {
    for (const from of ALL) {
      for (const to of ALL) {
        const expected = allowedTargets(from).includes(to);
        expect(isAllowedTransition(from, to)).toBe(expected);
      }
    }
  });

  it('assertTransition throws 409 INVALID_TRANSITION with from, to and the allowed targets', () => {
    try {
      assertTransition('DISPOSED', 'IN_STOCK');
      throw new Error('expected a throw');
    } catch (e) {
      expect(e).toBeInstanceOf(ApiError);
      const err = e as ApiError;
      expect(err.code).toBe('INVALID_TRANSITION');
      expect(err.getStatus()).toBe(409);
      expect(err.details).toEqual({ from: 'DISPOSED', to: 'IN_STOCK', allowed: [] });
    }
    expect(() => assertTransition('IN_STOCK', 'ASSIGNED')).not.toThrow();
    expect(() => assertTransition('IN_STOCK', 'IN_REPAIR', true)).toThrow(/cannot change/);
  });
});
