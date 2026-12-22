import { Injectable } from '@nestjs/common';
import { AssetAuditsService } from '../assets/asset-audits.service';
import { AssetPerm } from '../assets/asset-permissions';
import { AssetsService } from '../assets/assets.service';
import { AssignmentsService } from '../assets/assignments.service';
import { LabelsService } from '../assets/labels.service';
import { ClockService } from '../common/clock.service';
import type { Principal, Scope } from '../common/permissions';
import { PrismaService } from '../prisma/prisma.service';
import type { LocationRefs } from './seed-master.service';
import { ASSET_MODELS, CATEGORY_LEAVES, SEED_FAKER_SEED } from './seed.data';
import type { SeedMode } from './seed.options';

/** Assets per leaf category, exactly the counts of SRS 4.9.5 (small mode totals 120, full mode 1,200). */
const PLAN: Record<string, { small: number; full: number; pool?: [number, number] }> = {
  Monitor: { small: 28, full: 280 },
  'Desktop tower': { small: 14, full: 140 },
  Desk: { small: 14, full: 140 },
  Chair: { small: 14, full: 140 },
  Webcam: { small: 14, full: 140 },
  Headset: { small: 14, full: 140 },
  Laptop: { small: 8, full: 80, pool: [4, 20] },
  Mac: { small: 4, full: 12, pool: [2, 8] },
  'Air conditioner': { small: 4, full: 24 },
  'Water dispenser': { small: 2, full: 6 },
  'Router or switch': { small: 2, full: 36 },
  Printer: { small: 1, full: 6 },
  'Meeting room equipment': { small: 1, full: 16 },
  'Docking station': { small: 0, full: 40 },
};

/** Small deterministic generator (the seed must give the same data on every run, SRS 4.9). */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const iso = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86_400_000);

export interface SeedAssetInput {
  mode: SeedMode;
  /** `${leaf}|${model name}` to item model id (seedItemModels). */
  models: Record<string, string>;
  vendors: Record<string, string>;
  loc: LocationRefs;
  /** Demo user keys to ids (it, store, ...). */
  users: Record<string, string>;
}

/**
 * Assets, assignments and history for the demo, written through the same services the API uses, as the IT and Store
 * demo users (SRS 4.9: "calls the application services as the matching demo user"). Business dates reach the services
 * as ordinary body fields (purchase date, in-service date); audit and history rows carry the real time of the run.
 * Resumable: an interrupted run is continued from the point where it stopped.
 */
