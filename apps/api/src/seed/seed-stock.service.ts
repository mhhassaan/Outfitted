import { Injectable } from '@nestjs/common';
import { AuditAction } from '../audit/audit-actions';
import { AuditService } from '../audit/audit.service';
import { ClockService } from '../common/clock.service';
import { PrismaService } from '../prisma/prisma.service';
import { StockAdjustmentsService } from '../stock/stock-adjustments.service';
import { StockCountsService } from '../stock/stock-counts.service';
import { StockIssueService } from '../stock/stock-issue.service';
import { StockLedgerService } from '../stock/stock-ledger.service';
import { SeedRecorder } from './seed-recorder.service';
import { CONSUMABLES, OFFICE_BOYS } from './seed.data';

const HISTORY_DAYS = 90;
/** 14:00 in Karachi, a working hour, expressed in UTC. */
const WORK_HOUR_UTC = 9;

export interface SeedStockInput {
  /** `${group}|${name}` to item model id. */
  models: Record<string, string>;
  /** Demo user keys to ids. */
  users: Record<string, string>;
}

interface Event {
  day: number;
  order: number;
  run: () => Promise<void>;
}

/**
 * Consumable stock for the demo (SRS 4.9.8): opening stock and 90 days of receipts, issues to requesters, bulk issues to the
 * floor pantries, pantry use, a reversed issue, one pending and one applied adjustment and one applied monthly count,
 * all written through the stock services with the clock set to the business day. Ends with the seeded conditions:
 * five items below their reorder point, and Tea bags at Floor 2 Pantry below its point with no LOW_STOCK alert yet,
 * so the daily job raises one. Skipped when any movement exists.
 */
