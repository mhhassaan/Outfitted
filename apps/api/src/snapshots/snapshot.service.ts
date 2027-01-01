import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { createHash } from 'node:crypto';
import { ASSET_INCLUDE, dateOnly, depreciationOf, WRITTEN_OFF_STATUSES } from '../assets/asset-view';
import { AuditAction } from '../audit/audit-actions';
import { AuditService } from '../audit/audit.service';
import { JobOptions, JobRunner } from '../common/job-runner';
import { annualPkrOf, costOf } from '../licenses/license-view';
import { PrismaService } from '../prisma/prisma.service';
import { dayKey } from '../stock/stock-math';

const zero = () => new Prisma.Decimal(0);
const sum = (values: Prisma.Decimal[]) => values.reduce((s, v) => s.plus(v), zero());
const totals = (map: Map<string, Prisma.Decimal>) => Array.from(map, ([id, value]) => ({ id, value: value.toFixed(2) })).sort((a, b) => a.id.localeCompare(b.id));

export function snapshotPeriod(day: string) {
  const end = new Date(day);
  const year = end.getUTCFullYear();
  const month = end.getUTCMonth();
  const monthEnd = new Date(Date.UTC(year, month + 1, 0));
  const yearEnd = new Date(Date.UTC(year, 5, 30));
  return { monthEnd, yearEnd, start: new Date(Date.UTC(month < 6 ? year - 1 : year, 6, 1)), isMonthEnd: monthEnd.getTime() === end.getTime(), isYearEnd: yearEnd.getTime() === end.getTime() };
}

