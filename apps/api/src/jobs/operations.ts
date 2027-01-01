import { stat } from 'node:fs/promises';
import { Inject, Injectable } from '@nestjs/common';
import { JobRunStatus, Prisma } from '@prisma/client';
import { parseListQuery } from '../approvals/list-query';
import { ApiError } from '../common/api-error';
import { ClockService } from '../common/clock.service';
import { toPage } from '../common/pagination';
import { Principal } from '../common/permissions';
import { APP_CONFIG, AppConfig } from '../config';
import { isDemoResetEnabled } from '../demo/demo-reset.config';
import { HealthService } from '../health/health.service';
import { PrismaService } from '../prisma/prisma.service';
import { attachmentFreeBytes, latestBackupAt } from './backup-check';
import { names, schedules, allowAsOf, nextRun } from './catalogue';

function dateBound(values: string[] | undefined, end = false) {
  if (!values) return;
  const [value] = values;
  if (values.length !== 1 || !/^\d{4}-\d\d-\d\d$/.test(value) || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0, 10) !== value)
    throw new ApiError('INVALID_FILTER', 'Use one calendar date in YYYY-MM-DD format');
  return new Date(Date.parse(value + 'T00:00:00+05:00') + (end ? 86400000 : 0));
}
@Injectable()
export class Operations {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly db: PrismaService,
    private readonly clock: ClockService,
    private readonly health: HealthService,
  ) {}
  private resetEnabled(p: Principal) {
    return isDemoResetEnabled(this.config) && p.permissions.has('jobs.run') && !!p.roleCodes?.includes('SYSTEM_ADMIN');
  }
  async list(p: Principal) {
    const recent = await this.db.$queryRaw<
      { name: string; at: Date; status: JobRunStatus }[]
    >`SELECT DISTINCT ON(job_name) job_name AS name,started_at AS at,status FROM job_runs ORDER BY job_name,started_at DESC,id DESC`;
    const now = this.clock.now();
    return names.map((name) => {
      const last = recent.find((r) => r.name === name);
      return {
        name,
        schedule: schedules[name],
        lastRunAt: last?.at ?? null,
        lastStatus: last?.status ?? null,
        nextRunAt: this.config.schedulerEnabled && this.config.nodeEnv !== 'test' ? nextRun(name, now) : null,
        allowAsOf: allowAsOf(name, this.config),
        demoResetEnabled: this.resetEnabled(p),
      };
    });
  }
  async runs(query: Record<string, unknown>) {
    const { filter, page } = parseListQuery(query, ['name', 'status', 'from', 'to']);
    const gte = dateBound(filter.from),
      lt = dateBound(filter.to, true);
    if (gte && lt && gte >= lt) throw new ApiError('INVALID_FILTER', 'Start date must not follow end date');
    if (filter.status?.some((s) => !Object.hasOwn(JobRunStatus, s))) throw new ApiError('INVALID_FILTER', 'Unknown job status');
    const where: Prisma.JobRunWhereInput = { jobName: { in: filter.name }, status: { in: filter.status as JobRunStatus[] | undefined }, startedAt: { gte, lt } };
    const [rows, total] = await Promise.all([
      this.db.jobRun.findMany({ where, skip: page.skip, take: page.take, orderBy: [{ startedAt: 'desc' }, { id: 'desc' }], omit: { details: true } }),
      this.db.jobRun.count({ where }),
    ]);
    return toPage(rows, total, page);
  }
  async status(p: Principal) {
    const now = this.clock.now();
    const [jobs, ready, verification, lastBackupAt, uploadDiskFreeBytes, databaseDiskFreeBytes, databaseSizeBytes, backupDirExists, failedJobs7d] = await Promise.all([
      this.list(p),
      this.health.readiness(),
      this.db.auditLog.findFirst({ where: { action: 'audit.verify' }, orderBy: { sequence: 'desc' }, select: { after: true, createdAt: true } }),
      latestBackupAt(this.config.backupDir).catch(() => null),
      attachmentFreeBytes(this.config.attachmentDir).catch(() => null),
      this.config.databaseVolumeDir ? attachmentFreeBytes(this.config.databaseVolumeDir).catch(() => null) : null,
      this.db.$queryRaw<{ size: bigint }[]>`SELECT pg_database_size(current_database()) AS size`.then((r) => (r[0] ? Number(r[0].size) : null)).catch(() => null),
      stat(this.config.backupDir).then(
        (d) => d.isDirectory(),
        () => false,
      ),
      this.db.jobRun.count({ where: { status: 'FAILED', startedAt: { gte: new Date(+now - 7 * 86400000), lte: now } } }),
    ]);
    const { migrations, auditChain } = ready.checks;
    const unavailable: { backup?: string; databaseDisk?: string; databaseSize?: string; migrations?: string } = {};
    if (!lastBackupAt) {
      unavailable.backup = backupDirExists ? 'The backup folder has no database dump yet.' : `The backup folder ${this.config.backupDir} does not exist on this server (set BACKUP_DIR).`;
    }
    if (databaseSizeBytes == null) unavailable.databaseSize = 'The database size could not be read.';
    if (databaseDiskFreeBytes == null) unavailable.databaseDisk = this.config.databaseVolumeDir ? 'The database volume could not be read.' : 'No database volume is configured (DATABASE_VOLUME_DIR).';
    if (migrations.pending == null)
      unavailable.migrations =
        migrations.method === 'probe' ? 'The app role cannot read the migrations table and DATABASE_OWNER_URL is not set, so only a schema probe ran.' : 'The migration check did not run.';
    const verified = (verification?.after as { ok?: boolean } | null)?.ok ?? null;
    return {
      jobs,
      failedJobs7d,
      lastBackupAt,
      backupAgeHours: lastBackupAt ? Math.max(0, (+now - +lastBackupAt) / 3600000) : null,
      uploadDiskFreeBytes,
      databaseDiskFreeBytes,
      databaseSizeBytes,
      auditChain: { ok: auditChain.ok && verified !== false, headSequence: auditChain.headSequence, verifiedAt: verification?.createdAt ?? null, verified },
      pendingMigrations: migrations.pending?.length ?? null,
      appliedMigrations: migrations.applied ?? null,
      migrationCheck: migrations.method,
      unavailable,
      version: process.env.APP_VERSION ?? process.env.npm_package_version ?? '0.1.0',
      demoResetEnabled: this.resetEnabled(p),
    };
  }
}
