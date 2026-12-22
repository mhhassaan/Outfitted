export interface KindSuggestion {
  suggestedKind: 'ASSET' | 'CONSUMABLE';
  message: string;
}

/**
 * FR-AST-005 and BR-109: an item with a serial number, or a unit cost above the asset threshold, is an asset.
 * Returns a suggestion only when the category kind does not match. The caller decides what to do with it.
 */
export function suggestKind(o: { categoryKind: string | null; isSerialised: boolean; unitCost: number | null; threshold: number }): KindSuggestion | null {
  if (o.categoryKind !== 'ASSET' && o.categoryKind !== 'CONSUMABLE') return null;
  const reasons: string[] = [];
  if (o.isSerialised) reasons.push('each unit has a serial number');
  if (o.unitCost !== null && o.unitCost > o.threshold) reasons.push(`the unit cost is above ${o.threshold.toLocaleString('en-US')}`);
  const shouldBeAsset = reasons.length > 0;
  if (shouldBeAsset && o.categoryKind === 'CONSUMABLE') {
    return { suggestedKind: 'ASSET', message: `Use an asset category: ${reasons.join(' and ')}.` };
  }
  if (!shouldBeAsset && o.categoryKind === 'ASSET' && o.unitCost !== null) {
    return { suggestedKind: 'CONSUMABLE', message: `A consumable category can fit better: no serial number and the unit cost is not above ${o.threshold.toLocaleString('en-US')}.` };
  }
  return null;
}