@Injectable()
export class SnapshotService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jobs: JobRunner,
    private readonly audit: AuditService,
  ) {}
  run(annual: boolean, opts: JobOptions & { userId: string }) {
    return this.jobs.run(annual ? 'year-end-snapshot' : 'monthly-depreciation', opts.trigger === 'SCHEDULE' ? { ...opts, userId: null } : opts, async (day) => {
      const db = this.prisma.client;
      const { monthEnd, yearEnd, start, isMonthEnd, isYearEnd } = snapshotPeriod(day);
      const skip = (reason: string) => ({ processed: 0, created: 0, skipped: 1, skip: reason });
      if (annual ? !isYearEnd : !isMonthEnd) return skip('Outside the closing date');
      // Serialise competing closes before checking the immutable keys.
      await db.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(608621)`;
      const existing = await db.monthlyDepreciation.findUnique({ where: { monthEnd } });
      if (annual ? await db.yearEndSnapshot.findUnique({ where: { fiscalYearStart: start } }) : existing) return skip('Already closed');
      const previous = new Date(start.getTime() - 86400000);
      const register = existing
        ? []
        : await db.asset.findMany({
            where: { status: { notIn: [...WRITTEN_OFF_STATUSES] }, OR: [{ purchaseDate: { lte: monthEnd } }, { purchaseDate: null }] },
            include: ASSET_INCLUDE,
            orderBy: { id: 'asc' },
          });
      const current = register.map((a) => {
        const dep = depreciationOf(a, monthEnd);
        return {
          id: a.id,
          tag: a.tag,
          categoryId: a.itemModel.category.id,
          purchaseCost: a.purchaseCost.toFixed(2),
          salvageValue: dep.salvageValue.toFixed(2),
          usefulLifeMonths: dep.usefulLifeMonths,
          monthsInService: dep.monthsInService,
          opening: depreciationOf(a, previous).accumulated.toFixed(2),
          accumulated: dep.accumulated.toFixed(2),
          bookValue: dep.bookValue.toFixed(2),
          inServiceDate: dateOnly(a.inServiceDate),
        };
      });
      const assets = existing ? (existing.payload as { assets: typeof current }).assets : current;
      if (!existing) await db.monthlyDepreciation.create({ data: { monthEnd, payload: { assets } } });
      if (annual) {
        const byCategory = new Map<string, Prisma.Decimal>(),
          byDepartment = new Map<string, Prisma.Decimal>();
        for (const a of assets) byCategory.set(a.categoryId, (byCategory.get(a.categoryId) ?? zero()).plus(a.bookValue));
        const depreciationForYear = sum(assets.map((a) => new Prisma.Decimal(a.accumulated).minus(a.opening)));
        const receipts = await db.goodsReceipt.findMany({
          where: {
            status: 'POSTED',
            OR: [
              { invoiceDate: { gte: start, lte: yearEnd } },
              { invoiceDate: null, receivedAt: { gte: new Date(dayKey(start) + 'T00:00:00+05:00'), lt: new Date(dayKey(new Date(yearEnd.getTime() + 86400000)) + 'T00:00:00+05:00') } },
            ],
          },
          select: { invoiceSubtotal: true, invoiceTaxAmount: true, purchaseOrder: { select: { purchaseRequest: { select: { departmentId: true } } } } },
        });
        for (const r of receipts) {
          const id = r.purchaseOrder.purchaseRequest.departmentId;
          byDepartment.set(id, (byDepartment.get(id) ?? zero()).plus(r.invoiceSubtotal ?? 0).plus(r.invoiceTaxAmount ?? 0));
        }
        const licenses = await db.softwareLicense.findMany({ where: { startDate: { lte: yearEnd }, OR: [{ archivedAt: null }, { archivedAt: { gte: start } }] } });
        const licenseSpend = sum(
          licenses.map((l) => {
            const first = l.startDate.toISOString().slice(0, 10);
            const last = l.archivedAt ? dayKey(l.archivedAt) : null;
            if (l.billingCycle === 'ONE_TIME') return l.startDate >= start ? new Prisma.Decimal(annualPkrOf(l)) : zero();
            let spend = zero();
            for (let i = 0; i < 12; i++) {
              const m = new Date(Date.UTC(start.getUTCFullYear(), 6 + i, 1));
              if (l.billingCycle === 'YEARLY' && m.getUTCMonth() !== l.startDate.getUTCMonth()) continue;
              const end = new Date(Date.UTC(m.getUTCFullYear(), m.getUTCMonth() + 1, 0));
              m.setUTCDate(Math.min(end.getUTCDate(), l.startDate.getUTCDate()));
              const bill = m.toISOString().slice(0, 10);
              if (bill >= first && (!last || bill < last)) spend = spend.plus(l.billingCycle === 'YEARLY' ? annualPkrOf(l) : costOf(l).monthlyCostPkr);
            }
            return spend;
          }),
        );
        const levels = await db.stockLevel.findMany({ select: { quantity: true, avgUnitCost: true } });
        const totalCost = sum(assets.map((a) => new Prisma.Decimal(a.purchaseCost))),
          totalBookValue = sum(assets.map((a) => new Prisma.Decimal(a.bookValue)));
        const payload = {
          bookValueByCategory: totals(byCategory),
          spendByDepartment: totals(byDepartment),
          stockValue: sum(levels.map((l) => l.quantity.times(l.avgUnitCost))).toFixed(2),
          accumulatedDepreciation: totalCost.minus(totalBookValue).toFixed(2),
        };
        const sha256 = createHash('sha256').update(JSON.stringify(payload)).digest('hex');
        const row = await db.yearEndSnapshot.create({
          data: {
            fiscalYearStart: start,
            fiscalYearEnd: yearEnd,
            generatedById: opts.userId,
            assetCount: assets.length,
            totalCost,
            totalBookValue,
            depreciationForYear,
            purchaseSpend: sum([...byDepartment.values()]),
            licenseSpend,
            payload,
            sha256,
          },
        });
        await this.audit.record({
          action: AuditAction.REPORT_YEAR_END_SNAPSHOT,
          entityType: 'year_end_snapshot',
          entityId: row.id,
          after: { financialYear: dateOnly(start), rowCount: assets.length, sha256 },
        });
      }
      return { processed: assets.length, created: 1, skipped: 0 };
    });
  }
}