@Injectable()
export class SeedStockService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: ClockService,
    private readonly audit: AuditService,
    private readonly issue: StockIssueService,
    private readonly adjustments: StockAdjustmentsService,
    private readonly counts: StockCountsService,
    private readonly ledger: StockLedgerService,
    private readonly rec: SeedRecorder,
  ) {}

  private get db() {
    return this.prisma.client;
  }

  async run(input: SeedStockInput, log: (line: string) => void): Promise<{ movements: number; skipped: boolean }> {
    if ((await this.db.stockMovement.count()) > 0) {
      log('seed: stock movements already present, skipped');
      return { movements: 0, skipped: true };
    }
    const locations = await this.db.stockLocation.findMany({ where: { archivedAt: null }, select: { id: true, name: true, kind: true } });
    const store = locations.find((l) => l.kind === 'STORE');
    const pantries = [1, 2, 3].map((n) => locations.find((l) => l.name === `Floor ${n} Pantry`)).filter((l): l is NonNullable<typeof l> => !!l);
    if (!store || pantries.length !== 3) {
      log('seed: stock locations missing, stock history skipped');
      return { movements: 0, skipped: true };
    }
    const keeper = { userId: input.users.store };
    const requesters = ['employee', 'designer', 'sales', 'lead', 'mover', 'hr', 'finance', 'it'].map((k) => input.users[k]).filter(Boolean);
    const today = this.clock.now();
    const at = (daysAgo: number) => {
      const d = new Date(today.getTime() - daysAgo * 86_400_000);
      d.setUTCHours(WORK_HOUR_UTC, 0, 0, 0);
      return d;
    };
    const items = CONSUMABLES.map((c, i) => ({ ...c, i, id: input.models[`${c.group}|${c.name}`] })).filter((c) => !!c.id);
    const pantryItems = items.filter((c) => c.group === 'Pantry');

    // Pantry levels carry their own reorder point: a third of the store point (4.9.8).
    for (const p of pantries) {
      for (const it of pantryItems) {
        await this.db.stockLevel.upsert({
          where: { itemModelId_stockLocationId: { itemModelId: it.id, stockLocationId: p.id } },
          create: { itemModelId: it.id, stockLocationId: p.id, quantity: 0, reorderPoint: Math.max(1, Math.round(it.reorder / 3)) },
          update: {},
        });
      }
    }
    await this.audit.record({
      action: AuditAction.MASTER_CREATE,
      entityType: 'stock_level',
      after: { source: 'seed', pantries: pantries.map((p) => p.name), items: pantryItems.length, reorderPoint: 'a third of the store point' },
    });

    const events: Event[] = [];
    let order = 0;
    const add = (day: number, run: () => Promise<void>) => events.push({ day, order: order++, run });
    const level = async (itemId: string, locId: string) => Number((await this.ledger.levelOf(itemId, locId)).quantity);
    const receive = (it: (typeof items)[number], qty: number, factor: number) => ({
      stockLocationId: store.id,
      reference: `PO-${it.i + 100}-${Math.round(factor * 100)}`,
      lines: [{ itemModelId: it.id, quantity: String(Math.max(1, Math.ceil(qty))), unit: 'PIECE' as const, unitCost: (it.cost * factor).toFixed(2) }],
    });
    const lowItems = new Set(['Tea bags, 100 pack', 'A4 paper ream', 'Toner cartridge, black', 'Sugar']);

    // 1. receipts at the store: opening stock, then restocking every month
    for (const it of items) {
      add(HISTORY_DAYS, async () => void (await this.issue.receive({ ...receive(it, it.reorder * 4, 0.97), reference: 'opening balance' }, keeper)));
      add(62 - (it.i % 5), async () => void (await this.issue.receive(receive(it, it.reorder * 3, 1.02), keeper)));
      add(31 - (it.i % 4), async () => void (await this.issue.receive(receive(it, it.reorder * 3, 1.05), keeper)));
      if (!lowItems.has(it.name)) add(9, async () => void (await this.issue.receive(receive(it, it.reorder * 2, 1.06), keeper)));
    }

    // 2. bulk issues to the floor pantries and the pantry use that follows
    for (const [pi, p] of pantries.entries()) {
      const boy = OFFICE_BOYS[pi];
      for (const [k, day] of [84, 70, 56, 42, 28, 14, 4].entries()) {
        for (const it of pantryItems) {
          const want = Math.max(1, Math.ceil((it.reorder / 3) * (1.1 + ((it.i + k + pi) % 4) * 0.2)));
          add(day - pi, async () => {
            const avail = await level(it.id, store.id);
            const qty = Math.min(want, Math.floor(avail * 0.3));
            if (qty < 1) return;
            await this.issue.bulkIssue({ fromStockLocationId: store.id, toPantryId: p.id, recipientName: boy, lines: [{ itemModelId: it.id, quantity: String(qty) }] }, keeper);
          });
          add(Math.max(day - pi - 5, 3), async () => {
            const avail = await level(it.id, p.id);
            const qty = Math.floor(avail * (0.55 + ((it.i + k) % 3) * 0.1));
            if (qty < 1) return;
            await this.issue.issue({ stockLocationId: p.id, itemModelId: it.id, quantity: String(qty), recipientName: `${p.name} use (${boy})`, reference: 'daily pantry use' }, keeper);
          });
        }
      }
    }

    // 3. stationery, cleaning and IT supplies issued to requesters
    for (const it of items.filter((c) => c.group !== 'Pantry')) {
      for (let k = 0; k < 6; k++) {
        const day = 80 - k * 13 - (it.i % 5);
        const who = requesters[(it.i + k) % requesters.length];
        add(day, async () => {
          const avail = await level(it.id, store.id);
          const qty = Math.min(1 + ((it.i + k) % 3), Math.floor(avail * 0.2));
          if (qty < 1) return;
          await this.issue.issue({ stockLocationId: store.id, itemModelId: it.id, quantity: String(qty), recipientUserId: who, reference: `Request R-${2000 + it.i * 10 + k}` }, keeper);
        });
      }
    }

    // 4. one wrongly issued item, reversed inside the window
    const markers = items.find((c) => c.name === 'Markers');
    if (markers) {
      let wrongId: string | null = null;
      add(16, async () => {
        const m = await this.issue.issue({ stockLocationId: store.id, itemModelId: markers.id, quantity: '1', recipientUserId: requesters[0], reference: 'Request R-1999' }, keeper);
        wrongId = m.id;
      });
      add(15, async () => {
        if (wrongId) await this.adjustments.reverse(wrongId, { reasonCode: 'ISSUE_ERROR', note: 'Issued to the wrong person, markers were for the designer' }, keeper);
      });
    }

    // 5. adjustments: one small (applied at once) and one over the limits (waits for approval)
    const folders = items.find((c) => c.name === 'File folders');
    if (folders) {
      add(
        20,
        async () =>
          void (await this.adjustments.create(
            { stockLocationId: store.id, itemModelId: folders.id, delta: '-2', reasonCode: 'DAMAGED', note: 'Two folders damaged by a leak in the store room' },
            keeper,
          )),
      );
    }
    const water = items.find((c) => c.name === 'Drinking water bottle, 19 litre');
    if (water) {
      add(6, async () => {
        const lvl = await level(water.id, pantries[0].id);
        const delta = Math.max(2, Math.ceil(lvl * 0.5));
        if (lvl < delta) return;
        await this.adjustments.create(
          { stockLocationId: pantries[0].id, itemModelId: water.id, delta: String(-delta), reasonCode: 'WASTAGE', note: 'Bottles spoiled when the Floor 1 dispenser leaked' },
          keeper,
        );
      });
    }

    // 6. last month's count of the Central Store: two small variances on the deepest shelves, applied at once
    add(35, async () => {
      const month = at(35).toISOString().slice(0, 7);
      const c = await this.counts.create({ stockLocationId: store.id, month, note: 'Monthly count' }, keeper);
      const found = c.lines as { id: string; expectedQty: string }[];
      const deepest = [...found].sort((a, b) => Number(b.expectedQty) - Number(a.expectedQty)).slice(0, 2);
      const lines = found.map((l) => {
        const delta = l.id === deepest[0]?.id ? -2 : l.id === deepest[1]?.id ? 1 : 0;
        return { lineId: l.id, countedQty: String(Math.max(0, Number(l.expectedQty) + delta)), note: delta < 0 ? 'two short' : delta > 0 ? 'one extra from a delivery' : undefined };
      });
      await this.counts.putLines(c.id, { lines });
      await this.counts.submit(c.id, keeper);
    });

    // 7. the end state: items below their reorder point (4.9.8), everything else comfortably above
    const reduceTo = async (name: string, locId: string, target: number) => {
      const it = items.find((c) => c.name === name);
      if (!it) return;
      const lvl = await level(it.id, locId);
      if (lvl > target) await this.issue.issue({ stockLocationId: locId, itemModelId: it.id, quantity: String(lvl - target), recipientName: 'Admin office', reference: 'Month end use' }, keeper);
    };
    add(2, async () => {
      for (const it of items) {
        if (lowItems.has(it.name)) continue;
        const lvl = await level(it.id, store.id);
        if (lvl < it.reorder * 1.3) await this.issue.receive(receive(it, it.reorder * 2 - lvl + it.reorder * 0.3, 1.06), keeper);
      }
      for (const p of pantries) {
        for (const it of pantryItems) {
          if (it.name === 'Tea bags, 100 pack' && p === pantries[1]) continue;
          const lvl = await level(it.id, p.id);
          const point = Math.max(1, Math.round(it.reorder / 3));
          const need = Math.ceil(point * 1.6) - lvl;
          if (need > 0) {
            const avail = await level(it.id, store.id);
            const qty = Math.min(need, Math.floor(avail * 0.5));
            if (qty > 0)
              await this.issue.bulkIssue(
                { fromStockLocationId: store.id, toPantryId: p.id, recipientName: OFFICE_BOYS[pantries.indexOf(p)], lines: [{ itemModelId: it.id, quantity: String(qty) }] },
                keeper,
              );
          }
        }
      }
    });
    add(1, async () => {
      await reduceTo('Tea bags, 100 pack', store.id, 15);
      await reduceTo('A4 paper ream', store.id, 22);
      await reduceTo('Toner cartridge, black', store.id, 2);
      await reduceTo('Sugar', store.id, 7);
      await reduceTo('Tea bags, 100 pack', pantries[1].id, 4);
    });

    events.sort((a, b) => b.day - a.day || a.order - b.order);
    let n = 0;
    const started = Date.now();
    log(`seed: stock history has ${events.length} operations (each one writes the ledger and an audit row; this is the longest step on a far database)`);
    for (const e of events) {
      await this.clock.runAt(at(Math.max(0, e.day)), async () => {
        await e.run();
        n += 1;
      });
      if (n % 25 === 0 || n === events.length) {
        const seconds = (Date.now() - started) / 1000;
        const left = Math.round(((events.length - n) * seconds) / n / 60);
        log(`seed: stock operations ${n} of ${events.length}, about ${left} min left`);
      }
    }

    // The history raised many LOW_STOCK alerts as levels crossed their points; only the alerts of levels that are low now stay, one per person.
    await this.db.$executeRaw`
      DELETE FROM notifications n WHERE n.type = 'LOW_STOCK' AND n.entity_id NOT IN (
        SELECT l.id FROM stock_levels l JOIN item_models m ON m.id = l.item_model_id
         WHERE COALESCE(l.reorder_point, m.reorder_point) IS NOT NULL AND l.quantity <= COALESCE(l.reorder_point, m.reorder_point))`;
    await this.db.$executeRaw`
      DELETE FROM notifications n WHERE n.type = 'LOW_STOCK' AND EXISTS (
        SELECT 1 FROM notifications k WHERE k.type = 'LOW_STOCK' AND k.user_id = n.user_id AND k.entity_id = n.entity_id AND (k.created_at, k.id) > (n.created_at, n.id))`;

    // Tea bags at Floor 2 Pantry: no alert sent yet, so the low-stock job raises the demo alert (4.9.8).
    const tea = items.find((c) => c.name === 'Tea bags, 100 pack');
    if (tea) {
      const lv = await this.db.stockLevel.findUnique({ where: { itemModelId_stockLocationId: { itemModelId: tea.id, stockLocationId: pantries[1].id } }, select: { id: true } });
      if (lv) {
        await this.db.notification.deleteMany({ where: { type: 'LOW_STOCK', entityType: 'stock_level', entityId: lv.id } });
        await this.db.stockLevel.update({ where: { id: lv.id }, data: { lowStockNotifiedAt: null } });
      }
    }
    const total = await this.db.stockMovement.count();
    this.rec.tally.set('stockMovement', { created: total, existing: 0 });
    log(`seed: stock ${total} movements over ${HISTORY_DAYS} days from ${n} operations`);
    return { movements: total, skipped: false };
  }
}
