import { Injectable } from '@nestjs/common';
import { AssetPerm } from '../assets/asset-permissions';
import { AssetsService } from '../assets/assets.service';
import { ClockService } from '../common/clock.service';
import type { Principal, Scope } from '../common/permissions';
import { MaintenanceJobsService } from '../maintenance/maintenance-jobs.service';
import { SchedulesService } from '../maintenance/schedules.service';
import { TicketsService } from '../maintenance/tickets.service';
import { PrismaService } from '../prisma/prisma.service';
import { ASSET_MODELS } from './seed.data';

const DAY = 86_400_000;
const WORK_HOUR_UTC = 6; // 11:00 in Karachi

export interface SeedMaintenanceInput {
  /** `${leaf}|${model name}` to item model id. */
  models: Record<string, string>;
  /** Demo user keys to ids. */
  users: Record<string, string>;
}

/**
 * Maintenance for the demo (SRS 4.9.12 "Tickets"): tickets in every status written through the ticket service with the
 * clock set to the business day, one IN_REPAIR with a loaner, a warranty claim at a vendor, a resolved ticket that
 * recommends retirement, an auto-closed and a cancelled ticket, a preventive ticket raised by the schedule job from an
 * AC service schedule, and four schedules. Resumable: each scenario is found by its title and continued from its status.
 */
