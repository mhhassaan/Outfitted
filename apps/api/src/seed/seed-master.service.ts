import { Injectable } from '@nestjs/common';
import { AuditAction } from '../audit/audit-actions';
import { ClockService } from '../common/clock.service';
import { SeedRecorder } from './seed-recorder.service';
import {
  APPROVAL_RULES,
  CATEGORY_GROUPS,
  CATEGORY_LEAVES,
  CUSTOM_FIELDS,
  DEPARTMENTS,
  DESKS_PER_FLOOR,
  OFFICE_BOYS,
  REQUEST_TYPES,
  REQUEST_TYPE_FORMS,
  ROOMS_FULL,
  ROOMS_SMALL,
  pick,
} from './seed.data';
import type { SeedMode } from './seed.options';

export interface DeskRef {
  id: string;
  floor: number;
  name: string;
}
export interface LocationRefs {
  floors: Record<number, string>;
  /** Floor number to room name to id. */
  rooms: Record<number, Record<string, string>>;
  desks: DeskRef[];
}

const MASTER = AuditAction.MASTER_CREATE;

/**
 * Reference and master data that has no application service yet in Phase 1 (departments, locations,
 * categories, request types, approval rules, stock locations). Each row is created through Prisma in a
 * transaction with its audit row and skipped when its natural key exists.
 */
@Injectable()
export class SeedMasterService {
  constructor(
    private readonly rec: SeedRecorder,
    private readonly clock: ClockService,
  ) {}

  // ---- departments --------------------------------------------------------------------------------------------------

  async seedDepartments(): Promise<Record<string, string>> {
    const ids: Record<string, string> = {};
    for (const dep of DEPARTMENTS) {
      const r = await this.rec.ensure(
        'department',
        () => this.rec.db.department.findFirst({ where: { code: { equals: dep.code, mode: 'insensitive' }, archivedAt: null }, select: { id: true } }),
        () => this.rec.db.department.create({ data: { code: dep.code, name: dep.name, isProductTeam: dep.isProductTeam }, select: { id: true } }),
        { action: MASTER, entityType: 'department', after: { code: dep.code, name: dep.name, isProductTeam: dep.isProductTeam } },
      );
      ids[dep.code] = r.id;
    }
    return ids;
  }

  async setDepartmentHead(deptId: string, headId: string): Promise<void> {
    const cur = await this.rec.db.department.findUniqueOrThrow({ where: { id: deptId }, select: { headId: true, code: true } });
    await this.rec.update('department.head', deptId, cur.headId !== headId, () => this.rec.db.department.update({ where: { id: deptId }, data: { headId } }), {
      action: AuditAction.MASTER_UPDATE,
      entityType: 'department',
      before: { code: cur.code, headId: cur.headId },
      after: { code: cur.code, headId },
    });
  }

  async setDepartmentKit(deptId: string, kitId: string): Promise<void> {
    const cur = await this.rec.db.department.findUniqueOrThrow({ where: { id: deptId }, select: { defaultKitId: true, code: true } });
    await this.rec.update('department.kit', deptId, cur.defaultKitId !== kitId, () => this.rec.db.department.update({ where: { id: deptId }, data: { defaultKitId: kitId } }), {
      action: AuditAction.MASTER_UPDATE,
      entityType: 'department',
      before: { code: cur.code, defaultKitId: cur.defaultKitId },
      after: { code: cur.code, defaultKitId: kitId },
    });
  }

  // ---- locations (4.9.3) --------------------------------------------------------------------------------------------

  private async location(
    parentId: string | null,
    type: 'SITE' | 'BUILDING' | 'FLOOR' | 'ROOM' | 'DESK',
    name: string,
    parentPath: string,
    extra: { code?: string; floorNumber?: number } = {},
  ): Promise<{ id: string; path: string }> {
    const path = `${parentPath}/${name}`;
    const r = await this.rec.ensure(
      'location',
      () => this.rec.db.location.findFirst({ where: { parentId, name: { equals: name, mode: 'insensitive' }, archivedAt: null }, select: { id: true } }),
      () => this.rec.db.location.create({ data: { parentId, type, name, code: extra.code ?? null, floorNumber: extra.floorNumber ?? null, path, site: 'HQ' }, select: { id: true } }),
      { action: MASTER, entityType: 'location', after: { type, name, path, parentId } },
    );
    return { id: r.id, path };
  }

