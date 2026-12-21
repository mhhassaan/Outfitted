import { Injectable } from '@nestjs/common';
import { JobOptions, JobRunResult, JobRunner } from '../common/job-runner';
import { PrismaService } from '../prisma/prisma.service';
import { StockNotifier } from './stock-notifier.service';
import { isFirstWorkingDay, monthStart } from './stock-math';

@Injectable()
export class StockJobsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly runner: JobRunner,
    private readonly notifier: StockNotifier,
  ) {}
  private get db() {
    return this.prisma.client;
  }

  /** `low-stock` (5.4): levels at or below the reorder point get an alert once, then once a day; recovered levels are cleared. */
  runLowStock(opts: JobOptions): Promise<JobRunResult> {
    return this.runner.run('low-stock', opts, async () => {
      const ids = await this.db.$queryRaw<{ id: string }[]>`
        SELECT l.id::text AS id
          FROM stock_levels l
          JOIN item_models m ON m.id = l.item_model_id AND m.archived_at IS NULL
          JOIN stock_locations s ON s.id = l.stock_location_id AND s.archived_at IS NULL
         WHERE l.low_stock_notified_at IS NOT NULL
            OR (COALESCE(l.reorder_point, m.reorder_point) IS NOT NULL AND l.quantity <= COALESCE(l.reorder_point, m.reorder_point))
         ORDER BY l.id`;
      let created = 0;
      let skipped = 0;
      let processed = 0;
      let alerts = 0;
      for (const { id } of ids) {
        const r = await this.notifier.evaluateLevel(id);
        if (r.action === 'NOTIFY') {
          processed += 1;
          alerts += 1;
          created += r.created;
        } else if (r.action === 'NONE') {
          processed += 1;
          skipped += 1;
        }
      }
      return { processed, created, skipped, details: { levelsChecked: ids.length, alertsRaised: alerts } };
    });
  }

  /** `stock-count-reminder` (5.4): on the first working day of the month, tell the store keepers to open a count per location. */
  runCountReminder(opts: JobOptions): Promise<JobRunResult> {
    return this.runner.run('stock-count-reminder', opts, async (asOf) => {
      const at = new Date(`${asOf}T05:00:00Z`);
      if (!isFirstWorkingDay(at)) return { processed: 0, created: 0, skipped: 0, skip: 'not the first working day of the month' };
      const month = monthStart(at).slice(0, 7);
      const periodMonth = new Date(`${month}-01T00:00:00Z`);
      const locations = await this.db.stockLocation.findMany({ where: { archivedAt: null }, select: { id: true, name: true } });
      let created = 0;
      let skipped = 0;
      for (const loc of locations) {
        if (await this.db.stockCount.findFirst({ where: { stockLocationId: loc.id, periodMonth, status: { not: 'CANCELLED' } }, select: { id: true } })) {
          skipped += 1;
          continue;
        }
        const users = await this.notifier.recipients(loc.id);
        const res = users.length
          ? await this.db.notification.createMany({
              data: users.map((userId) => ({
                userId,
                type: 'STOCK_ADJUST_PENDING' as const,
                title: 'Stock count due',
                message: `Open the ${month} stock count for ${loc.name}.`,
                link: '/stock/counts',
                entityType: 'stock_location',
                entityId: loc.id,
                dedupeKey: `STOCK_COUNT_DUE:${loc.id}:${month}`,
              })),
              skipDuplicates: true,
            })
          : { count: 0 };
        created += res.count;
        if (res.count === 0) skipped += 1;
      }
      return { processed: locations.length, created, skipped, details: { month } };
    });
  }
}
