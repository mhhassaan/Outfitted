import { Inject, Injectable } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { ClsService } from 'nestjs-cls';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { AuditAction } from '../audit/audit-actions';
import { AuditService } from '../audit/audit.service';
import { PermissionCacheService } from '../auth/permission-cache.service';
import { ApiError } from '../common/api-error';
import { ClockService } from '../common/clock.service';
import { Perm, Principal } from '../common/permissions';
import type { AuditActor } from '../common/request-context.service';
import { APP_CONFIG, AppConfig } from '../config';
import { Db, isTransientDbError, LOCK_TIMEOUT_MS, TX_KEY, txLimits } from '../prisma/prisma.service';
import { resolveSeedOptions, SeedOptions } from '../seed/seed.options';
import { SeedRunner } from '../seed/seed.runner';
import { isDemoResetEnabled, sameResetDatabase } from './demo-reset.config';

const RESET_TIMEOUT_MS = 600_000;

@Injectable()
export class DemoResetService {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly cls: ClsService,
    private readonly clock: ClockService,
    private readonly audit: AuditService,
    private readonly seed: SeedRunner,
    private readonly permissions: PermissionCacheService,
  ) {}

  async resetDemo(principal: Principal, redate: boolean) {
    if (!isDemoResetEnabled(this.config)) throw new ApiError('ENV_NOT_ALLOWED', 'Demo reset is disabled in this environment');
    if (!principal.roleCodes?.includes('SYSTEM_ADMIN') || !principal.permissions.has(Perm.JOBS_RUN)) {
      throw ApiError.forbidden('Only a System Admin with jobs.run can reset the demo database');
    }
    const { report, seededAt } = await this.runReset(this.seedOptions(), redate, principal);
    return { resetId: report.runId, seededAt: seededAt.toISOString(), redated: redate };
  }

  async resetFromCli(log: (line: string) => void) {
    if (this.config.isProduction || !this.config.enableDbReset) throw new ApiError('ENV_NOT_ALLOWED', 'Database reset is disabled in this environment');
    return (await this.runReset(this.seedOptions(), true, undefined, log, false)).report;
  }

  private seedOptions(): SeedOptions {
    return resolveSeedOptions({ ...process.env, NODE_ENV: this.config.nodeEnv });
  }

  /**
   * `atomic` true (the web reset): the reset and the seed are one transaction, so a failure leaves the old data.
   * `atomic` false (the command line reset): the reset and its audit row are one short transaction. The seed then
   * runs after it in many small transactions, as `npm run db:seed` does. One transaction cannot hold a seed that
   * runs for more than 10 minutes on a far database (Prisma P2028, "Transaction not found"). If the seed stops,
   * run `npm run db:seed` to continue.
   */
  private async runReset(options: SeedOptions, redate: boolean, principal?: Principal, log: (line: string) => void = () => undefined, atomic = true) {
    const ownerUrl = this.config.databaseOwnerUrl;
    if (!ownerUrl || !sameResetDatabase(this.config.databaseUrl, ownerUrl)) {
      throw new ApiError('ENV_NOT_ALLOWED', 'The database owner connection must target the application database');
    }
    const resetSql = await readFile(join(__dirname, '../../db/reset.sql'), 'utf8');
    const owner = new PrismaClient({ datasources: { db: { url: ownerUrl } } });
    const limits = txLimits();
    try {
      const result = await owner.$transaction(
        async (tx) => {
          await tx.$executeRaw`SELECT set_config('lock_timeout', ${`${LOCK_TIMEOUT_MS}ms`}, true), set_config('ims.environment', ${options.nodeEnv}, true)`;
          const [lock] = await tx.$queryRaw<{ acquired: boolean }[]>`SELECT pg_try_advisory_xact_lock(12453366, 2) AS acquired`;
          if (!lock.acquired) throw ApiError.conflict('A database reset is already running');

          const actor = await this.resetActor(tx, principal);
          const now = this.clock.now();
          const seededAt = redate ? now : ((await this.previousSeedDate(tx)) ?? now);
          await tx.$executeRawUnsafe(resetSql);

          return this.cls.run({ ifNested: 'inherit' }, async () => {
            this.cls.set(TX_KEY, tx);
            await this.audit.record({
              action: AuditAction.DEMO_RESET,
              entityType: 'demo',
              reason: principal ? 'System Admin confirmed demo reset' : 'Operator ran the database reset command',
              actor,
              after: { requestedById: principal?.userId, seededAt: seededAt.toISOString(), redated: redate, mode: options.mode },
            });
            if (!atomic) return { report: null, seededAt };
            const report = await this.clock.runAt(seededAt, () => this.seed.run(options, log));
            if (!report.ok) throw new ApiError('AUDIT_CHAIN_BROKEN', 'Reset rolled back because the seeded audit chain did not verify');
            return { report, seededAt };
          });
        },
        { ...limits, timeout: Math.max(limits.timeout, RESET_TIMEOUT_MS) },
      );
      if (!result.report) {
        const report = await this.seedAfterReset(options, result.seededAt, log);
        this.permissions.invalidate('all');
        return { report, seededAt: result.seededAt };
      }
      this.permissions.invalidate('all');
      return { report: result.report, seededAt: result.seededAt };
    } finally {
      await owner.$disconnect();
    }
  }

  /** The seed after a command line reset. A lost connection runs the seed again; it skips what exists. */
  private async seedAfterReset(options: SeedOptions, seededAt: Date, log: (line: string) => void) {
    const runs = 4;
    for (let n = 1; ; n++) {
      try {
        const report = await this.clock.runAt(seededAt, () => this.seed.run(options, log));
        if (!report.ok) throw new ApiError('AUDIT_CHAIN_BROKEN', 'The seeded audit chain did not verify');
        return report;
      } catch (e) {
        if (n >= runs || !isTransientDbError(e)) throw e;
        log(`seed: the database connection was lost; starting again in 5 s (run ${n + 1} of ${runs}), done work is skipped`);
        await new Promise((resolve) => setTimeout(resolve, 5000));
      }
    }
  }

  private async resetActor(tx: Db, principal?: Principal): Promise<AuditActor> {
    if (!principal) return { type: 'SYSTEM_JOB', id: null, name: 'database reset', jobName: 'demo-reset' };

    // The request guard uses a cached principal. Recheck inside the reset lock in case a role or user was removed.
    const [row] = await tx.$queryRaw<{ name: string }[]>`
      SELECT u.name FROM users u
       WHERE u.id = ${principal.userId}::uuid AND u.status IN ('ACTIVE', 'NOTICE') AND NOT u.must_change_password
         AND EXISTS (SELECT 1 FROM user_roles ur JOIN roles r ON r.id = ur.role_id
                      WHERE ur.user_id = u.id AND r.code = 'SYSTEM_ADMIN' AND r.archived_at IS NULL)
         AND EXISTS (SELECT 1 FROM user_roles ur JOIN roles r ON r.id = ur.role_id
                      JOIN role_permissions rp ON rp.role_id = r.id JOIN permissions p ON p.id = rp.permission_id
                      WHERE ur.user_id = u.id AND p.code = ${Perm.JOBS_RUN} AND r.archived_at IS NULL)`;
    if (!row) throw ApiError.forbidden('Only an active System Admin with jobs.run can reset the demo database');
    // The original user id is in the audit snapshot because the reset removes the FK target.
    return { type: 'USER', id: null, name: row.name, sessionId: principal.sessionId };
  }

  private async previousSeedDate(tx: Db): Promise<Date | null> {
    const [row] = await tx.$queryRaw<{ seeded_at: Date | null }[]>`
      SELECT COALESCE(
        (SELECT ("after"->>'seededAt')::timestamptz FROM audit_logs
          WHERE action = ${AuditAction.DEMO_RESET} AND outcome = 'SUCCESS' ORDER BY sequence DESC LIMIT 1),
        (SELECT created_at FROM audit_logs WHERE actor_type = 'IMPORT' AND job_name = 'seed'
          AND request_id LIKE 'seed-%' ORDER BY sequence LIMIT 1)
      ) AS seeded_at`;
    return row.seeded_at;
  }
}