@Injectable()
export class SeedAssetsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly assets: AssetsService,
    private readonly assignments: AssignmentsService,
    private readonly audits: AssetAuditsService,
    private readonly labels: LabelsService,
    private readonly clock: ClockService,
  ) {}

  private principal(userId: string, name: string, roleCodes: string[], codes: readonly string[]): Principal {
    const scopes = new Map<string, Scope>(codes.map((c) => [c, 'ALL' as Scope]));
    return { userId, name, sessionId: null, permissions: new Set(codes), scopes, roleCodes };
  }

  async run(input: SeedAssetInput, log: (line: string) => void): Promise<{ created: number; skipped: boolean }> {
    const db = this.prisma.client;
    // Resumable: the plan below is deterministic, so an earlier, interrupted run is picked up where it stopped
    // (registered assets, assignments, the life events and the label sheets are each checked before they are redone).
    const existing = await db.asset.findMany({ select: { id: true, tag: true, itemModelId: true }, orderBy: { tag: 'asc' } });
    // A transactional reset gives every asset the same createdAt. Tags increase within
    // each category, so replay each model in tag order instead of sorting across categories.
    const byModel = new Map<string, typeof existing>();
    for (const asset of existing) {
      const group = byModel.get(asset.itemModelId) ?? [];
      group.push(asset);
      byModel.set(asset.itemModelId, group);
    }
    if (existing.length > 0) log(`seed: assets found from an earlier run (${existing.length}), continuing from there`);
    const full = input.mode === 'full';
    const rand = rng(SEED_FAKER_SEED);
    const now = this.clock.now();
    const codes = [...Object.values(AssetPerm), 'loans.manage'];
    const it = this.principal(input.users.it, 'IT Support', ['IT_ASSET_MANAGER'], codes);
    const store = this.principal(input.users.store, 'Store Keeper', ['ADMIN_STORE'], codes);
    const people = await db.user.findMany({ where: { status: 'ACTIVE' }, select: { id: true, name: true }, orderBy: { employeeCode: 'asc' } });
    const storeRoom = input.loc.rooms[1]?.Store ?? input.loc.rooms[1]?.['Open Office'] ?? input.loc.floors[1];
    const rooms = Object.values(input.loc.rooms).flatMap((r) => Object.values(r));
    const vendorIds = Object.values(input.vendors);
    const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)];

    // 1. the register, category by category
    interface Planned {
      id: string;
      tag: string;
      leaf: string;
      principal: Principal;
      wantStatus: 'ORDERED' | 'IN_STOCK' | 'ASSIGNED';
      noWipe: boolean;
    }
    const planned: Planned[] = [];
    let serialNo = 0;
    let soonWarranty = full ? 6 : 2;
    let ordered = full ? 12 : 2;
    for (const [leaf, n] of Object.entries(PLAN)) {
      const models = ASSET_MODELS.filter((m) => m.leaf === leaf && (full || m.small));
      const count = full ? n.full : n.small;
      if (count === 0 || models.length === 0) continue;
      const cat = CATEGORY_LEAVES.find((c) => c.path[c.path.length - 1] === leaf);
      const principal = cat?.managedBy === 'ADMIN_STORE' ? store : it;
      const poolCount = n.pool ? n.pool[full ? 1 : 0] : 0;
      for (let i = 0; i < count; i++) {
        const m = models[i % models.length];
        const modelId = input.models[`${m.leaf}|${m.name}`];
        const ageDays = 30 + Math.floor(rand() * 1400);
        const purchase = addDays(now, -ageDays);
        const cost = Math.round((m.cost * (0.92 + rand() * 0.16)) / 100) * 100;
        const isPool = i < poolCount;
        const isOrdered = !isPool && ordered > 0 && leaf === 'Monitor' && i % 7 === 3 && ordered-- > 0;
        const wantStatus: Planned['wantStatus'] = isOrdered ? 'ORDERED' : isPool || rand() < (full ? 0.2 : 0.22) ? 'IN_STOCK' : 'ASSIGNED';
        let warrantyEnd = addDays(purchase, 365 * (1 + Math.floor(rand() * 3)));
        if (soonWarranty > 0 && !isOrdered && i % 5 === 1 && warrantyEnd > now) {
          warrantyEnd = addDays(now, 5 + Math.floor(rand() * 24));
          soonWarranty--;
        }
        if (warrantyEnd < purchase) warrantyEnd = purchase;
        const body = {
          itemModelId: modelId,
          serial: m.serialised ? `SN-${cat?.prefix ?? leaf.slice(0, 3).toUpperCase()}-${String(++serialNo).padStart(5, '0')}` : undefined,
          status: isOrdered ? ('ORDERED' as const) : ('IN_STOCK' as const),
          condition: (isOrdered || ageDays < 120 ? 'NEW' : 'GOOD') as 'NEW' | 'GOOD',
          locationId: wantStatus === 'ASSIGNED' ? pick(rooms) : storeRoom,
          purchaseDate: isOrdered ? iso(now) : iso(purchase),
          purchaseCost: cost.toFixed(2),
          currency: 'PKR',
          vendorId: vendorIds.length ? pick(vendorIds) : undefined,
          invoiceRef: `INV-${2022 + Math.floor(rand() * 5)}-${String(1000 + Math.floor(rand() * 8999))}`,
          warrantyEnd: iso(warrantyEnd),
          inServiceDate: isOrdered ? undefined : iso(addDays(purchase, 3 + Math.floor(rand() * 8))),
          isLoanPool: isPool || undefined,
          taxAmount: Math.round(cost * 0.18).toFixed(2),
          customFields: {},
        };
        if (isOrdered) {
          delete (body as Record<string, unknown>).warrantyEnd;
          delete (body as Record<string, unknown>).invoiceRef;
        }
        const prior = byModel.get(modelId)?.shift();
        const created = prior ?? ((await this.assets.create(body, principal)) as { id: string; tag: string });
        if (!prior && planned.length % 25 === 24) log(`seed: assets ${planned.length + 1} registered so far`);
        planned.push({ id: created.id, tag: created.tag, leaf, principal, wantStatus, noWipe: !(cat?.wipe ?? false) });
      }
    }
    log(`seed: assets ${planned.length} registered`);

    // 2. assignments: a person each, round robin, acknowledged for a share of them
    const holders = people.length ? people : [{ id: it.userId, name: 'IT' }];
    let h = 0;
    let assigned = 0;
    const assignedList: { asset: Planned; assignmentId: string; userId: string }[] = [];
    const doneAssignments = new Map<string, { id: string; userId: string | null }>();
    for (const a of await db.assignment.findMany({ select: { id: true, assetId: true, userId: true }, orderBy: { createdAt: 'asc' } })) {
      if (!doneAssignments.has(a.assetId)) doneAssignments.set(a.assetId, { id: a.id, userId: a.userId });
    }
    for (const p of planned) {
      if (p.wantStatus !== 'ASSIGNED') continue;
      const person = holders[h++ % holders.length];
      const before = doneAssignments.get(p.id);
      if (before) {
        // already assigned by an earlier run: keep the random sequence in step, change nothing
        rand();
        assignedList.push({ asset: p, assignmentId: before.id, userId: before.userId ?? person.id });
        continue;
      }
      const a = await this.assignments.assign(p.id, { userId: person.id, conditionOut: 'GOOD', note: 'Issued from the store' }, p.principal);
      assigned++;
      if (assigned % 25 === 0) log(`seed: assignments ${assigned} so far`);
      assignedList.push({ asset: p, assignmentId: a.id, userId: person.id });
      if (rand() < 0.65) {
        const holder = this.principal(person.id, person.name, ['EMPLOYEE'], [AssetPerm.READ]);
        await this.assignments.acknowledge(p.id, { condition: 'GOOD' }, holder);
      }
    }
    log(`seed: assignments ${assigned} created`);

    // 3. Transfers, moves, a void and damaged returns. Loss is seeded with its write-off.
    const nTransfers = full ? 4 : 1;
    const nMoves = full ? 4 : 1;
    const nDamaged = full ? 3 : 1;
    const transferReason = 'Handed over to a colleague after a team change';
    const moveReason = 'Moved to the floor that needs spares';
    const voidReason = 'Assigned to the wrong person by mistake';
    const damagedNote = 'Cracked casing reported at the desk';
    const voidHistory = `Assignment voided: ${voidReason}`;
    const damagedHistory = `Return RETURNED: ${damagedNote}`;
    const history = await db.assetHistory.findMany({ where: { reason: { in: [transferReason, moveReason, voidHistory, damagedHistory] } }, select: { assetId: true, reason: true } });
    const done = new Set(history.map(({ assetId, reason }) => `${assetId}:${reason}`));
    const pool = assignedList.filter((x) => x.asset.noWipe);
    for (let i = 0; i < nTransfers && i < pool.length; i++) {
      const from = pool[i];
      const to = holders[(h + i * 3 + 1) % holders.length];
      if (to.id === from.userId || done.has(`${from.asset.id}:${transferReason}`)) continue;
      await this.assignments.transfer(from.asset.id, { toUserId: to.id, reason: transferReason }, from.asset.principal);
    }
    const idle = planned.filter((p) => p.wantStatus === 'IN_STOCK');
    for (let i = 0; i < nMoves && i < idle.length; i++) {
      const locationId = pick(rooms.filter((r) => r !== storeRoom));
      if (!done.has(`${idle[i].id}:${moveReason}`)) await this.assets.move(idle[i].id, { locationId, reason: moveReason }, idle[i].principal);
    }
    const voidable = pool[nTransfers];
    if (voidable && !done.has(`${voidable.asset.id}:${voidHistory}`)) {
      await this.assignments.void(voidable.assignmentId, voidReason, voidable.asset.principal);
    }
    const damaged = pool.filter((x) => x !== voidable).slice(nTransfers + 1, nTransfers + 1 + nDamaged);
    for (const d of damaged) {
      if (!done.has(`${d.asset.id}:${damagedHistory}`)) await this.assignments.returnAsset(d.asset.id, { conditionIn: 'DAMAGED', note: damagedNote }, d.asset.principal);
    }

    // 4. labels for most of the register, then one physical audit of a room
    // Small sheets (24 labels, one A4 page each): every sheet is one transaction with one audit row per asset, so a
    // high-latency database never needs a long transaction, and a re-run skips the assets that already have a label.
    const printed = new Set((await db.asset.findMany({ where: { labelPrintCount: { gt: 0 } }, select: { id: true } })).map((a) => a.id));
    const toLabel = planned.slice(0, Math.floor(planned.length * 0.7)).filter((p) => !printed.has(p.id));
    for (let i = 0; i < toLabel.length; i += 24) {
      await this.labels.print({ ids: toLabel.slice(i, i + 24).map((p) => p.id), layout: 'A4-3x8' }, it);
      log(`seed: labels ${Math.min(i + 24, toLabel.length)} of ${toLabel.length}`);
    }
    if ((await db.assetAudit.count()) > 0) {
      log('seed: physical audit already present');
      return { created: planned.length, skipped: false };
    }
    const roomId = input.loc.rooms[1]?.['Open Office A'] ?? input.loc.rooms[1]?.['Open Office'] ?? input.loc.floors[1];
    const audit = await this.audits.open({ locationId: roomId, note: 'Seed: opening count' }, it);
    const here = await db.asset.findMany({ where: { locationId: roomId }, select: { tag: true }, take: 12, orderBy: { tag: 'asc' } });
    for (const a of here.slice(0, Math.max(0, here.length - 1))) await this.audits.scan(audit.id, { tag: a.tag, scannedLocationId: roomId }, it);
    await this.audits.close(audit.id, it);

    const counts = await db.asset.groupBy({ by: ['status'], _count: true });
    log(`seed: assets by status ${counts.map((c: { status: string; _count: number }) => `${c.status} ${c._count}`).join(', ')}`);
    return { created: planned.length, skipped: false };
  }
}
