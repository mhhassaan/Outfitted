import { Injectable } from '@nestjs/common';
import { AuditAction } from '../audit/audit-actions';
import { ClockService } from '../common/clock.service';
import { SeedRecorder } from './seed-recorder.service';
import { ASSET_MODELS, CATEGORY_LEAVES, CONSUMABLES, KITS, KIT_LICENSES, VENDORS, pick } from './seed.data';
import type { SeedMode } from './seed.options';

const dateOnly = (d: Date): Date => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));

/**
 * Catalogue rows the three kits need (4.9.9): item models, the two kit license products, kits, and the vendors
 * and consumable models of 4.9.6 and 4.9.8 as plain catalogue rows. No assets, stock or seats (later phases).
 */
@Injectable()
export class SeedCatalogueService {
  constructor(
    private readonly rec: SeedRecorder,
    private readonly clock: ClockService,
  ) {}

  async seedVendors(mode: SeedMode): Promise<Record<string, string>> {
    const ids: Record<string, string> = {};
    for (const v of VENDORS.filter((x) => mode === 'full' || x.small)) {
      const r = await this.rec.ensure(
        'vendor',
        () => this.rec.db.vendor.findFirst({ where: { name: { equals: v.name, mode: 'insensitive' }, archivedAt: null }, select: { id: true } }),
        () => this.rec.db.vendor.create({ data: { name: v.name, contactName: v.contact, notes: v.notes, isRepairShop: v.repair ?? false, paymentTerms: 'Net 30' }, select: { id: true } }),
        { action: AuditAction.MASTER_CREATE, entityType: 'vendor', after: { name: v.name, isRepairShop: v.repair ?? false } },
      );
      ids[v.name] = r.id;
    }
    return ids;
  }

  /** Item models: asset models (20 small, 30 full) and the 30 consumables. Returns "<leaf>|<name>" to id. */
  async seedItemModels(mode: SeedMode, categoryIds: Record<string, string>): Promise<Record<string, string>> {
    const ids: Record<string, string> = {};
    const leafPath = (leaf: string) => CATEGORY_LEAVES.find((c) => c.path[c.path.length - 1] === leaf)?.path.join('>') as string;
    const make = async (
      key: string,
      categoryId: string,
      data: { manufacturer: string | null; name: string; modelNumber: string | null; unit: string; isSerialised: boolean; cost: number; reorder?: number; pool?: boolean },
    ) => {
      const r = await this.rec.ensure(
        'itemModel',
        () => this.rec.db.itemModel.findFirst({ where: { categoryId, manufacturer: data.manufacturer, name: { equals: data.name, mode: 'insensitive' }, archivedAt: null }, select: { id: true } }),
        () =>
          this.rec.db.itemModel.create({
            data: {
              categoryId,
              manufacturer: data.manufacturer,
              name: data.name,
              modelNumber: data.modelNumber,
              unit: data.unit,
              isSerialised: data.isSerialised,
              defaultUnitCost: data.cost,
              reorderPoint: data.reorder ?? null,
              isLoanPoolModel: data.pool ?? false,
            },
            select: { id: true },
          }),
        {
          action: AuditAction.MASTER_CREATE,
          entityType: 'item_model',
          after: { category: key.split('|')[0], manufacturer: data.manufacturer, name: data.name, modelNumber: data.modelNumber, unit: data.unit, defaultUnitCost: data.cost },
        },
      );
      ids[key] = r.id;
    };
    // Mode none: only the first model of each leaf the kits name (4.9 "Modes"); no consumables.
    const kitLeaves = new Set(KITS.flatMap((k) => k.items.map((i) => i.leaf).filter((l): l is string => !!l)));
    const taken = new Set<string>();
    const wanted = ASSET_MODELS.filter((x) => {
      if (mode === 'full') return true;
      if (mode === 'small') return x.small;
      if (!kitLeaves.has(x.leaf) || taken.has(x.leaf)) return false;
      taken.add(x.leaf);
      return true;
    });
    for (const m of wanted) {
      const path = leafPath(m.leaf);
      await make(`${m.leaf}|${m.name}`, categoryIds[path], {
        manufacturer: m.manufacturer,
        name: m.name,
        modelNumber: m.modelNumber,
        unit: 'pcs',
        isSerialised: m.serialised,
        cost: m.cost,
        pool: m.leaf === 'Laptop' || m.leaf === 'Mac',
      });
    }
    for (const c of mode === 'none' ? [] : CONSUMABLES) {
      await make(`${c.group}|${c.name}`, categoryIds[`Consumables>${c.group}`], {
        manufacturer: null,
        name: c.name,
        modelNumber: null,
        unit: c.unit,
        isSerialised: false,
        cost: c.cost,
        reorder: c.reorder,
      });
    }
    return ids;
  }

