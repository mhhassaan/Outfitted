import { Injectable } from '@nestjs/common';
import type { EmploymentType } from '@prisma/client';
import { ApiError } from '../common/api-error';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import type { KitRequestLine } from './requests.adapter';

export interface KitLine {
  itemModelId: string | null;
  softwareLicenseId: string | null;
  name: string;
  quantity: number;
  deskBound: boolean;
  estimatedUnitCost: number;
}

export interface ResolvedKit {
  kitId: string | null;
  kitName: string | null;
  preApproved: boolean;
  lines: KitLine[];
}

const lineKey = (l: Pick<KitLine, 'itemModelId' | 'softwareLicenseId'>) => (l.itemModelId ? `m:${l.itemModelId}` : `s:${l.softwareLicenseId}`);

/**
 * Kit resolution for joiners and movers (FR-CFG-021): the kit named by HR, else the most specific linked kit
 * (department and role, then department, then role), then the default kit of the department, then the kit named in
 * the setting `kit.default`. Archived kits and kits that exclude the employment type are skipped on that search.
 * A kit inherits the items of its base kit (an item of the kit replaces the same item of the base). Kits that
 * do not list the employment type give no kit (non-employees get no permanent kit by default).
 */
@Injectable()
export class KitResolver {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
  ) {}

  /** Picks the kit id for a person when HR did not name one (FR-CFG-021). */
  async pick(o: { departmentId?: string | null; userId?: string | null; employmentType: EmploymentType }): Promise<string | null> {
    const db = this.prisma.client;
    const roleIds = o.userId ? (await db.userRole.findMany({ where: { userId: o.userId }, select: { roleId: true } })).map((r) => r.roleId) : [];
    const usable = { archivedAt: null, employmentTypes: { has: o.employmentType } };
    const first = (where: object) => db.kit.findFirst({ where: { ...usable, ...where }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], select: { id: true } });
    if (o.departmentId && roleIds.length) {
      const k = await first({ departmentId: o.departmentId, roleId: { in: roleIds } });
      if (k) return k.id;
    }
    if (o.departmentId) {
      const k = await first({ departmentId: o.departmentId, roleId: null });
      if (k) return k.id;
    }
    if (roleIds.length) {
      const k = await first({ departmentId: null, roleId: { in: roleIds } });
      if (k) return k.id;
    }
    if (o.departmentId) {
      const d = await db.department.findUnique({ where: { id: o.departmentId }, select: { defaultKitId: true } });
      if (d?.defaultKitId) {
        const k = await first({ id: d.defaultKitId });
        if (k) return k.id;
      }
    }
    const fallback = await this.settings.get<string | null>('kit.default');
    if (fallback) {
      const k = await first({ id: fallback });
      if (k) return k.id;
    }
    return null;
  }

  async resolve(o: { kitId?: string | null; departmentId?: string | null; userId?: string | null; employmentType: EmploymentType }): Promise<ResolvedKit> {
    const db = this.prisma.client;
    const kitId = o.kitId || (await this.pick(o));
    if (!kitId) return { kitId: null, kitName: null, preApproved: true, lines: [] };
    const kit = await db.kit.findUnique({ where: { id: kitId } });
    if (!kit) throw ApiError.validation([{ field: 'kitId', message: 'kit does not exist' }]);
    if (kit.archivedAt) throw ApiError.validation([{ field: 'kitId', message: 'kit is archived' }]);
    if (!kit.employmentTypes.includes(o.employmentType)) return { kitId: kit.id, kitName: kit.name, preApproved: kit.preApproved, lines: [] };

    const chain: string[] = [];
    for (let id: string | null = kit.id; id && !chain.includes(id) && chain.length < 5;) {
      chain.unshift(id);
      const k: { baseKitId: string | null } | null = await db.kit.findUnique({ where: { id }, select: { baseKitId: true } });
      id = k?.baseKitId ?? null;
    }
    const merged = new Map<string, KitLine>();
    for (const id of chain) {
      const items = await db.kitItem.findMany({
        where: { kitId: id },
        include: { itemModel: { select: { name: true, manufacturer: true, defaultUnitCost: true } }, softwareLicense: { select: { name: true, costPerSeat: true } } },
        orderBy: { createdAt: 'asc' },
      });
      for (const it of items) {
        const line: KitLine = {
          itemModelId: it.itemModelId,
          softwareLicenseId: it.softwareLicenseId,
          name: it.itemModel ? `${it.itemModel.manufacturer ?? ''} ${it.itemModel.name}`.trim() : (it.softwareLicense?.name ?? 'Item'),
          quantity: it.quantity,
          deskBound: it.deskBound,
          estimatedUnitCost: Number(it.itemModel?.defaultUnitCost ?? it.softwareLicense?.costPerSeat ?? 0),
        };
        merged.set(lineKey(line), line);
      }
    }
    return { kitId: kit.id, kitName: kit.name, preApproved: kit.preApproved, lines: [...merged.values()] };
  }

  /** Items to add and items to drop going from one kit to another (BR-066). Quantity differences count as additions. */
  diff(oldKit: ResolvedKit, newKit: ResolvedKit): { add: KitLine[]; remove: KitLine[] } {
    const oldBy = new Map(oldKit.lines.map((l) => [lineKey(l), l]));
    const newBy = new Map(newKit.lines.map((l) => [lineKey(l), l]));
    const add: KitLine[] = [];
    for (const [k, l] of newBy) {
      const had = oldBy.get(k);
      if (!had) add.push(l);
      else if (l.quantity > had.quantity) add.push({ ...l, quantity: l.quantity - had.quantity });
    }
    const remove = [...oldBy.entries()].filter(([k]) => !newBy.has(k)).map(([, l]) => l);
    return { add, remove };
  }

  toRequestLines(lines: KitLine[]): KitRequestLine[] {
    return lines.map((l) => ({ itemModelId: l.itemModelId, softwareLicenseId: l.softwareLicenseId, quantity: l.quantity, estimatedUnitCost: l.estimatedUnitCost }));
  }
}
