import { Injectable } from '@nestjs/common';
import { ApiError } from '../common/api-error';
import { ClockService } from '../common/clock.service';
import { parseFilters } from '../common/pagination';
import type { Principal } from '../common/permissions';
import { FlatQuery } from '../assets/flat-query';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { LicPerm, canSeeLicenseCost } from './license-permissions';
import { daysBetween, licenseCost, unusedSeatCostPkr } from './license-math';
import { dateOnly } from './license-view';
import { LicensesService } from './licenses.service';

const GROUPS = ['license', 'category', 'department', 'employee'] as const;
type Group = (typeof GROUPS)[number];
const money = (n: number) => (Math.round(n * 100) / 100).toFixed(2);

/**
 * License spend and seat reports (SRS FR-LIC-018, FR-LIC-019, R16, API 5.2 Reports). Money is in PKR at each license's own
 * rate (BR-106). They need `reports.view` and `licenses.read`, and cost visibility (UI-021).
 */
@Injectable()
export class LicenseReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: ClockService,
    private readonly settings: SettingsService,
    private readonly licenses: LicensesService,
  ) {}

  private get db() {
    return this.prisma.client;
  }

  private gate(p: Principal): void {
    const missing = [LicPerm.REPORTS_VIEW, LicPerm.READ].filter((c) => !p.permissions.has(c));
    if (missing.length) throw ApiError.forbidden('Missing permission', { required: missing });
    if (!canSeeLicenseCost(p)) throw ApiError.forbidden('License cost reports need assets.cost.read or reports.finance', { required: [LicPerm.COST_READ, LicPerm.REPORTS_FINANCE] });
  }

  private async rows(licenseIds?: string[]) {
    return this.db.softwareLicense.findMany({
      where: { archivedAt: null, ...(licenseIds?.length ? { id: { in: licenseIds } } : {}) },
      include: {
        category: { select: { id: true, name: true } },
        costDepartment: { select: { id: true, name: true } },
        licenseSeatsByLicense: {
          where: { revokedAt: null },
          select: {
            userId: true,
            departmentId: true,
            user: { select: { id: true, name: true, employeeCode: true, department: { select: { id: true, name: true } } } },
            department: { select: { id: true, name: true } },
          },
        },
      },
      orderBy: { name: 'asc' },
    });
  }

  /** `GET /reports/license-spend?filter[groupBy]=license|category|department|employee` (FR-LIC-018). */
  async spend(q: FlatQuery, p: Principal) {
    this.gate(p);
    const f = parseFilters(q as unknown as Record<string, unknown>, ['groupBy', 'licenseId']);
    const group = (f.groupBy?.[0] ?? 'license') as Group;
    if (!GROUPS.includes(group)) throw new ApiError('INVALID_FILTER', `filter[groupBy] is one of ${GROUPS.join(', ')}`, { field: 'filter[groupBy]', allowed: [...GROUPS] });
    const lics = await this.rows(f.licenseId);
    const acc = new Map<string, { key: string; label: string; monthlyPkr: number; oneOffPkr: number; seats: number; licenses: Set<string> }>();
    const add = (key: string, label: string, monthly: number, oneOff: number, seats: number, lic: string) => {
      const cur = acc.get(key) ?? { key, label, monthlyPkr: 0, oneOffPkr: 0, seats: 0, licenses: new Set<string>() };
      cur.monthlyPkr += monthly;
      cur.oneOffPkr += oneOff;
      cur.seats += seats;
      cur.licenses.add(lic);
      acc.set(key, cur);
    };
    for (const l of lics) {
      const c = licenseCost({
        licenseType: l.licenseType,
        billingCycle: l.billingCycle,
        seatsBought: l.seatsBought,
        costPerSeat: l.costPerSeat.toString(),
        currency: l.currency,
        exchangeRateToPkr: l.exchangeRateToPkr.toString(),
      });
      const rate = l.currency === 'PKR' ? 1 : Number(l.exchangeRateToPkr);
      const seatMonthly = Number(c.monthlySeatCost) * rate;
      const monthly = Number(c.monthlyCostPkr);
      const oneOff = Number(c.oneOffCostPkr);
      if (group === 'license') add(l.id, l.name, monthly, oneOff, l.seatsAssigned, l.id);
      else if (group === 'category') add(l.category.id, l.category.name, monthly, oneOff, l.seatsAssigned, l.id);
      else if (l.licenseType === 'USAGE_BASED') {
        // No per-seat price: the whole usage amount belongs to the cost department (group department) or to nobody (group employee).
        if (group === 'department') add(l.costDepartment?.id ?? 'none', l.costDepartment?.name ?? 'Not allocated', monthly, oneOff, 0, l.id);
      } else if (group === 'department') {
        for (const s of l.licenseSeatsByLicense) {
          const d = s.user ? s.user.department : s.department;
          add(d?.id ?? 'none', d?.name ?? 'Not allocated', seatMonthly, 0, 1, l.id);
        }
        // The cost department carries whatever the assigned seats do not: the license total minus the seats listed above.
        // Counting the seat rows (not the seatsAssigned counter) and taking the difference keeps the departments adding up
        // to the license total, including the rounding of a yearly price split into months.
        const rest = monthly - seatMonthly * l.licenseSeatsByLicense.length;
        if (Math.abs(rest) >= 0.005 || oneOff > 0) add(l.costDepartment?.id ?? 'none', l.costDepartment?.name ?? 'Not allocated', rest, oneOff, 0, l.id);
      } else {
        for (const s of l.licenseSeatsByLicense) if (s.user) add(s.user.id, s.user.name, seatMonthly, 0, 1, l.id);
      }
    }
    const items = [...acc.values()]
      .map((r) => ({
        key: r.key,
        label: r.label,
        seats: r.seats,
        licenses: r.licenses.size,
        monthlyCostPkr: money(r.monthlyPkr),
        annualCostPkr: money(r.monthlyPkr * 12),
        oneOffCostPkr: money(r.oneOffPkr),
      }))
      .sort((a, b) => Number(b.monthlyCostPkr) - Number(a.monthlyCostPkr) || a.label.localeCompare(b.label));
    const total = [...acc.values()].reduce((s, r) => s + r.monthlyPkr, 0);
    const oneOff = [...acc.values()].reduce((s, r) => s + r.oneOffPkr, 0);
    return { groupBy: group, currency: 'PKR', items, totals: { monthlyCostPkr: money(total), annualCostPkr: money(total * 12), oneOffCostPkr: money(oneOff) } };
  }

  /** `GET /reports/license-unused-seats` (R16, FR-LIC-019, BR-108): bought minus assigned, its monthly cost and the unused percent. */
  async unusedSeats(q: FlatQuery, p: Principal) {
    this.gate(p);
    const f = parseFilters(q as unknown as Record<string, unknown>, ['licenseId']);
    const days = Number(await this.settings.get<number>('license.reclaimDays'));
    const cutoff = new Date(this.clock.now().getTime() - days * 86_400_000);
    const lics = await this.rows(f.licenseId);
    const idle = await this.db.licenseSeat.groupBy({
      by: ['licenseId'],
      where: { revokedAt: null, OR: [{ user: { is: { status: 'INACTIVE' } } }, { lastUsedAt: { lt: cutoff } }, { lastUsedAt: null, assignedAt: { lt: cutoff } }] },
      _count: { _all: true },
    });
    const idleBy = new Map(idle.map((r) => [r.licenseId, r._count._all]));
    const items = lics
      .filter((l) => l.licenseType !== 'USAGE_BASED')
      .map((l) => {
        const input = {
          licenseType: l.licenseType,
          billingCycle: l.billingCycle,
          seatsBought: l.seatsBought,
          costPerSeat: l.costPerSeat.toString(),
          currency: l.currency,
          exchangeRateToPkr: l.exchangeRateToPkr.toString(),
        };
        const c = licenseCost(input);
        const rate = l.currency === 'PKR' ? 1 : Number(l.exchangeRateToPkr);
        const unused = Math.max(l.seatsBought - l.seatsAssigned, 0);
        return {
          licenseId: l.id,
          product: l.name,
          category: l.category.name,
          seatsBought: l.seatsBought,
          seatsAssigned: l.seatsAssigned,
          unusedSeats: unused,
          unusedPercent: l.seatsBought > 0 ? Math.round((unused / l.seatsBought) * 1000) / 10 : 0,
          unitCostPkr: money(Number(c.monthlySeatCost) * rate),
          wastedCostPkr: unusedSeatCostPkr(input, l.seatsAssigned),
          idleSeats: idleBy.get(l.id) ?? 0,
        };
      })
      .sort((a, b) => Number(b.wastedCostPkr) - Number(a.wastedCostPkr) || a.product.localeCompare(b.product));
    const bought = items.reduce((s, r) => s + r.seatsBought, 0);
    const unused = items.reduce((s, r) => s + r.unusedSeats, 0);
    return {
      currency: 'PKR',
      reclaimDays: days,
      items,
      totals: {
        seatsBought: bought,
        unusedSeats: unused,
        unusedPercent: bought > 0 ? Math.round((unused / bought) * 1000) / 10 : 0,
        wastedCostPkr: money(items.reduce((s, r) => s + Number(r.wastedCostPkr), 0)),
        idleSeats: items.reduce((s, r) => s + r.idleSeats, 0),
      },
    };
  }

  /** `GET /reports/license-renewals?days=60`: renewals due, with the cost at stake. */
  async renewalsDue(q: FlatQuery, p: Principal) {
    this.gate(p);
    const f = parseFilters(q as unknown as Record<string, unknown>, ['days']);
    const days = f.days ? Number(f.days[0]) : 60;
    if (!Number.isInteger(days) || days < 1 || days > 730) throw new ApiError('INVALID_FILTER', 'filter[days] must be 1 to 730', { field: 'filter[days]' });
    const today = this.licenses.today();
    const lics = await this.db.softwareLicense.findMany({
      where: { archivedAt: null, renewalDate: { not: null, lte: new Date(`${this.licenses.inDays(days)}T00:00:00Z`) } },
      include: { owner: { select: { id: true, name: true } } },
      orderBy: [{ renewalDate: 'asc' }, { name: 'asc' }],
    });
    const items = lics.map((l) => {
      const c = licenseCost({
        licenseType: l.licenseType,
        billingCycle: l.billingCycle,
        seatsBought: l.seatsBought,
        costPerSeat: l.costPerSeat.toString(),
        currency: l.currency,
        exchangeRateToPkr: l.exchangeRateToPkr.toString(),
      });
      const day = dateOnly(l.renewalDate) as string;
      return {
        licenseId: l.id,
        product: l.name,
        renewalDate: day,
        daysToRenewal: daysBetween(today, day),
        autoRenew: l.autoRenew,
        status: l.status,
        owner: l.owner,
        seatsBought: l.seatsBought,
        annualCostPkr: c.annualCostPkr,
        expected: l.autoRenew ? 'RENEWS' : 'EXPIRES',
      };
    });
    return { days, items, totals: { count: items.length, annualCostPkr: money(items.reduce((s, r) => s + Number(r.annualCostPkr), 0)) } };
  }
}