  async seedLocations(mode: SeedMode): Promise<LocationRefs> {
    const site = await this.location(null, 'SITE', 'HQ', '', { code: 'HQ' });
    const building = await this.location(site.id, 'BUILDING', 'Main Building', site.path, { code: 'MAIN' });
    const refs: LocationRefs = { floors: {}, rooms: {}, desks: [] };
    for (const n of [1, 2, 3]) {
      const floor = await this.location(building.id, 'FLOOR', `Floor ${n}`, building.path, { code: `F${n}`, floorNumber: n });
      refs.floors[n] = floor.id;
      if (mode === 'none') continue;
      refs.rooms[n] = {};
      const names = mode === 'full' ? ROOMS_FULL[n] : ROOMS_SMALL;
      for (const room of names) {
        refs.rooms[n][room] = (await this.location(floor.id, 'ROOM', room, floor.path, { floorNumber: n })).id;
      }
      // Desks hang off the open office rooms (alternating A and B in full mode).
      const offices = Object.keys(refs.rooms[n]).filter((r) => r.startsWith('Open Office'));
      const count = pick(DESKS_PER_FLOOR, mode);
      for (let i = 1; i <= count; i++) {
        const officeName = offices[(i - 1) % offices.length];
        const name = `F${n}-D${String(i).padStart(2, '0')}`;
        const parentPath = `${floor.path}/${officeName}`;
        const desk = await this.location(refs.rooms[n][officeName], 'DESK', name, parentPath, { floorNumber: n });
        refs.desks.push({ id: desk.id, floor: n, name });
      }
    }
    return refs;
  }

  // ---- categories (4.9.4) -------------------------------------------------------------------------------------------

  /** Category path ("IT>Computers>Laptop") to id. Also writes the custom field definitions and one TagSequence per prefix. */
  async seedCategories(roleIds: Record<string, string>): Promise<Record<string, string>> {
    const ids: Record<string, string> = {};
    const all = [...CATEGORY_GROUPS, ...CATEGORY_LEAVES];
    let order = 0;
    for (const def of all) {
      order += 1;
      const key = def.path.join('>');
      const name = def.path[def.path.length - 1];
      const parentId = def.path.length > 1 ? ids[def.path.slice(0, -1).join('>')] : null;
      const data = {
        parentId,
        name,
        kind: def.kind,
        tagPrefix: def.prefix ?? null,
        usefulLifeMonths: def.lifeMonths ?? null,
        salvagePercent: def.salvage ?? 0,
        requiresDataWipe: def.wipe ?? false,
        isLoanPoolEligible: def.pool ?? false,
        isDeskBound: def.deskBound ?? false,
        managedByRoleId: def.managedBy ? (roleIds[def.managedBy] ?? null) : null,
        sortOrder: order,
      };
      const r = await this.rec.ensure(
        'category',
        () => this.rec.db.category.findFirst({ where: { parentId, name: { equals: name, mode: 'insensitive' }, archivedAt: null }, select: { id: true } }),
        () => this.rec.db.category.create({ data, select: { id: true } }),
        { action: MASTER, entityType: 'category', after: { path: key, kind: def.kind, tagPrefix: def.prefix ?? null, usefulLifeMonths: def.lifeMonths ?? null, managedBy: def.managedBy ?? null } },
      );
      ids[key] = r.id;
      if (def.prefix) {
        await this.rec.ensure(
          'tagSequence',
          () => this.rec.db.tagSequence.findUnique({ where: { prefix: def.prefix as string }, select: { id: true } }),
          () => this.rec.db.tagSequence.create({ data: { prefix: def.prefix as string, nextValue: 1n }, select: { id: true } }),
          { action: MASTER, entityType: 'tag_sequence', after: { prefix: def.prefix, nextValue: 1 } },
        );
      }
    }
    let sort = 0;
    for (const cf of CUSTOM_FIELDS) {
      sort += 1;
      const categoryId = ids[cf.categoryPath.join('>')];
      await this.rec.ensure(
        'customField',
        () => this.rec.db.customFieldDefinition.findFirst({ where: { categoryId, target: cf.target, key: cf.key, archivedAt: null }, select: { id: true } }),
        () =>
          this.rec.db.customFieldDefinition.create({
            data: { categoryId, target: cf.target, key: cf.key, label: cf.label, type: cf.type, options: cf.options ?? undefined, sortOrder: sort },
            select: { id: true },
          }),
        { action: AuditAction.CUSTOMFIELD_CREATE, entityType: 'custom_field_definition', after: { category: cf.categoryPath.join('>'), target: cf.target, key: cf.key, type: cf.type } },
      );
    }
    return ids;
  }

