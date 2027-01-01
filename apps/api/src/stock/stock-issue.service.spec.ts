import { StockIssueService } from './stock-issue.service';

/** A manual issue needs a recipient before anything is locked or moved (FR-STK-007). */
function build(opts: { floor?: { name: string; kind: string; archivedAt: Date | null } | null } = {}) {
  const move = jest.fn().mockResolvedValue({ id: 'm1', balanceAfter: { toString: () => '1' } });
  const db = {
    user: { findUnique: jest.fn().mockResolvedValue({ name: 'Eli' }) },
    stockLocation: { findUnique: jest.fn().mockResolvedValue(opts.floor ?? null) },
    stockMovement: { findMany: jest.fn().mockResolvedValue([]) },
  };
  const prisma = { client: db, runInTx: (fn: () => unknown) => fn() };
  const ledger = {
    stockableItem: jest.fn().mockResolvedValue({ id: 'i1', unit: 'piece' }),
    activeLocation: jest.fn().mockResolvedValue({ id: 's1', kind: 'STORE' }),
    assertQuantity: jest.fn(),
    move,
  };
  const audit = { record: jest.fn() };
  const svc = new StockIssueService(prisma as never, audit as never, ledger as never);
  jest.spyOn(svc as never, 'view' as never).mockResolvedValue([{ id: 'm1' }] as never);
  return { svc, move, audit };
}

const base = { stockLocationId: 's1', itemModelId: 'i1', quantity: '1' };

describe('StockIssueService.issue recipient', () => {
  it('refuses an issue with no recipient', async () => {
    const { svc, move } = build();
    await expect(svc.issue(base as never, { userId: 'u' })).rejects.toMatchObject({ status: 400 });
    expect(move).not.toHaveBeenCalled();
  });

  it('refuses a blank name', async () => {
    const { svc } = build();
    await expect(svc.issue({ ...base, recipientName: '   ' } as never, { userId: 'u' })).rejects.toMatchObject({ status: 400 });
  });

  it('accepts a person, a free name or an active floor pantry', async () => {
    const a = build();
    await a.svc.issue({ ...base, recipientUserId: 'u2' } as never, { userId: 'u' });
    expect(a.move).toHaveBeenCalledWith(expect.objectContaining({ recipientUserId: 'u2', recipientName: 'Eli' }));
    const b = build();
    await b.svc.issue({ ...base, recipientName: 'Visitor' } as never, { userId: 'u' });
    expect(b.move).toHaveBeenCalledWith(expect.objectContaining({ recipientUserId: null, recipientName: 'Visitor' }));
    const c = build({ floor: { name: 'Floor 2 pantry', kind: 'PANTRY', archivedAt: null } });
    await c.svc.issue({ ...base, recipientStockLocationId: 'p2' } as never, { userId: 'u' });
    expect(c.move).toHaveBeenCalledWith(expect.objectContaining({ recipientName: 'Floor 2 pantry' }));
  });

  it('refuses a recipient location that is a store, archived or unknown', async () => {
    for (const floor of [null, { name: 'Central', kind: 'STORE', archivedAt: null }, { name: 'Old', kind: 'PANTRY', archivedAt: new Date() }]) {
      const { svc } = build({ floor });
      await expect(svc.issue({ ...base, recipientStockLocationId: 'p2' } as never, { userId: 'u' })).rejects.toMatchObject({ status: 400 });
    }
  });
});
