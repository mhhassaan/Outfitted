import { Inject, Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { PrismaClient, type Prisma } from '@prisma/client';
import { createTransport } from 'nodemailer';
import { AuditAction } from '../audit/audit-actions';
import { AuditService } from '../audit/audit.service';
import { AuditVerifier, type ChainVerification } from '../audit/audit-verifier';
import { ApiError } from '../common/api-error';
import { ClockService } from '../common/clock.service';
import { JobRunner, type JobOptions } from '../common/job-runner';
import { APP_CONFIG, type AppConfig } from '../config';
import { AttachmentStorage } from '../master/attachments/attachment-storage.service';
import { PrismaService, type Db } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { appendExportedHead, archiveAuditRows, readExportedHead, type ExportedHead } from './audit-retention-files';

const DAY_MS = 86_400_000;
const AUDIT_MAINTENANCE_TIMEOUT = 600_000;
const AUDIT_MAINTENANCE_LOCK = 635810211;
const DOWNLOADED = 'DOWNLOADED';
const adminRole = (code: string[]): Prisma.UserWhereInput => ({
  status: { not: 'INACTIVE' },
  userRolesByUser: { some: { role: { code: { in: code }, archivedAt: null } } },
});

@Injectable()
export class RetentionJobs implements OnModuleDestroy {
  private readonly logger = new Logger(RetentionJobs.name);
  private retention: PrismaClient | undefined;

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly runner: JobRunner,
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly verifier: AuditVerifier,
    private readonly settings: SettingsService,
    private readonly clock: ClockService,
    private readonly storage: AttachmentStorage,
  ) {}

  async onModuleDestroy(): Promise<void> {
    await this.retention?.$disconnect();
  }

  run(name: string, opts: JobOptions) {
    if (name !== 'audit-verify' && opts.asOf !== undefined) {
      throw new ApiError('ENV_NOT_ALLOWED', 'The job uses the current date', { name });
    }
    switch (name) {
      case 'audit-verify':
        return this.runner.run(name, { ...opts, independent: true }, () => this.verify());
      case 'audit-purge':
        return this.runner.run(name, { ...opts, independent: true }, () => this.purgeAudit());
      case 'anonymise-leavers':
        return this.runner.run(name, { ...opts, independent: true }, () => this.anonymise());
      case 'notification-purge':
        return this.runner.run(name, opts, () => this.purgeNotifications());
      case 'token-cleanup':
        return this.runner.run(name, opts, () => this.cleanupTokens());
      case 'import-cleanup':
        return this.runner.run(name, opts, () => this.cleanupImports());
      default:
        throw ApiError.notFound('Retention job', { name });
    }
  }

  private get db() {
    return this.prisma.client;
  }

  private daysAgo(days: number): Date {
    return new Date(this.clock.now().getTime() - days * DAY_MS);
  }

  private async lockAuditMaintenance(db: Db): Promise<void> {
    await db.$queryRaw`SELECT 1 AS locked FROM (SELECT pg_advisory_xact_lock(${AUDIT_MAINTENANCE_LOCK}::bigint)) lock`;
  }

  private async asRetention<T>(fn: (db: Db) => Promise<T>, timeout = 15_000): Promise<T> {
    const url = this.config.databaseRetentionUrl;
    if (!url) throw new Error('DATABASE_RETENTION_URL is required for this job');
    this.retention ??= new PrismaClient({ datasources: { db: { url } } });
    return this.retention.$transaction(
      async (db) => {
        const [role] = await db.$queryRaw<{ allowed: boolean }[]>`SELECT current_user = 'ims_retention' AS allowed`;
        if (!role.allowed) throw new Error('DATABASE_RETENTION_URL must connect as ims_retention');
        await db.$executeRaw`SELECT set_config('lock_timeout', '10000ms', true)`;
        return fn(db);
      },
      { maxWait: 15_000, timeout },
    );
  }

  private async cleanupTokens() {
    const cutoff = this.daysAgo(30);
    // Old rotation links can reference another expired row or one still inside the retention window.
    await this.db.refreshToken.updateMany({
      where: { expiresAt: { gte: cutoff }, replacedBy: { expiresAt: { lt: cutoff } } },
      data: { replacedById: null },
    });
    const refresh = await this.db.refreshToken.deleteMany({ where: { expiresAt: { lt: cutoff } } });
    const reset = await this.db.passwordResetToken.deleteMany({ where: { expiresAt: { lt: cutoff } } });
    const retentionMonths = await this.settings.get<number>('retention.jobRunMonths');
    const jobRuns = await this.db.$executeRaw`
      DELETE FROM job_runs
      WHERE finished_at IS NOT NULL AND started_at < ${this.clock.now()}::timestamptz - make_interval(months => ${retentionMonths}::int)`;
    return {
      processed: refresh.count + reset.count + jobRuns,
      created: 0,
      skipped: 0,
      details: { refreshTokens: refresh.count, passwordResetTokens: reset.count, jobRuns },
    };
  }

  private async purgeNotifications() {
    const readDays = await this.settings.get<number>('retention.notificationReadDays');
    const unreadDays = 365;
    const readCutoff = this.daysAgo(readDays);
    const { count } = await this.db.notification.deleteMany({
      where: {
        OR: [{ readAt: { lt: readCutoff } }, { readAt: null, dismissedAt: { lt: readCutoff } }, { readAt: null, dismissedAt: null, createdAt: { lt: this.daysAgo(unreadDays) } }],
      },
    });
    return { processed: count, created: 0, skipped: 0, details: { readDays, unreadDays } };
  }

  private async cleanupImports() {
    const cutoff = this.daysAgo(await this.settings.get<number>('import.retentionDays'));
    const expired = await this.db.$queryRaw<{ id: string; dryRun: boolean; credentialsFileKey: string | null }[]>`
      SELECT id::text, (dry_run AND status <> 'APPLIED') AS "dryRun", credentials_file_key AS "credentialsFileKey"
      FROM import_batches
      WHERE (dry_run AND status <> 'APPLIED' AND created_at < ${cutoff})
        OR (credentials_file_key IS NOT NULL AND credentials_file_key <> ${DOWNLOADED}
          AND COALESCE(applied_at, created_at) < ${cutoff})
      ORDER BY id FOR UPDATE`;
    const batchIds = expired.filter((batch) => batch.dryRun).map((batch) => batch.id);
    const credentials = expired.filter((batch) => batch.credentialsFileKey && batch.credentialsFileKey !== DOWNLOADED);
    for (const batch of credentials) {
      await this.storage.discardTemp(batch.credentialsFileKey as string);
    }
    const credentialIds = credentials.map((batch) => batch.id);
    await this.db.importBatch.updateMany({ where: { id: { in: credentialIds } }, data: { credentialsFileKey: null } });
    // Applied batches retain their counts. Source ids are also recorded in their original audit events.
    await this.db.importBatch.updateMany({ where: { sourceBatchId: { in: batchIds } }, data: { sourceBatchId: null } });
    const errors = await this.db.importRowError.deleteMany({ where: { importBatchId: { in: batchIds } } });
    const batches = await this.db.importBatch.deleteMany({ where: { id: { in: batchIds } } });
    return { processed: expired.length, created: 0, skipped: 0, details: { dryRuns: batches.count, rowErrors: errors.count, credentialFiles: credentials.length } };
  }

  private async anonymise() {
    const years = await this.settings.get<number>('retention.leaverAnonymiseYears');
    const candidates = await this.db.$queryRaw<{ id: string }[]>`
      SELECT id::text FROM users WHERE status = 'INACTIVE' AND anonymised_at IS NULL
        AND left_at < (now() AT TIME ZONE 'Asia/Karachi')::date - make_interval(years => ${years}::int)
      ORDER BY id`;
    let processed = 0;
    let error: string | undefined;
    for (const { id } of candidates) {
      try {
        const changed = await this.asRetention(async (db) => {
          await this.lockAuditMaintenance(db);
          const [result] = await db.$queryRaw<{ name: string | null }[]>`SELECT anonymise_leaver(${id}::uuid) AS name`;
          if (!result.name) return false;
          await db.$executeRaw`UPDATE audit_logs SET actor_name = ${result.name} WHERE actor_id = ${id}::uuid`;
          return true;
        });
        if (changed) processed += 1;
      } catch (cause) {
        error = (cause as Error).message;
        break;
      }
    }
    await this.audit.record({ action: AuditAction.EMPLOYEE_ANONYMISE, entityType: 'user', after: { count: processed, years } });
    return { processed, created: 0, skipped: candidates.length - processed, details: { years }, error };
  }

  private async verifyAgainstExport(): Promise<{ report: ChainVerification; expected: ExportedHead | null }> {
    const path = this.config.auditAnchorPath;
    let expected: ExportedHead | null = null;
    let missing: string | undefined;
    if (path) {
      try {
        expected = await readExportedHead(path);
      } catch (error) {
        missing = (error as Error).message;
      }
      if (!expected && !missing && (await this.db.auditLog.findFirst({ where: { action: AuditAction.AUDIT_ANCHOR_EXPORT }, select: { id: true } }))) {
        missing = 'The previously exported audit head file is missing';
      }
    }
    const report = await this.verifier.verifyChain({ expectedHead: expected ?? undefined });
    if (missing) {
      const sequence = report.firstBreakSequence ?? report.headSequence;
      report.ok = false;
      report.code = 'AUDIT_CHAIN_BROKEN';
      report.firstBreakSequence = sequence;
      report.breaks.push({ sequence, kind: 'EXPORTED_HEAD', message: missing });
    }
    return { report, expected };
  }

  private async verify() {
    const { report, exported } = await this.prisma.runInTx(
      async () => {
        await this.lockAuditMaintenance(this.db);
        const { report } = await this.verifyAgainstExport();
        const path = this.config.auditAnchorPath;
        if (!report.ok || !path) return { report, exported: null };
        const exported: ExportedHead = { sequence: report.headSequence, rowHash: report.headHash, exportedAt: this.clock.nowIso() };
        await appendExportedHead(path, exported);
        return { report, exported };
      },
      { timeoutMs: AUDIT_MAINTENANCE_TIMEOUT },
    );

    let created = 0;
    if (!report.ok) {
      const recipients = await this.db.user.findMany({ where: adminRole(['SYSTEM_ADMIN', 'SUPER_ADMIN']), select: { id: true } });
      const notifications = await this.db.notification.createMany({
        data: recipients.map(({ id }) => ({
          userId: id,
          type: 'AUDIT_CHAIN_BROKEN',
          title: 'Audit chain verification failed',
          message: `The first audit chain break is at sequence ${report.firstBreakSequence}. Review the verification report.`,
          entityType: 'audit_log',
          link: '/people/audit',
          dedupeKey: `AUDIT_CHAIN_BROKEN:${report.firstBreakSequence}`,
        })),
        skipDuplicates: true,
      });
      created = notifications.count;
    }

    let error = report.ok ? undefined : `AUDIT_CHAIN_BROKEN at sequence ${report.firstBreakSequence}`;
    const details = { ...report, headExported: !!exported };
    try {
      await this.audit.record({ action: AuditAction.AUDIT_VERIFY, entityType: 'audit_log', after: { ...details, breakCount: report.breaks.length } });
      if (exported) {
        await this.audit.record({ action: AuditAction.AUDIT_ANCHOR_EXPORT, entityType: 'audit_log', after: exported });
        await this.emailHead(exported);
      }
    } catch (cause) {
      this.logger.error(`Audit verification reporting failed: ${(cause as Error).message}`);
      error ??= 'Audit verification reporting failed';
    }
    return { processed: report.checked, created, skipped: 0, details, error };
  }

  private async emailHead(head: ExportedHead): Promise<void> {
    const config = this.config.mail;
    if (config.driver === 'log') {
      this.logger.log(`Audit head at sequence ${head.sequence} exported at ${head.exportedAt}`);
      return;
    }
    if (!config.from) throw new Error('MAIL_FROM is required for audit head delivery');
    const recipients = await this.db.user.findMany({ where: adminRole(['SUPER_ADMIN']), select: { email: true } });
    const transport = createTransport({
      host: config.host,
      port: config.port ?? (config.secure ? 465 : 587),
      secure: config.secure,
      auth: config.user ? { user: config.user, pass: config.password } : undefined,
      connectionTimeout: 10_000,
      socketTimeout: 10_000,
    });
    const deliveries = await Promise.allSettled(
      recipients.map(({ email }) =>
        transport.sendMail({
          from: config.from,
          to: email,
          subject: 'Outfitted audit chain head',
          text: `Sequence: ${head.sequence}\nRow hash: ${head.rowHash}\nExported at: ${head.exportedAt}\n`,
        }),
      ),
    );
    if (deliveries.some((delivery) => delivery.status === 'rejected' || delivery.value.rejected.length > 0)) {
      throw new Error('Audit head email failed for one or more Super Admins');
    }
  }

  private async purgeAudit() {
    const result = await this.asRetention(async (db) => {
      await this.lockAuditMaintenance(db);
      const [range] = await db.$queryRaw<{ first: bigint; last: bigint; years: number }[]>`
        SELECT retention_years AS years,
          COALESCE((SELECT max(sequence) FROM audit_chain_anchor), 0) + 1 AS first,
          COALESCE(
            (SELECT sequence FROM audit_logs WHERE created_at >= now() - make_interval(years => retention_years)
              ORDER BY sequence LIMIT 1),
            last_sequence + 1
          ) - 1 AS last
        FROM audit_chain_head CROSS JOIN audit_retention_config WHERE audit_chain_head.id AND audit_retention_config.id`;
      if (!range) throw new Error('Audit retention configuration is missing');
      if (range.first > range.last) return { processed: 0, details: { years: range.years } };
      const dir = this.config.auditArchiveDir;
      if (!dir) throw new Error('AUDIT_ARCHIVE_DIR is required before expired audit rows can be removed');

      const { report, expected } = await this.verifyAgainstExport();
      if (!report.ok) throw new Error(`AUDIT_CHAIN_BROKEN at sequence ${report.firstBreakSequence}`);
      // Keep the last exported head accessible as a row or as the new anchor.
      const exportedSeq = expected ? BigInt(expected.sequence) : range.last;
      const last = exportedSeq < range.last ? exportedSeq : range.last;
      if (last < range.first) return { processed: 0, details: { years: range.years } };
      const [tail] = await db.$queryRaw<{ row_hash: string }[]>`SELECT row_hash FROM audit_logs WHERE sequence = ${last}`;
      const archive = await archiveAuditRows(dir, range.first, last, this.auditArchiveBatches(db, range.first, last));
      await db.$executeRaw`INSERT INTO audit_chain_anchor (sequence, row_hash) VALUES (${last}, ${tail.row_hash})`;
      const processed = await db.$executeRaw`DELETE FROM audit_logs WHERE sequence BETWEEN ${range.first} AND ${last}`;
      if (BigInt(processed) !== last - range.first + 1n) throw new Error('Audit archive and purge counts differ');
      return { processed, details: { years: range.years, firstSequence: range.first.toString(), lastSequence: last.toString(), archive } };
    }, AUDIT_MAINTENANCE_TIMEOUT);

    await this.audit.record({ action: AuditAction.AUDIT_PURGE, entityType: 'audit_log', after: { count: result.processed, ...result.details } });
    return { ...result, created: 0, skipped: 0 };
  }

  private async *auditArchiveBatches(db: Db, first: bigint, last: bigint): AsyncIterable<string[]> {
    let cursor = first;
    while (cursor <= last) {
      const rows = await db.$queryRaw<{ sequence: bigint; data: string }[]>`
        SELECT sequence, (to_jsonb(a) || jsonb_build_object('sequence', sequence::text))::text AS data
        FROM audit_logs a WHERE sequence BETWEEN ${cursor} AND ${last} ORDER BY sequence LIMIT 1000`;
      if (!rows.length) throw new Error(`Audit archive is missing sequence ${cursor}`);
      for (const row of rows) {
        if (row.sequence !== cursor) throw new Error(`Audit archive is missing sequence ${cursor}`);
        cursor += 1n;
      }
      yield rows.map((row) => row.data);
    }
  }
}
