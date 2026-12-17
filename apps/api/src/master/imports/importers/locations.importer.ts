import { Injectable } from '@nestjs/common';
import type { LocationType } from '@prisma/client';
import { AuditAction } from '../../../audit/audit-actions';
import { AuditService } from '../../../audit/audit.service';
import { PrismaService } from '../../../prisma/prisma.service';
import { LOCATION_TYPES } from '../../locations/locations.dto';
import { MAX_LOCATION_DEPTH, locationTypeProblem } from '../../locations/locations.service';
import { pickKeys } from '../../master.util';
import { ImportApplyContext, ImportApplyResult, ImportColumn, ImportPlan, ImportRow, Importer, RowErrors, normPath, pathSegments } from '../import.types';

const SNAP = ['type', 'name', 'code', 'site', 'floorNumber', 'path', 'parentId'];

interface LocOp {
  row: number;
  /** Normalised full path and its parent's. */
  key: string;
  parentKey: string | null;
  segments: string[];
  type: LocationType;
  code: string | null;
  site: string | null;
  floorNumber: number | null;
  existingId: string | null;
}

/** Locations by full path ("HQ / Floor 2 / Room 204"): parents before children, existing rows updated (FR-MDS-023). */
@Injectable()
export class LocationsImporter implements Importer {
  readonly entity = 'locations' as const;
  readonly columns: readonly ImportColumn[] = [
    { name: 'path', required: true, example: 'HQ / Main Building / Floor 2 / Room 204', description: 'Full path; the last part is the name, the rest must exist or be in the file' },
    { name: 'type', required: true, example: 'ROOM', description: LOCATION_TYPES.join(', ') },
    { name: 'code', required: false, example: 'R204' },
    { name: 'floor_number', required: false, example: '2' },
    { name: 'site', required: false, example: 'HQ', description: 'Defaults to the parent site' },
  ];

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async validate(rows: ImportRow[]): Promise<ImportPlan> {
    const errors = new RowErrors();
    const existingRows = await this.prisma.client.location.findMany({ where: { archivedAt: null } });
    const existing = new Map(existingRows.map((r) => [normPath(r.path), r]));
    const ops = new Map<string, LocOp>();
    for (const r of rows) {
      const v = r.values;
      const before = errors.list.length;
      const segments = pathSegments(v.path ?? '');
      if (segments.length === 0) errors.add(r.number, 'path', 'REQUIRED', 'path is required');
      else if (segments.length > MAX_LOCATION_DEPTH) errors.add(r.number, 'path', 'TOO_DEEP', `the location tree has at most ${MAX_LOCATION_DEPTH} levels`, v.path);
      else if (segments.some((s) => s.length < 2 || s.length > 100)) errors.add(r.number, 'path', 'INVALID', 'each part of the path is 2 to 100 characters', v.path);
      const type = (v.type ?? '').trim().toUpperCase() as LocationType;
      if (!LOCATION_TYPES.includes(type)) errors.add(r.number, 'type', 'INVALID', `type must be one of ${LOCATION_TYPES.join(', ')}`, v.type);
      const floor = (v.floor_number ?? '').trim();
      if (floor && !/^-?\d{1,3}$/.test(floor)) errors.add(r.number, 'floor_number', 'INVALID', 'floor_number is a whole number', floor);
      if ((v.code ?? '').length > 30) errors.add(r.number, 'code', 'TOO_LONG', 'at most 30 characters', v.code);
      if ((v.site ?? '').length > 60) errors.add(r.number, 'site', 'TOO_LONG', 'at most 60 characters', v.site);
      if (errors.list.length > before) continue;
      const key = normPath(v.path);
      if (ops.has(key)) {
        errors.add(r.number, 'path', 'DUPLICATE_IN_FILE', `the path also appears on row ${ops.get(key)?.row}`, v.path);
        continue;
      }
      ops.set(key, {
        row: r.number,
        key,
        parentKey: segments.length > 1 ? normPath(segments.slice(0, -1).join('/')) : null,
        segments,
        type,
        code: (v.code ?? '').trim() || null,
        site: (v.site ?? '').trim() || null,
        floorNumber: floor ? Number(floor) : null,
        existingId: existing.get(key)?.id ?? null,
      });
    }
    // Parent and type checks run after every row is known (a parent may come later in the file).
    let toCreate = 0;
    let toUpdate = 0;
    const kept: LocOp[] = [];
    for (const op of ops.values()) {
      let parentType: LocationType | null = null;
      if (op.parentKey) {
        const p = ops.get(op.parentKey);
        const e = existing.get(op.parentKey);
        if (p) parentType = p.type;
        else if (e) parentType = e.type;
        else {
          errors.add(op.row, 'path', 'PARENT_MISSING', 'the parent location does not exist and is not in the file', op.segments.slice(0, -1).join(' / '));
          continue;
        }
      }
      const problem = locationTypeProblem(op.type, parentType);
      if (problem) {
        errors.add(op.row, 'type', 'INVALID_TYPE', problem, op.type);
        continue;
      }
      const e = existing.get(op.key);
      if (e) {
        const changed = e.type !== op.type || (op.code !== null && op.code !== e.code) || (op.floorNumber !== null && op.floorNumber !== e.floorNumber) || (op.site !== null && op.site !== e.site);
        if (!changed) continue;
        toUpdate += 1;
      } else toCreate += 1;
      kept.push(op);
    }
    return { toCreate, toUpdate, errors: errors.list, data: kept };
  }

  async apply(plan: ImportPlan, _ctx: ImportApplyContext): Promise<ImportApplyResult> {
    const db = this.prisma.client;
    const ops = [...(plan.data as LocOp[])].sort((a, b) => a.segments.length - b.segments.length || a.row - b.row);
    const all = await db.location.findMany({ where: { archivedAt: null } });
    const byKey = new Map(all.map((r) => [normPath(r.path), r]));
    let created = 0;
    let updated = 0;
    for (const op of ops) {
      const ex = byKey.get(op.key);
      if (ex) {
        const data: Record<string, unknown> = { type: op.type };
        if (op.code !== null) data.code = op.code;
        if (op.floorNumber !== null) data.floorNumber = op.floorNumber;
        if (op.site !== null) data.site = op.site;
        const row = await db.location.update({ where: { id: ex.id }, data });
        await this.audit.record({ action: AuditAction.MASTER_UPDATE, entityType: 'location', entityId: ex.id, before: pickKeys(ex, Object.keys(data)), after: pickKeys(row, Object.keys(data)) });
        byKey.set(op.key, row);
        updated += 1;
        continue;
      }
      const parent = op.parentKey ? byKey.get(op.parentKey) : undefined;
      const name = op.segments[op.segments.length - 1];
      const row = await db.location.create({
        data: {
          parentId: parent?.id ?? null,
          type: op.type,
          name,
          code: op.code,
          site: op.site ?? (op.type === 'SITE' ? name : (parent?.site ?? 'HQ')),
          floorNumber: op.floorNumber,
          path: `${parent?.path ?? ''}/${name}`,
        },
      });
      await this.audit.record({ action: AuditAction.MASTER_CREATE, entityType: 'location', entityId: row.id, after: pickKeys(row, SNAP) });
      byKey.set(op.key, row);
      created += 1;
    }
    return { created, updated };
  }
}
