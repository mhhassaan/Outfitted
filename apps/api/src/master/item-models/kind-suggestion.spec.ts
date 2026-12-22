import { suggestKind } from './kind-suggestion';

const base = { categoryKind: 'CONSUMABLE', isSerialised: false, unitCost: 500, threshold: 10000 };

describe('suggestKind (FR-AST-005)', () => {
  it('gives no suggestion when the category fits', () => {
    expect(suggestKind(base)).toBeNull();
    expect(suggestKind({ ...base, categoryKind: 'ASSET', isSerialised: true, unitCost: 90000 })).toBeNull();
  });

  it('suggests an asset for a serial number or a cost above the threshold', () => {
    expect(suggestKind({ ...base, isSerialised: true })?.suggestedKind).toBe('ASSET');
    expect(suggestKind({ ...base, unitCost: 10001 })?.suggestedKind).toBe('ASSET');
    expect(suggestKind({ ...base, unitCost: 10000 })).toBeNull();
  });

  it('suggests a consumable for a cheap asset item without a serial, only when the cost is known', () => {
    expect(suggestKind({ ...base, categoryKind: 'ASSET' })?.suggestedKind).toBe('CONSUMABLE');
    expect(suggestKind({ ...base, categoryKind: 'ASSET', unitCost: null })).toBeNull();
  });

  it('ignores license categories', () => {
    expect(suggestKind({ ...base, categoryKind: 'LICENSE', isSerialised: true })).toBeNull();
  });
});
