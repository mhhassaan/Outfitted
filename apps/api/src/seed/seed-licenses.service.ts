import { Injectable } from '@nestjs/common';
import { PermissionCacheService } from '../auth/permission-cache.service';
import { ClockService } from '../common/clock.service';
import type { Principal, Scope } from '../common/permissions';
import { LicenseReclaimService } from '../licenses/license-reclaim.service';
import { LicenseRenewalsService } from '../licenses/license-renewals.service';
import { LicenseSeatsService } from '../licenses/license-seats.service';
import { LicensesService } from '../licenses/licenses.service';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { rng } from './seed-people';
import { DEMO_DOMAIN, SEED_FAKER_SEED } from './seed.data';
import type { SeedMode } from './seed.options';

const DAY = 86_400_000;
const PRODUCT = ['ENG', 'PRD', 'DSN', 'QA'];
const iso = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * DAY);

type Pool = 'product' | 'all' | 'eng-qa' | 'design' | 'finance-tech' | 'product-it';
interface Def {
  name: string;
  type: 'PER_SEAT' | 'SERVER' | 'USAGE_BASED';
  billing: 'MONTHLY' | 'YEARLY';
  /** Cost per seat; for USAGE_BASED the monthly amount entered by hand. */
  cost: string;
  seats: { small: number; full: number };
  assigned: { small: number; full: number };
  /** Days from the run date, or 'monthly' for the next 1st. */
  renewal: number | 'monthly';
  autoRenew: boolean;
  pool: Pool;
  dept: string;
  vendor: 'CloudLicense Resellers' | 'Direct Software Vendors';
  admin: string;
  /** Created by the catalogue step already. */
  existing?: boolean;
}

/** SRS 4.9.7. Claude Code and VPS are created with the kit catalogue; here they only get an owner and their seats. */
const DEFS: readonly Def[] = [
  {
    name: 'Claude Code',
    type: 'PER_SEAT',
    billing: 'MONTHLY',
    cost: '100',
    seats: { small: 20, full: 105 },
    assigned: { small: 19, full: 103 },
    renewal: 'monthly',
    autoRenew: true,
    pool: 'product',
    dept: 'ENG',
    vendor: 'Direct Software Vendors',
    admin: 'it-admin@outfitted.demo',
    existing: true,
  },
  {
    name: 'VPS',
    type: 'SERVER',
    billing: 'MONTHLY',
    cost: '12',
    seats: { small: 20, full: 105 },
    assigned: { small: 19, full: 103 },
    renewal: 'monthly',
    autoRenew: true,
    pool: 'product',
    dept: 'ENG',
    vendor: 'Direct Software Vendors',
    admin: 'infra@outfitted.demo',
    existing: true,
  },
  {
    name: 'Jira',
    type: 'PER_SEAT',
    billing: 'YEARLY',
    cost: '85',
    seats: { small: 18, full: 100 },
    assigned: { small: 17, full: 98 },
    renewal: 25,
    autoRenew: true,
    pool: 'product-it',
    dept: 'ENG',
    vendor: 'CloudLicense Resellers',
    admin: 'jira-admin@outfitted.demo',
  },
  {
    name: 'Confluence',
    type: 'PER_SEAT',
    billing: 'YEARLY',
    cost: '60',
    seats: { small: 18, full: 100 },
    assigned: { small: 18, full: 96 },
    renewal: 25,
    autoRenew: true,
    pool: 'product-it',
    dept: 'ENG',
    vendor: 'CloudLicense Resellers',
    admin: 'jira-admin@outfitted.demo',
  },
  {
    name: 'Slack',
    type: 'PER_SEAT',
    billing: 'MONTHLY',
    cost: '8.75',
    seats: { small: 30, full: 150 },
    assigned: { small: 30, full: 150 },
    renewal: 'monthly',
    autoRenew: true,
    pool: 'all',
    dept: 'IT',
    vendor: 'Direct Software Vendors',
    admin: 'it-admin@outfitted.demo',
  },
  {
    name: 'Stripe',
    type: 'USAGE_BASED',
    billing: 'MONTHLY',
    cost: '0',
    seats: { small: 3, full: 3 },
    assigned: { small: 3, full: 3 },
    renewal: 'monthly',
    autoRenew: true,
    pool: 'finance-tech',
    dept: 'FIN',
    vendor: 'Direct Software Vendors',
    admin: 'finance@outfitted.demo',
  },
  {
    name: 'GitHub',
    type: 'PER_SEAT',
    billing: 'YEARLY',
    cost: '48',
    seats: { small: 14, full: 80 },
    assigned: { small: 13, full: 78 },
    renewal: 6,
    autoRenew: false,
    pool: 'eng-qa',
    dept: 'ENG',
    vendor: 'Direct Software Vendors',
    admin: 'github-owner@outfitted.demo',
  },
  {
    name: 'Figma',
    type: 'PER_SEAT',
    billing: 'MONTHLY',
    cost: '15',
    seats: { small: 4, full: 15 },
    assigned: { small: 4, full: 15 },
    renewal: 'monthly',
    autoRenew: true,
    pool: 'design',
    dept: 'DSN',
    vendor: 'CloudLicense Resellers',
    admin: 'design-admin@outfitted.demo',
  },
  {
    name: 'Google Workspace',
    type: 'PER_SEAT',
    billing: 'MONTHLY',
    cost: '7.20',
    seats: { small: 30, full: 150 },
    assigned: { small: 30, full: 150 },
    renewal: 'monthly',
    autoRenew: true,
    pool: 'all',
    dept: 'IT',
    vendor: 'CloudLicense Resellers',
    admin: 'workspace-admin@outfitted.demo',
  },
  {
    name: '1Password',
    type: 'PER_SEAT',
    billing: 'YEARLY',
    cost: '36',
    seats: { small: 30, full: 150 },
    assigned: { small: 29, full: 146 },
    renewal: 55,
    autoRenew: true,
    pool: 'all',
    dept: 'IT',
    vendor: 'CloudLicense Resellers',
    admin: 'it-admin@outfitted.demo',
  },
];