@Injectable()
export class SeedMaintenanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: ClockService,
    private readonly tickets: TicketsService,
    private readonly schedules: SchedulesService,
    private readonly jobs: MaintenanceJobsService,
    private readonly assets: AssetsService,
  ) {}

  private get db() {
    return this.prisma.client;
  }

  private principal(userId: string, name: string, roleCodes: string[], codes: readonly string[], scope: Scope): Principal {
    return { userId, name, sessionId: null, permissions: new Set(codes), scopes: new Map(codes.map((c) => [c, scope])), roleCodes };
  }

  private at<T>(daysAgo: number, fn: () => Promise<T>): Promise<T> {
    const d = new Date(this.clock.now().getTime() - daysAgo * DAY);
    d.setUTCHours(WORK_HOUR_UTC, 0, 0, 0);
    return this.clock.runAt(d, fn);
  }

  async run(input: SeedMaintenanceInput, log: (line: string) => void): Promise<{ tickets: number; skipped: boolean }> {
    const u = input.users;
    if (!u.it) return { tickets: 0, skipped: true };
    const seededBefore = (await this.db.maintenanceTicket.count()) + (await this.db.maintenanceSchedule.count());
    const manage = this.principal(
      u.it,
      'IT Support',
      ['IT_ASSET_MANAGER', 'ADMIN_STORE'],
      ['tickets.create', 'tickets.read', 'tickets.manage', AssetPerm.READ, AssetPerm.UPDATE, AssetPerm.COST_READ, 'assets.assign'],
      'ALL',
    );
    const holderOf = (userId: string, name: string) => this.principal(userId, name, ['EMPLOYEE'], ['tickets.create', 'tickets.read', AssetPerm.READ], 'OWN');
    const busy = new Set((await this.db.user.findMany({ where: { email: { in: ['leaver', 'mover'].map((k) => `${k}@outfitted.demo`) } }, select: { id: true } })).map((x) => x.id));

    const free = async (leaves: string[], excl: Set<string>, extra: Record<string, unknown> = {}) => {
      const rows = await this.db.asset.findMany({
        where: { status: 'ASSIGNED', isLoanPool: false, disposalPending: false, currentHolderId: { not: null, notIn: [...busy] }, itemModel: { category: { name: { in: leaves } } }, ...extra },
        select: { id: true, tag: true, currentHolderId: true, currentHolder: { select: { name: true } }, purchaseCost: true, warrantyEnd: true },
        orderBy: { tag: 'asc' },
      });
      const open = new Set((await this.db.maintenanceTicket.findMany({ where: { status: { in: ['OPEN', 'IN_PROGRESS', 'WAITING_VENDOR'] } }, select: { assetId: true } })).map((t) => t.assetId));
      return rows.filter((r) => !excl.has(r.id) && !open.has(r.id));
    };
    const used = new Set<string>();
    const known = async (title: string) => this.db.maintenanceTicket.findFirst({ where: { title }, select: { id: true, status: true, assetId: true } });
    const open = async (title: string, assetId: string, by: Principal, daysAgo: number, description: string, priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT') => {
      const r = (await this.at(daysAgo, () => this.tickets.create({ assetId, title, description, priority }, by))) as { id: string };
      return r.id;
    };
    const patch = (id: string, daysAgo: number, body: Parameters<TicketsService['update']>[1]) => this.at(daysAgo, () => this.tickets.update(id, body, manage));
    let count = 0;

    // 1. Monitor flicker, OPEN with its holder, filed this morning.
    {
      const title = 'Monitor flickers after wake from sleep';
      let t = await known(title);
      if (!t) {
        const [a] = await free(['Monitor'], used);
        if (a?.currentHolderId) {
          t = {
            id: await open(
              title,
              a.id,
              holderOf(a.currentHolderId, a.currentHolder?.name ?? 'Holder'),
              1,
              'The screen flickers for a few seconds and goes black after the laptop wakes from sleep. Happens daily.',
              'MEDIUM',
            ),
            status: 'OPEN',
            assetId: a.id,
          };
          count++;
        }
      }
      if (t) used.add(t.assetId);
    }

    // 2. A laptop fault IN_PROGRESS with a loaner issued to the holder.
    {
      const title = 'Laptop keyboard keys not responding';
      let t = await known(title);
      if (!t) {
        const [a] = await free(['Laptop', 'Mac', 'Desktop tower'], used);
        if (a?.currentHolderId) {
          const id = await open(
            title,
            a.id,
            holderOf(a.currentHolderId, a.currentHolder?.name ?? 'Holder'),
            6,
            'Several keys on the left side of the keyboard stopped responding after a coffee spill near the desk.',
            'HIGH',
          );
          t = { id, status: 'OPEN', assetId: a.id };
          count++;
        }
      }
      if (t) {
        used.add(t.assetId);
        if (t.status === 'OPEN') {
          await patch(t.id, 5, { status: 'IN_PROGRESS', assigneeId: u.it, diagnosis: 'Liquid damage on the keyboard flex cable. Needs a replacement keyboard.' });
          t.status = 'IN_PROGRESS';
        }
        const full = await this.db.maintenanceTicket.findUnique({ where: { id: t.id }, select: { loanerAssetId: true } });
        if (!full?.loanerAssetId) {
          let spare = await this.db.asset.findFirst({
            where: { status: 'IN_STOCK', isLoanPool: false, disposalPending: false, itemModel: { category: { name: 'Laptop' } }, assignmentsByAsset: { none: { returnedAt: null } } },
            select: { id: true },
            orderBy: { tag: 'asc' },
          });
          if (!spare) {
            const m = ASSET_MODELS.find((x) => x.leaf === 'Laptop' && x.small);
            const modelId = m ? input.models[`${m.leaf}|${m.name}`] : undefined;
            const store = await this.db.asset.findFirst({ where: { status: 'IN_STOCK', locationId: { not: null } }, select: { locationId: true } });
            if (modelId && store?.locationId) {
              const created = (await this.assets.create(
                {
                  itemModelId: modelId,
                  locationId: store.locationId,
                  serial: 'SN-LAP-LOANER-1',
                  status: 'IN_STOCK',
                  condition: 'GOOD',
                  purchaseDate: new Date(this.clock.now().getTime() - 400 * DAY).toISOString().slice(0, 10),
                  purchaseCost: '210000.00',
                  currency: 'PKR',
                  inServiceDate: new Date(this.clock.now().getTime() - 390 * DAY).toISOString().slice(0, 10),
                  customFields: {},
                },
                manage,
              )) as { id: string };
              spare = { id: created.id };
            }
          }
          if (spare) await this.at(5, () => this.tickets.issueLoaner(t.id, spare.id, manage));
          else log('seed: no spare laptop for a loaner, loaner step skipped');
        }
      }
    }

    // 3. An AC under warranty, sent to the repair shop with a warranty claim.
    {
      const title = 'Air conditioner not cooling, compressor fault';
      let t = await known(title);
      if (!t) {
        const ac = await this.db.asset.findFirst({
          where: { itemModel: { category: { name: 'Air conditioner' } }, status: { in: ['IN_STOCK', 'ASSIGNED'] } },
          select: { id: true, warrantyEnd: true },
          orderBy: { tag: 'asc' },
        });
        if (ac) {
          const end = new Date(this.clock.now().getTime() + 200 * DAY).toISOString().slice(0, 10);
          if (!ac.warrantyEnd || ac.warrantyEnd < this.clock.now()) await this.assets.update(ac.id, { warrantyEnd: end }, manage);
          t = { id: await open(title, ac.id, manage, 12, 'The split AC in the meeting room blows warm air and the outdoor unit trips every few minutes.', 'HIGH'), status: 'OPEN', assetId: ac.id };
          count++;
        }
      }
      if (t) {
        used.add(t.assetId);
        if (t.status === 'OPEN') {
          const vendor = await this.db.vendor.findFirst({ where: { isRepairShop: true, name: 'CoolAir Services' }, select: { id: true } });
          await patch(t.id, 11, { status: 'IN_PROGRESS', assigneeId: u.it, diagnosis: 'Compressor capacitor failure suspected. Covered by the supplier warranty.' });
          if (vendor) await patch(t.id, 10, { status: 'WAITING_VENDOR', vendorId: vendor.id, warrantyClaim: true, warrantyClaimRef: 'CLM-2026-0412', downtimeHours: '72' });
        }
      }
    }

    // 4. RESOLVED with a retirement recommendation: the asset stays IN_REPAIR until IT decides.
    {
      const title = 'Monitor panel damaged, repeated repairs';
      let t = await known(title);
      if (!t) {
        const [a] = await free(['Monitor', 'Webcam', 'Headset'], used);
        if (a?.currentHolderId) {
          t = {
            id: await open(
              title,
              a.id,
              holderOf(a.currentHolderId, a.currentHolder?.name ?? 'Holder'),
              9,
              'Vertical lines across the panel and the backlight has gone uneven. This is the second time this year.',
              'MEDIUM',
            ),
            status: 'OPEN',
            assetId: a.id,
          };
          const cost = Number(a.purchaseCost ?? 0);
          (t as { cost?: number }).cost = cost;
          count++;
        }
      }
      if (t) {
        used.add(t.assetId);
        if (t.status === 'OPEN' || t.status === 'IN_PROGRESS') {
          const asset = await this.db.asset.findUnique({ where: { id: t.assetId }, select: { purchaseCost: true } });
          const cost = Number(asset?.purchaseCost ?? 40000);
          const parts = Math.max(1000, Math.round(cost * 0.65));
          if (t.status === 'OPEN') await patch(t.id, 8, { status: 'IN_PROGRESS', assigneeId: u.it });
          await patch(t.id, 2, {
            status: 'RESOLVED',
            resolution: 'Replaced the panel and the backlight strip. The repair costs more than half of what the monitor is worth now.',
            partsCost: parts.toFixed(2),
            labourCost: '1500.00',
            downtimeHours: '30',
          });
        }
      }
    }

    // 5. RESOLVED yesterday: the daily job closes it in three days. Reporter and holder were told.
    {
      const title = 'Headset microphone has no input';
      let t = await known(title);
      if (!t) {
        const [a] = await free(['Headset', 'Webcam', 'Monitor'], used);
        if (a?.currentHolderId) {
          t = {
            id: await open(title, a.id, holderOf(a.currentHolderId, a.currentHolder?.name ?? 'Holder'), 4, 'Colleagues cannot hear me on calls although the headset shows as connected.', 'LOW'),
            status: 'OPEN',
            assetId: a.id,
          };
          count++;
        }
      }
      if (t) {
        used.add(t.assetId);
        if (t.status === 'OPEN') {
          await patch(t.id, 3, { status: 'IN_PROGRESS', assigneeId: u.it });
          await patch(t.id, 1, {
            status: 'RESOLVED',
            resolution: 'Replaced the boom microphone cable. Tested on a call.',
            partsCost: '800.00',
            labourCost: '0.00',
            returnTo: 'HOLDER',
            downtimeHours: '4',
          });
        }
      }
    }

    // 6. A CLOSED ticket from last month, with cost and downtime.
    {
      const title = 'Docking station drops the display';
      let t = await known(title);
      if (!t) {
        const [a] = await free(['Desktop tower', 'Laptop', 'Monitor', 'Webcam', 'Headset'], used);
        if (a?.currentHolderId) {
          t = {
            id: await open(
              title,
              a.id,
              holderOf(a.currentHolderId, a.currentHolder?.name ?? 'Holder'),
              40,
              'The external display drops every few minutes when the laptop sits on the docking station.',
              'MEDIUM',
            ),
            status: 'OPEN',
            assetId: a.id,
          };
          count++;
        }
      }
      if (t) {
        used.add(t.assetId);
        if (t.status === 'OPEN') {
          await patch(t.id, 39, { status: 'IN_PROGRESS', assigneeId: u.it });
          await patch(t.id, 36, {
            status: 'RESOLVED',
            resolution: 'Updated the dock firmware and swapped the power brick.',
            partsCost: '2500.00',
            labourCost: '500.00',
            returnTo: 'HOLDER',
            downtimeHours: '16',
          });
          t.status = 'RESOLVED';
        }
        if (t.status === 'RESOLVED') await this.at(33, () => this.tickets.close(t.id, {}, manage));
      }
    }

    // 7. A CANCELLED ticket (reported on the wrong asset).
    {
      const title = 'Printer jams on every tray';
      let t = await known(title);
      if (!t) {
        const printer = await this.db.asset.findFirst({
          where: { itemModel: { category: { name: 'Printer' } }, status: { in: ['IN_STOCK', 'ASSIGNED'] } },
          select: { id: true },
          orderBy: { tag: 'asc' },
        });
        const [a] = printer ? [printer] : await free(['Webcam', 'Headset'], used);
        if (a) {
          t = { id: await open(title, a.id, manage, 20, 'The printer jams on every tray since the new paper was loaded.', 'LOW'), status: 'OPEN', assetId: a.id };
          count++;
        }
      }
      if (t?.status === 'OPEN') await this.at(19, () => this.tickets.cancel(t.id, { reason: 'The jam was caused by wet paper and cleared by the office boy' }, manage));
    }
    log(`seed: tickets ${count} created`);

    // 8. Preventive schedules, then the job raises the AC service ticket that is due.
    const today = this.clock.now().toISOString().slice(0, 10);
    const addDays = (n: number) => new Date(this.clock.now().getTime() + n * DAY).toISOString().slice(0, 10);
    const categoryOf = async (name: string) => this.db.category.findFirst({ where: { name }, select: { id: true } });
    const ensureSchedule = async (title: string, body: Omit<Parameters<SchedulesService['create']>[0], 'title'>, paused = false) => {
      if (await this.db.maintenanceSchedule.findFirst({ where: { title }, select: { id: true } })) return;
      const s = await this.schedules.create({ title, ...body });
      if (paused) await this.schedules.update(s.id, { active: false });
    };
    const ac = await categoryOf('Air conditioner');
    const lap = await categoryOf('Laptop');
    const wtr = await categoryOf('Water dispenser');
    const net = await categoryOf('Router or switch');
    if (ac)
      await ensureSchedule('Quarterly air conditioner service', {
        categoryId: ac.id,
        checklist: 'Clean the filters\nCheck gas pressure\nInspect the drain pipe\nTest the thermostat',
        intervalDays: 90,
        nextDueDate: addDays(2),
        leadDays: 3,
        priority: 'MEDIUM',
        assigneeId: u.store ?? u.it,
      });
    if (lap)
      await ensureSchedule('Laptop battery and fan check', {
        categoryId: lap.id,
        checklist: 'Run the battery report\nBlow out the fan vents\nCheck the charger',
        intervalDays: 180,
        nextDueDate: addDays(45),
        leadDays: 7,
        priority: 'LOW',
        assigneeId: u.it,
      });
    if (wtr)
      await ensureSchedule(
        'Water dispenser descaling',
        { categoryId: wtr.id, checklist: 'Drain and descale the tank\nReplace the filter', intervalDays: 60, nextDueDate: addDays(20), leadDays: 3, priority: 'LOW' },
        true,
      );
    if (net)
      await ensureSchedule('Network device firmware review', {
        categoryId: net.id,
        checklist: 'Check the vendor site for firmware\nBack up the configuration first',
        intervalDays: 120,
        nextDueDate: addDays(9),
        leadDays: 3,
        priority: 'MEDIUM',
        assigneeId: u.it,
      });
    // A second seed run changes nothing, so the jobs (which write a job.run audit row each) run only after new data.
    if ((await this.db.maintenanceTicket.count()) + (await this.db.maintenanceSchedule.count()) === seededBefore) return { tickets: count, skipped: false };
    const raised = await this.jobs.runSchedules({ trigger: 'SCHEDULE', asOf: today });
    log(`seed: maintenance-schedules job ${raised.status}: ${raised.itemsCreated} preventive tickets raised`);
    const closed = await this.jobs.runAutoClose({ trigger: 'SCHEDULE', asOf: today });
    log(`seed: ticket-auto-close job ${closed.status}: ${closed.itemsCreated} closed`);
    return { tickets: count, skipped: false };
  }
}
