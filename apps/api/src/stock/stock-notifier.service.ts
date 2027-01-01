import { Injectable } from '@nestjs/common';
import { ClockService } from '../common/clock.service';
import { PrismaService } from '../prisma/prisma.service';
import { dayKey, lowStockDecision, lowStockDedupeKey } from './stock-math';

export interface LowStockOutcome {
  action: 'NONE' | 'NOTIFY' | 'CLEAR';
  reason?: 'CROSSED' | 'DAILY';
  /** Notifications created (one per store keeper). */
  created: number;
}

/**
 * LOW_STOCK alerts (SRS FR-STK-011, FR-STK-013, BR-092, BR-093). Called by the ledger after every movement, inside its
 * transaction, and by the daily `low-stock` job. The decision itself is the pure `lowStockDecision`.
 */
@Injectable()
export class StockNotifier {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: ClockService,
  ) {}

  private get db() {
    return this.prisma.client;
  }

  /** Users who receive a low-stock alert: active ADMIN_STORE holders and the responsible person of the location. */
  async recipients(stockLocationId: string): Promise<string[]> {
    const [holders, loc] = await Promise.all([
      this.db.user.findMany({ where: { status: { not: 'INACTIVE' }, userRolesByUser: { some: { role: { code: 'ADMIN_STORE', archivedAt: null } } } }, select: { id: true } }),
      this.db.stockLocation.findUnique({ where: { id: stockLocationId }, select: { responsiblePerson: { select: { id: true, status: true } } } }),
    ]);
    const ids = new Set(holders.map((h) => h.id));
    const rp = loc?.responsiblePerson;
    if (rp && rp.status !== 'INACTIVE') ids.add(rp.id);
    return [...ids];
  }

  /** Applies the once-then-daily rule to one level and writes the notifications and `lowStockNotifiedAt`. */
  async evaluateLevel(levelId: string): Promise<LowStockOutcome> {
    const level = await this.db.stockLevel.findUnique({
      where: { id: levelId },
      select: {
        id: true,
        itemModelId: true,
        stockLocationId: true,
        quantity: true,
        reorderPoint: true,
        lowStockNotifiedAt: true,
        itemModel: { select: { name: true, unit: true, reorderPoint: true } },
        stockLocation: { select: { name: true } },
      },
    });
    if (!level) return { action: 'NONE', created: 0 };
    const now = this.clock.now();
    const point = level.reorderPoint ?? level.itemModel.reorderPoint;
    const decision = lowStockDecision({ quantity: level.quantity, reorderPoint: point, notifiedAt: level.lowStockNotifiedAt, now });
    if (decision.action === 'NONE') return { action: 'NONE', created: 0 };
    if (decision.action === 'CLEAR') {
      await this.db.stockLevel.update({ where: { id: level.id }, data: { lowStockNotifiedAt: null } });
      return { action: 'CLEAR', created: 0 };
    }
    const users = await this.recipients(level.stockLocationId);
    const key = lowStockDedupeKey(level.itemModelId, level.stockLocationId, dayKey(now));
    const message = `${level.itemModel.name} at ${level.stockLocation.name} is low: ${level.quantity.toString()} left (reorder at ${point?.toString()}). Raise a purchase request.`;
    const link = `/stock?filter[belowReorder]=true&filter[stockLocationId]=${level.stockLocationId}`;
    // A second crossing on the same day hits the dedupe key: refresh the text of that notice so it shows the current level.
    if (users.length) {
      await this.db.notification.updateMany({ where: { userId: { in: users }, dedupeKey: key }, data: { message: message.slice(0, 500), link } });
    }
    const res = users.length
      ? await this.db.notification.createMany({
          data: users.map((userId) => ({
            userId,
            type: 'LOW_STOCK' as const,
            title: 'Low stock',
            message: message.slice(0, 500),
            link,
            entityType: 'stock_level',
            entityId: level.id,
            dedupeKey: key,
          })),
          skipDuplicates: true,
        })
      : { count: 0 };
    await this.db.stockLevel.update({ where: { id: level.id }, data: { lowStockNotifiedAt: now } });
    return { action: 'NOTIFY', reason: decision.reason, created: res.count };
  }
}