/**
 * Software subscriptions of SRS 4.9.7 for the demo: the eight products the kit catalogue does not create, owners for all ten,
 * every seat through the seat service (row lock, audit) with the assignment date of the person's joining, seat usage from a
 * CSV, the reclaim candidates, a notice, a revoke task and a reply (4.9 "Seat reclaim"), and one renewal waiting for the
 * Finance head. Dates are relative to the run date. Each step looks at what exists first, so a second run changes nothing.
 */
@Injectable()
export class SeedLicensesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: ClockService,
    private readonly cache: PermissionCacheService,
    private readonly settings: SettingsService,
    private readonly licenses: LicensesService,
    private readonly seats: LicenseSeatsService,
    private readonly reclaim: LicenseReclaimService,
    private readonly renewals: LicenseRenewalsService,
  ) {}

  private get db() {
    return this.prisma.client;
  }

  private async principalOf(userId: string): Promise<Principal> {
    const entry = await this.cache.get(userId);
    if (!entry) throw new Error(`seed licenses: user ${userId} not found`);
    const scopes = new Map<string, Scope>(entry.permissions);
    return { userId, name: entry.name, sessionId: null, permissions: new Set(scopes.keys()), scopes, roleCodes: entry.roles.map((r) => r.code) };
  }

  async run(mode: SeedMode, log: (line: string) => void): Promise<void> {
    if (mode === 'none') return;
    const key = mode === 'full' ? 'full' : 'small';
    const itUser = await this.db.user.findUnique({ where: { email: `it@${DEMO_DOMAIN}` }, select: { id: true } });
    if (!itUser) {
      log('seed: licenses skipped (no IT user)');
      return;
    }
    const it = await this.principalOf(itUser.id);
    const users = await this.db.user.findMany({
      where: { status: { not: 'INACTIVE' } },
      select: { id: true, email: true, employeeCode: true, joinedAt: true, department: { select: { code: true, id: true } } },
      orderBy: { employeeCode: 'asc' },
    });
    const deptByCode = new Map((await this.db.department.findMany({ select: { id: true, code: true } })).map((d) => [d.code, d.id]));
    const vendors = new Map((await this.db.vendor.findMany({ select: { id: true, name: true } })).map((v) => [v.name, v.id]));
    const category = await this.db.category.findFirst({ where: { name: 'Subscription', parent: { is: { name: 'Software' } } }, select: { id: true } });
    if (!category) {
      log('seed: licenses skipped (no Software > Subscription category)');
      return;
    }
    const now = this.clock.now();
    const today = iso(now);
    const nextFirst = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
    const byEmail = (local: string) => users.find((u) => u.email === `${local}@${DEMO_DOMAIN}`)?.id;

    let created = 0;
    let assignedTotal = 0;
    for (const def of DEFS) {
      const renewal = def.renewal === 'monthly' ? iso(nextFirst) : iso(addDays(now, def.renewal));
      const start = def.billing === 'YEARLY' ? iso(addDays(new Date(`${renewal}T00:00:00Z`), -365)) : iso(addDays(now, -150));
      let lic = await this.db.softwareLicense.findFirst({ where: { name: { equals: def.name, mode: 'insensitive' }, archivedAt: null }, select: { id: true, ownerId: true, autoRenew: true } });
      if (!lic) {
        await this.licenses.create(
          {
            name: def.name,
            categoryId: category.id,
            vendorId: vendors.get(def.vendor),
            licenseType: def.type,
            seatsBought: def.seats[key],
            costPerSeat: def.cost,
            currency: 'USD',
            exchangeRateToPkr: '280',
            billingCycle: def.billing,
            startDate: start,
            renewalDate: renewal,
            autoRenew: def.autoRenew,
            ownerId: itUser.id,
            costDepartmentId: deptByCode.get(def.dept),
            adminAccount: def.admin,
          },
          it,
        );
        created += 1;
        lic = await this.db.softwareLicense.findFirstOrThrow({ where: { name: { equals: def.name, mode: 'insensitive' }, archivedAt: null }, select: { id: true, ownerId: true, autoRenew: true } });
      } else if (!lic.ownerId) {
        await this.licenses.update(lic.id, { ownerId: itUser.id, costDepartmentId: deptByCode.get(def.dept), adminAccount: def.admin, vendorId: vendors.get(def.vendor) }, it);
      }
      assignedTotal += await this.fillSeats(lic.id, def, key, users, itUser.id, today, byEmail);
    }
    log(`seed: licenses ${created} created, ${assignedTotal} seats assigned`);

    await this.reclaimScenarios(it, users, today);
    await this.pendingRenewal(it, today);
  }

  /** Seats of one license up to the SRS count, each through the seat service with the date the person joined. */
  private async fillSeats(
    licenseId: string,
    def: Def,
    key: 'small' | 'full',
    users: { id: string; employeeCode: string; joinedAt: Date; department: { code: string } | null }[],
    byId: string,
    today: string,
    byEmail: (local: string) => string | undefined,
  ): Promise<number> {
    const lic = await this.db.softwareLicense.findUniqueOrThrow({ where: { id: licenseId }, select: { startDate: true, seatsBought: true, seatsAssigned: true } });
    const target = Math.min(def.assigned[key], lic.seatsBought);
    const in_ = (codes: string[]) => users.filter((u) => u.department && codes.includes(u.department.code));
    let pool = users;
    if (def.pool === 'product') pool = in_(PRODUCT);
    else if (def.pool === 'product-it') pool = in_([...PRODUCT, 'IT']);
    else if (def.pool === 'eng-qa') pool = in_(['ENG', 'QA']);
    else if (def.pool === 'design') pool = [...in_(['DSN']), ...in_(['PRD'])];
    else if (def.pool === 'finance-tech') pool = ['finance.head', 'finance', 'cto'].map((l) => users.find((u) => u.id === byEmail(l))).filter((u): u is NonNullable<typeof u> => !!u);
    const held = new Set((await this.db.licenseSeat.findMany({ where: { licenseId, revokedAt: null, userId: { not: null } }, select: { userId: true } })).map((s) => s.userId as string));
    let open = lic.seatsAssigned;
    let made = 0;
    for (const u of pool) {
      if (open >= target) break;
      if (held.has(u.id)) continue;
      if (u.joinedAt.toISOString().slice(0, 10) > today) continue; // a future joiner gets no seat yet
      const at = new Date(Math.max(u.joinedAt.getTime(), lic.startDate.getTime()) + 9 * 3_600_000);
      await this.clock.runAt(at, () => this.seats.assign({ licenseId, userId: u.id, performedById: byId, accessGranted: true, note: 'Seed', source: 'seed' }));
      open += 1;
      made += 1;
    }
    if (made > 0 || (await this.db.licenseSeat.count({ where: { licenseId, revokedAt: null, lastUsedAt: null } })) > 0) await this.seedUsage(licenseId, def.name, byId, today);
    return made;
  }

  /** Last used dates from a CSV (source CSV): most seats within the last 20 days. */
  private async seedUsage(licenseId: string, name: string, byId: string, today: string): Promise<void> {
    const rows = await this.db.licenseSeat.findMany({
      where: { licenseId, revokedAt: null, lastUsedAt: null, userId: { not: null } },
      select: { user: { select: { email: true } } },
      orderBy: { assignedAt: 'asc' },
    });
    if (rows.length === 0) return;
    const rand = rng(SEED_FAKER_SEED + name.length * 31 + rows.length);
    const principal = await this.principalOf(byId);
    const lines = rows.map((r) => `${r.user?.email},${iso(addDays(new Date(`${today}T00:00:00Z`), -Math.floor(rand() * 20)))}`);
    for (let i = 0; i < lines.length; i += 50) {
      const csv = Buffer.from(`email,lastUsedAt\n${lines.slice(i, i + 50).join('\n')}\n`, 'utf8');
      await this.seats.importUsage(licenseId, { buffer: csv, size: csv.length }, false, principal);
    }
  }

  /**
   * 4.9.7 and "Seat reclaim": four Jira seats (two in small mode) unused for 75 days, one with a notice sent 3 days ago, one with a
   * notice 13 days ago and the revoke task opened 5 days ago, and a Confluence seat whose holder answered "I still need it".
   */
  private async reclaimScenarios(it: Principal, users: { id: string; email: string; employeeCode: string }[], today: string): Promise<void> {
    const jira = await this.db.softwareLicense.findFirst({ where: { name: 'Jira', archivedAt: null }, select: { id: true } });
    if (!jira) return;
    const settingDays = await this.settings.get<number>('license.reclaimDays');
    const old = new Date(`${today}T00:00:00Z`);
    const idleCount = (await this.db.softwareLicense.findFirstOrThrow({ where: { id: jira.id }, select: { seatsBought: true } })).seatsBought >= 100 ? 4 : 2;
    const cutoff = new Date(this.clock.now().getTime() - settingDays * DAY);
    const alreadyIdle = await this.db.licenseSeat.count({ where: { licenseId: jira.id, revokedAt: null, lastUsedAt: { lt: cutoff } } });
    const demo = new Set(
      users
        .filter((u) => u.email.startsWith('employee@') || u.email.startsWith('lead@') || u.email.startsWith('designer@') || u.email.startsWith('leaver@') || u.email.startsWith('cto@'))
        .map((u) => u.id),
    );
    if (alreadyIdle < idleCount) {
      const pick = await this.db.licenseSeat.findMany({
        where: { licenseId: jira.id, revokedAt: null, userId: { notIn: [...demo] }, reclaimNoticeAt: null },
        select: { id: true, user: { select: { email: true } } },
        orderBy: [{ assignedAt: 'desc' }, { id: 'asc' }],
        take: idleCount - alreadyIdle,
      });
      // Older than the 20 day usage the seat got from the CSV: write them directly with the importer is not possible (it only moves
      // forward), so IT's manual "last used" is the path here, which also writes its audit row.
      for (const s of pick) await this.seats.setLastUsed(s.id, iso(addDays(old, -75)), it);
    }
    const candidates = await this.db.licenseSeat.findMany({
      where: { licenseId: jira.id, revokedAt: null, lastUsedAt: { lt: cutoff } },
      orderBy: [{ assignedAt: 'desc' }, { id: 'asc' }],
      select: { id: true, reclaimNoticeAt: true },
    });
    const [first, second] = candidates;
    if (first && !first.reclaimNoticeAt) await this.clock.runAt(addDays(this.clock.now(), -3), () => this.reclaim.sendNotice(first.id, 'Not used for over two months', it));
    if (second && !second.reclaimNoticeAt) {
      await this.clock.runAt(addDays(this.clock.now(), -13), () => this.reclaim.sendNotice(second.id, 'Not used for over two months', it));
      await this.clock.runAt(addDays(this.clock.now(), -5), () => this.prisma.runInTx(() => this.reclaim.openRevokeTasks()));
    }

    const conf = await this.db.softwareLicense.findFirst({ where: { name: 'Confluence', archivedAt: null }, select: { id: true } });
    if (!conf) return;
    if ((await this.db.licenseSeat.count({ where: { licenseId: conf.id, reclaimRepliedAt: { not: null } } })) > 0) return;
    const seat = await this.db.licenseSeat.findFirst({
      where: { licenseId: conf.id, revokedAt: null, userId: { notIn: [...demo] } },
      orderBy: [{ assignedAt: 'desc' }, { id: 'asc' }],
      select: { id: true, userId: true },
    });
    if (!seat?.userId) return;
    await this.seats.setLastUsed(seat.id, iso(addDays(old, -85)), it);
    await this.clock.runAt(addDays(this.clock.now(), -20), () => this.reclaim.sendNotice(seat.id, 'Not used for months', it));
    const holder = await this.principalOf(seat.userId);
    await this.clock.runAt(addDays(this.clock.now(), -16), () => this.reclaim.reply(seat.id, 'Still needed for the quarterly docs', holder));
  }

  /** One renewal of Jira above the approval amount, raised two days ago and waiting for the Finance head (FR-LIC-016). */
  private async pendingRenewal(it: Principal, today: string): Promise<void> {
    const jira = await this.db.softwareLicense.findFirst({ where: { name: 'Jira', archivedAt: null }, select: { id: true, renewalDate: true, seatsBought: true, costPerSeat: true } });
    if (!jira || !jira.renewalDate) return;
    if ((await this.db.licenseRenewal.count({ where: { licenseId: jira.id } })) > 0) return;
    const next = iso(addDays(jira.renewalDate, 365));
    const at = addDays(this.clock.now(), -2);
    await this.clock.runAt(at, () =>
      this.renewals.renew(
        jira.id,
        {
          newRenewalDate: next,
          seatsBought: jira.seatsBought + 5,
          costPerSeat: (Number(jira.costPerSeat) + 5).toFixed(2),
          note: `Vendor price rise of USD 5 a seat and five more seats for the new hires (${today})`,
        },
        it,
      ),
    );
  }
}