  // ---- request types and approval rules (4.9.10) --------------------------------------------------------------------

  async seedRequestTypes(): Promise<void> {
    for (const rt of REQUEST_TYPES) {
      await this.rec.ensure(
        'requestType',
        () => this.rec.db.requestType.findFirst({ where: { code: { equals: rt.code, mode: 'insensitive' }, archivedAt: null }, select: { id: true } }),
        () => this.rec.db.requestType.create({ data: { code: rt.code, name: rt.name, kind: rt.kind, requiresApproval: rt.requiresApproval, approvalSubject: 'REQUEST' }, select: { id: true } }),
        { action: MASTER, entityType: 'request_type', after: { code: rt.code, name: rt.name, kind: rt.kind, requiresApproval: rt.requiresApproval } },
      );
      // EMP-05: a type that still has no questions gets the demo ones; a type an admin edited is left alone.
      const form = REQUEST_TYPE_FORMS[rt.code];
      if (form) {
        await this.rec.db.requestType.updateMany({
          where: { code: { equals: rt.code, mode: 'insensitive' }, archivedAt: null, formSchema: { equals: [] } },
          data: { formSchema: form.map((f) => ({ ...f })) },
        });
      }
    }
  }

  async seedApprovalRules(roleIds: Record<string, string>, categoryIds: Record<string, string>): Promise<void> {
    for (const rule of APPROVAL_RULES) {
      await this.rec.ensure(
        'approvalRule',
        () => this.rec.db.approvalRule.findFirst({ where: { name: { equals: rule.name, mode: 'insensitive' }, archivedAt: null }, select: { id: true } }),
        () =>
          this.rec.db.approvalRule.create({
            data: {
              name: rule.name,
              subject: rule.subject,
              minAmount: rule.min ?? null,
              maxAmount: rule.max ?? null,
              isAdditive: rule.additive ?? false,
              priority: rule.priority,
              categoryId: rule.category ? categoryIds[rule.category] : null,
              approvalRuleStepsByRule: {
                create: rule.steps.map((s, i) => ({
                  stepOrder: i + 1,
                  approverType: s.type,
                  positionKey: s.type === 'POSITION' ? s.position : null,
                  roleId: s.type === 'ROLE' ? roleIds[s.role] : null,
                })),
              },
            },
            select: { id: true },
          }),
        {
          action: AuditAction.APPROVALRULE_CREATE,
          entityType: 'approval_rule',
          reason: 'Seed: default approval rule (editable in settings)',
          after: { name: rule.name, subject: rule.subject, min: rule.min ?? null, max: rule.max ?? null, additive: rule.additive ?? false, priority: rule.priority, steps: rule.steps },
        },
      );
    }
  }

  // ---- stock locations (4.9.8) --------------------------------------------------------------------------------------

  async seedStockLocations(refs: LocationRefs, storeKeeperId: string | null): Promise<void> {
    const store = refs.rooms[1]?.['Store'] ?? refs.floors[1];
    const defs = [
      { name: 'Central Store', kind: 'STORE' as const, locationId: store, personId: storeKeeperId, responsibleName: storeKeeperId ? null : 'Store Keeper' },
      ...[1, 2, 3].map((n) => ({
        name: `Floor ${n} Pantry`,
        kind: 'PANTRY' as const,
        locationId: refs.rooms[n]?.['Pantry'] ?? refs.floors[n],
        personId: null,
        responsibleName: OFFICE_BOYS[n - 1],
      })),
    ];
    for (const s of defs) {
      await this.rec.ensure(
        'stockLocation',
        () => this.rec.db.stockLocation.findFirst({ where: { name: { equals: s.name, mode: 'insensitive' }, archivedAt: null }, select: { id: true } }),
        () =>
          this.rec.db.stockLocation.create({
            data: { name: s.name, kind: s.kind, locationId: s.locationId, responsiblePersonId: s.personId, responsibleName: s.responsibleName },
            select: { id: true },
          }),
        { action: MASTER, entityType: 'stock_location', after: { name: s.name, kind: s.kind, responsibleName: s.responsibleName } },
      );
    }
  }

  /** First day of next month, UTC (renewal date of the monthly kit licenses). */
  nextFirst(): Date {
    const n = this.clock.now();
    return new Date(Date.UTC(n.getUTCFullYear(), n.getUTCMonth() + 1, 1));
  }
}