  /** The kit license products (Claude Code, VPS): catalogue rows only, no seats assigned. */
  async seedKitLicenses(mode: SeedMode, categoryIds: Record<string, string>, renewalDate: Date): Promise<Record<string, string>> {
    const ids: Record<string, string> = {};
    const today = dateOnly(this.clock.now());
    for (const l of KIT_LICENSES) {
      const seats = mode === 'none' ? 0 : pick(l.seats, mode);
      const r = await this.rec.ensure(
        'license',
        () => this.rec.db.softwareLicense.findFirst({ where: { name: { equals: l.name, mode: 'insensitive' }, archivedAt: null }, select: { id: true } }),
        () =>
          this.rec.db.softwareLicense.create({
            data: {
              name: l.name,
              categoryId: categoryIds['Software>Subscription'],
              licenseType: l.type,
              seatsBought: seats,
              costPerSeat: l.costPerSeat,
              currency: 'USD',
              exchangeRateToPkr: 280,
              exchangeRateDate: today,
              billingCycle: 'MONTHLY',
              startDate: today,
              renewalDate,
              customFields: l.name === 'VPS' ? { ip_address: '10.0.0.10', region: 'Karachi', plan_tier: 'standard' } : {},
            },
            select: { id: true },
          }),
        {
          action: AuditAction.LICENSE_CREATE,
          entityType: 'software_license',
          after: { name: l.name, licenseType: l.type, seatsBought: seats, costPerSeat: l.costPerSeat, currency: 'USD', billingCycle: 'MONTHLY', seatsAssigned: 0 },
        },
      );
      ids[l.name] = r.id;
    }
    return ids;
  }

  async seedKits(modelIds: Record<string, string>, licenseIds: Record<string, string>): Promise<Record<string, string>> {
    const ids: Record<string, string> = {};
    for (const k of KITS) {
      const items = k.items.map((it) => {
        if (it.license) return { softwareLicenseId: licenseIds[it.license], itemModelId: null, quantity: it.qty, deskBound: false, label: it.license };
        const key = Object.keys(modelIds).find((x) => x.startsWith(`${it.leaf}|`)) as string;
        return { itemModelId: modelIds[key], softwareLicenseId: null, quantity: it.qty, deskBound: it.deskBound ?? false, label: `${it.leaf}` };
      });
      const r = await this.rec.ensure(
        'kit',
        () => this.rec.db.kit.findFirst({ where: { name: { equals: k.name, mode: 'insensitive' }, archivedAt: null }, select: { id: true } }),
        () =>
          this.rec.db.kit.create({
            data: {
              name: k.name,
              description: k.description,
              baseKitId: k.base ? ids[k.base] : null,
              preApproved: true,
              kitItemsByKit: { create: items.map(({ label: _l, ...rest }) => rest) },
            },
            select: { id: true },
          }),
        {
          action: AuditAction.KIT_CREATE,
          entityType: 'kit',
          after: { name: k.name, baseKit: k.base ?? null, items: items.map((i) => ({ item: i.label, quantity: i.quantity, deskBound: i.deskBound })) },
        },
      );
      ids[k.name] = r.id;
    }
    return ids;
  }
}
