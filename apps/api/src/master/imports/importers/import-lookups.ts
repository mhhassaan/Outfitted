import type { Location } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { normPath } from '../import.types';

/** Read-only lookups shared by the importers (one query per table, not per row). */
export class ImportLookups {
  constructor(private readonly prisma: PrismaService) {}

  /** Active locations by normalised full path. */
  async locationsByPath(): Promise<Map<string, Location>> {
    const rows = await this.prisma.client.location.findMany({ where: { archivedAt: null } });
    return new Map(rows.map((r) => [normPath(r.path), r]));
  }

  /** Active departments by lower-case code and by lower-case name. */
  async departments(): Promise<{ byKey: Map<string, string> }> {
    const rows = await this.prisma.client.department.findMany({ where: { archivedAt: null }, select: { id: true, code: true, name: true } });
    const byKey = new Map<string, string>();
    for (const r of rows) {
      byKey.set(r.code.toLowerCase(), r.id);
      byKey.set(r.name.toLowerCase(), r.id);
    }
    return { byKey };
  }
}
