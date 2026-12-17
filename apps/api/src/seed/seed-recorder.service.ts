import { Injectable } from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';

export interface EnsureAudit {
  action: string;
  entityType: string;
  after: unknown;
  reason?: string;
}

/**
 * "Create unless it exists" for the seed: look the natural key up first (idempotent re-run), otherwise create the
 * row and its audit row in one transaction through the same PrismaService and AuditService the API uses.
 */
@Injectable()
export class SeedRecorder {
  readonly tally = new Map<string, { created: number; existing: number }>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async ensure(entity: string, find: () => Promise<{ id: string } | null>, make: () => Promise<{ id: string }>, audit: EnsureAudit): Promise<{ id: string; created: boolean }> {
    const t = this.tally.get(entity) ?? { created: 0, existing: 0 };
    this.tally.set(entity, t);
    const found = await find();
    if (found) {
      t.existing += 1;
      return { id: found.id, created: false };
    }
    const row = await this.prisma.runInTx(async () => {
      const made = await make();
      await this.audit.record({ action: audit.action, entityType: audit.entityType, entityId: made.id, after: audit.after, reason: audit.reason });
      return made;
    });
    t.created += 1;
    return { id: row.id, created: true };
  }

  /** Update with an audit row, only when something differs. Returns true when it wrote. */
  async update(
    entity: string,
    entityId: string,
    changed: boolean,
    write: () => Promise<unknown>,
    audit: { action: string; entityType: string; before: unknown; after: unknown; reason?: string },
  ): Promise<boolean> {
    if (!changed) return false;
    await this.prisma.runInTx(async () => {
      await write();
      await this.audit.record({ ...audit, entityId });
    });
    const t = this.tally.get(entity) ?? { created: 0, existing: 0 };
    t.created += 1;
    this.tally.set(entity, t);
    return true;
  }

  get db() {
    return this.prisma.client;
  }
}
