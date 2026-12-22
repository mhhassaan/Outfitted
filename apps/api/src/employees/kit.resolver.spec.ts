import { KitLine, KitResolver, ResolvedKit } from './kit.resolver';

const line = (id: string, kind: 'm' | 's', quantity = 1): KitLine => ({
  itemModelId: kind === 'm' ? id : null,
  softwareLicenseId: kind === 's' ? id : null,
  name: id,
  quantity,
  deskBound: false,
  estimatedUnitCost: 10,
});
const kit = (...lines: KitLine[]): ResolvedKit => ({ kitId: 'k', kitName: 'K', preApproved: true, lines });

describe('KitResolver.diff (BR-066, BR-069)', () => {
  const r = new KitResolver(null as never, null as never);

  it('lists new items to add and old items to drop', () => {
    const d = r.diff(kit(line('laptop', 'm'), line('claude', 's')), kit(line('laptop', 'm'), line('headset', 'm')));
    expect(d.add.map((l) => l.name)).toEqual(['headset']);
    expect(d.remove.map((l) => l.name)).toEqual(['claude']);
  });

  it('counts a higher quantity as an addition of the difference only', () => {
    const d = r.diff(kit(line('monitor', 'm', 1)), kit(line('monitor', 'm', 3)));
    expect(d.add).toEqual([expect.objectContaining({ name: 'monitor', quantity: 2 })]);
    expect(d.remove).toEqual([]);
  });

  it('gives nothing for equal kits and maps lines to request lines', () => {
    const k = kit(line('a', 'm'), line('b', 's'));
    expect(r.diff(k, k)).toEqual({ add: [], remove: [] });
    expect(r.toRequestLines(k.lines)).toEqual([
      { itemModelId: 'a', softwareLicenseId: null, quantity: 1, estimatedUnitCost: 10 },
      { itemModelId: null, softwareLicenseId: 'b', quantity: 1, estimatedUnitCost: 10 },
    ]);
  });
});
