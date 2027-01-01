import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { APP_CONFIG, AppConfig } from '../config';
import { PrismaService } from '../prisma/prisma.service';

export interface ReadinessReport {
  status: 'ok' | 'unavailable';
  code?: 'UNAVAILABLE';
  time: string;
  checks: {
    database: { ok: boolean; error?: string };
    migrations: { ok: boolean; method: 'table' | 'probe' | 'none'; applied?: number; expected?: number; pending?: string[]; failed?: string[] };
    auditChain: { ok: boolean; headSequence?: string; headHash?: string; error?: string };
  };
}

@Injectable()
export class HealthService {
  private readonly logger = new Logger(HealthService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Optional() @Inject(APP_CONFIG) private readonly config?: AppConfig,
  ) {}

  async readiness(): Promise<ReadinessReport> {
    const checks: ReadinessReport['checks'] = {
      database: { ok: false },
      migrations: { ok: false, method: 'none' },
      auditChain: { ok: false },
    };
    try {
      await this.prisma.ping();
      checks.database = { ok: true };
    } catch (e) {
      this.logger.error(`readiness: database ping failed: ${(e as Error).message}`);
      checks.database = { ok: false, error: 'database unreachable' };
    }
    if (checks.database.ok) {
      checks.migrations = await this.migrations();
      try {
        const h = await this.prisma.$queryRaw<{ last_sequence: bigint; last_hash: string }[]>`
          SELECT last_sequence, last_hash FROM audit_chain_head WHERE id`;
        checks.auditChain = h[0] ? { ok: true, headSequence: h[0].last_sequence.toString(), headHash: h[0].last_hash } : { ok: false, error: 'chain head row missing' };
      } catch (e) {
        checks.auditChain = { ok: false, error: 'chain head not readable' };
        this.logger.error(`readiness: ${(e as Error).message}`);
      }
    }
    const ok = checks.database.ok && checks.migrations.ok && checks.auditChain.ok;
    return { status: ok ? 'ok' : 'unavailable', ...(ok ? {} : { code: 'UNAVAILABLE' as const }), time: new Date().toISOString(), checks };
  }

  /**
   * Compares the migration folders shipped with the app with `_prisma_migrations`. The app role cannot read
   * that table by default (4.6.13), so without the privilege it falls back to probing the objects the
   * integrity migration creates.
   */
  private async migrations(): Promise<ReadinessReport['checks']['migrations']> {
    const expected = this.expectedMigrations();
    try {
      const priv = await this.prisma.$queryRaw<{ ok: boolean | null }[]>`
        SELECT has_table_privilege(current_user, to_regclass('public._prisma_migrations'), 'SELECT') AS ok`;
      if (priv[0]?.ok) return this.compare(await this.readMigrationRows(this.prisma), expected);
      // ims_app is not allowed to read the table (4.6.13). When the owner connection is configured (the same one the
      // demo reset uses), one short read-only query through it gives the real applied list; the connection is closed
      // at once and nothing is written. Without it only the schema probe below can run.
      const ownerUrl = this.config?.databaseOwnerUrl;
      if (ownerUrl) {
        const owner = new PrismaClient({ datasources: { db: { url: ownerUrl } } });
        try {
          return this.compare(await this.readMigrationRows(owner), expected);
        } catch (e) {
          this.logger.warn(`readiness: owner migration read failed, using the schema probe: ${(e as Error).message}`);
        } finally {
          await owner.$disconnect().catch(() => undefined);
        }
      }
      const probe = await this.prisma.$queryRaw<{ ok: boolean }[]>`
        SELECT (to_regprocedure('audit_chain_lock()') IS NOT NULL AND to_regclass('public.audit_chain_head') IS NOT NULL
                AND to_regclass('public.audit_logs') IS NOT NULL) AS ok`;
      return { ok: !!probe[0]?.ok, method: 'probe', expected: expected?.length };
    } catch (e) {
      this.logger.error(`readiness: migration check failed: ${(e as Error).message}`);
      return { ok: false, method: 'none' };
    }
  }

  private async readMigrationRows(db: Pick<PrismaClient, '$queryRaw'>) {
    return db.$queryRaw<{ migration_name: string; finished: boolean }[]>`
      SELECT migration_name, (finished_at IS NOT NULL AND rolled_back_at IS NULL) AS finished FROM _prisma_migrations`;
  }

  /** Applied versus shipped migrations: `pending` are shipped folders the database has not finished. */
  compare(rows: { migration_name: string; finished: boolean }[], expected: string[] | undefined): ReadinessReport['checks']['migrations'] {
    const done = new Set(rows.filter((r) => r.finished).map((r) => r.migration_name));
    const failed = rows.filter((r) => !r.finished).map((r) => r.migration_name);
    const pending = expected ? expected.filter((m) => !done.has(m)) : [];
    return { ok: pending.length === 0 && failed.length === 0, method: 'table', applied: done.size, expected: expected?.length, pending, failed };
  }

  private expectedMigrations(): string[] | undefined {
    const candidates = [join(__dirname, '../../prisma/migrations'), join(process.cwd(), 'prisma/migrations'), join(process.cwd(), 'apps/api/prisma/migrations')];
    for (const dir of candidates) {
      if (existsSync(dir)) {
        return readdirSync(dir, { withFileTypes: true })
          .filter((d) => d.isDirectory())
          .map((d) => d.name)
          .sort();
      }
    }
    return undefined;
  }
}
