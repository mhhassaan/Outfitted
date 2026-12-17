import { Injectable } from '@nestjs/common';
import type { EmploymentType } from '@prisma/client';
import { ApiError } from '../common/api-error';
import { PrismaService } from '../prisma/prisma.service';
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
 * Kit resolution for joiners and movers (FR-CFG-021): the kit named by HR, else the default kit of the department.
 * A kit inherits the items of its base kit (an item of the kit replaces the same item of the base). Kits that
 * do not list the employment type give no kit (non-employees get no permanent kit by default).
 */
@Injectable()
export class KitResolver {
  constructor(private readonly prisma: PrismaService) {}

  async resolve(o: { kitId?: string | null; departmentId?: string | null; employmentType: EmploymentType }): Promise<ResolvedKit> {
    const db = this.prisma.client;
    let kitId = o.kitId ?? null;
    if (!kitId && o.departmentId) {
      const d = await db.department.findUnique({ where: { id: o.departmentId }, select: { defaultKitId: true } });
      kitId = d?.defaultKitId ?? null;
    }
    if (!kitId) return { kitId: null, kitName: null, preApproved: true, lines: [] };
    const kit = await db.kit.findUnique({ where: { id: kitId } });
    if (!kit) throw ApiError.validation([{ field: 'kitId', message: 'kit does not exist' }]);
    if (kit.archivedAt) throw ApiError.validation([{ field: 'kitId', message: 'kit is archived' }]);
    if (!kit.employmentTypes.includes(o.employmentType)) return { kitId: kit.id, kitName: kit.name, preApproved: kit.preApproved, lines: [] };

    const chain: string[] = [];
    for (let id: string | null = kit.id; id && !chain.includes(id) && chain.length < 5; ) {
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
