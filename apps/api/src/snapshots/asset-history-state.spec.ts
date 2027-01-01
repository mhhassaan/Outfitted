import { Prisma } from '@prisma/client';
import { AssetRow, depreciationOf } from '../assets/asset-view';
import { assetAsOf, onBooks, stockValueAsOf } from './asset-history-state';

const D = (v: string) => new Prisma.Decimal(v);
const day = (s: string) => new Date(`${s}T00:00:00.000Z`);
const at = (s: string) => new Date(s);

/** Today's row: 24,000 cost, 12-month life, cost raised from 12,000 on 2026-03-10, moved to RETIRED on 2026-04-05. */
function row(over: Partial<AssetRow> = {}): AssetRow {
  return {
    id: 'a1',
    status: 'RETIRED',
    purchaseCost: D('24000.00'),
    salvageValue: D('0.00'),
    purchaseDate: day('2026-01-05'),
    inServiceDate: day('2026-01-05'),
    usefulLifeMonthsOverride: 12,
    statusChangedAt: at('2026-04-05T09:00:00Z'),
    createdAt: at('2026-01-05T09:00:00Z'),
    disposalsByAsset: [],
    itemModel: { category: { usefulLifeMonths: 36, parent: null } },
    ...over,
  } as unknown as AssetRow;
}

const monthEnd = day('2026-02-28');
const cutoff = at('2026-02-28T19:00:00Z');
const events = [{ fromStatus: 'ASSIGNED', toStatus: 'RETIRED', occurredAt: at('2026-04-05T09:00:00Z') }];
const edits = [{ at: at('2026-03-10T09:00:00Z'), before: { purchaseCost: '12000.00' } }];

describe('assetAsOf for a back-dated close', () => {
  it('uses the status and cost the books held at the period end, not the current row', () => {
    const state = assetAsOf(row(), cutoff, monthEnd, events, edits)!;
    expect(state.status).toBe('ASSIGNED');
    expect(onBooks(state)).toBe(true);
    expect(state.purchaseCost.toFixed(2)).toBe('12000.00');
    // 12,000 / 12 = 1,000 a month; January and February are months 1 and 2.
    const dep = depreciationOf(state, monthEnd);
    expect(dep.accumulated.toFixed(2)).toBe('2000.00');
    expect(dep.bookValue.toFixed(2)).toBe('10000.00');
  });

  it('differs from the current state, which is retired and carries the new cost', () => {
    expect(onBooks(row())).toBe(false);
    expect(depreciationOf(row(), monthEnd).accumulated.toFixed(2)).toBe('4000.00');
  });

  it('keeps an asset that was retired after the period and drops one retired before it', () => {
    const retiredBefore = [{ fromStatus: 'ASSIGNED', toStatus: 'RETIRED', occurredAt: at('2026-02-10T09:00:00Z') }];
    const state = assetAsOf(row(), cutoff, monthEnd, retiredBefore, [])!;
    expect(state.status).toBe('RETIRED');
    expect(onBooks(state)).toBe(false);
  });

  it('restores salvage, useful life and in-service date from the edit history', () => {
    const changes = [
      { at: at('2026-03-01T09:00:00Z'), before: { usefulLifeMonthsOverride: null, salvageValue: '1000.00' } },
      { at: at('2026-03-02T09:00:00Z'), before: { inServiceDate: '2026-01-20', usefulLifeMonthsOverride: 99 } },
    ];
    const state = assetAsOf(row({ status: 'ASSIGNED' }), cutoff, monthEnd, [], changes)!;
    expect(state.usefulLifeMonthsOverride).toBeNull();
    expect(state.salvageValue.toFixed(2)).toBe('1000.00');
    expect(state.inServiceDate?.toISOString().slice(0, 10)).toBe('2026-01-20');
  });

  it('leaves out an asset bought after the period end, by its original purchase date', () => {
    const later = row({ purchaseDate: day('2026-03-15') });
    expect(assetAsOf(later, cutoff, monthEnd, [], [])).toBeNull();
    const moved = [{ at: at('2026-03-16T09:00:00Z'), before: { purchaseDate: '2026-02-15' } }];
    expect(assetAsOf(later, cutoff, monthEnd, [], moved)).not.toBeNull();
    expect(assetAsOf(row({ purchaseDate: null, inServiceDate: null, createdAt: at('2026-03-01T00:00:00Z') }), cutoff, monthEnd, [], [])).toBeNull();
    expect(assetAsOf(row({ purchaseDate: null, createdAt: at('2026-03-01T00:00:00Z') }), cutoff, monthEnd, [], [])).not.toBeNull();
  });

  it('changes nothing when the close is on time', () => {
    const current = row({ status: 'ASSIGNED' });
    const state = assetAsOf(current, cutoff, monthEnd, [], [])!;
    expect(state.purchaseCost.toFixed(2)).toBe('24000.00');
    expect(state.status).toBe('ASSIGNED');
  });
});

describe('stockValueAsOf', () => {
  it('values the balance left by the last movement at or before the cutoff', () => {
    const level = {
      quantity: D('3'),
      avgUnitCost: D('90'),
      moves: [
        { occurredAt: at('2026-02-01T00:00:00Z'), createdAt: at('2026-02-01T00:00:00Z'), balanceAfter: D('10'), unitCost: D('50.00') },
        { occurredAt: at('2026-02-20T00:00:00Z'), createdAt: at('2026-02-20T00:00:00Z'), balanceAfter: D('6'), unitCost: null },
        { occurredAt: at('2026-03-20T00:00:00Z'), createdAt: at('2026-03-20T00:00:00Z'), balanceAfter: D('3'), unitCost: D('90.00') },
      ],
    };
    expect(stockValueAsOf([level], cutoff).toFixed(2)).toBe('300.00');
    expect(stockValueAsOf([{ ...level, moves: [] }], cutoff).toFixed(2)).toBe('0.00');
  });
});
