import { Inject, Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AssetLifecycle } from '../assets/asset-lifecycle.service';
import { ClockService } from '../common/clock.service';
import { JobOptions, JobRunResult, JobRunner } from '../common/job-runner';
import { APP_CONFIG, AppConfig } from '../config';
import { WaitingService } from '../me/waiting.service';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { attachmentFreeBytes, latestBackupAt } from './backup-check';
import { consistencyFindings } from './consistency-findings';
import { dailyDigest } from './daily-digest';
import { optedOut } from './job-notices';

const WARRANTY_DAYS = 'alert.warrantyDays';
const HOUR_MS = 3_600_000;
const DAY_MS = HOUR_MS * 24;

@Injectable()
export class CheckJobs {
  private readonly logger = new Logger(CheckJobs.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly runner: JobRunner,
    private readonly settings: SettingsService,
    private readonly assets: AssetLifecycle,
    private readonly waiting: WaitingService,
    private readonly clock: ClockService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  run(name: string, opts: JobOptions): Promise<JobRunResult> {
    switch (name) {
      case 'warranty-ending':
        return this.runner.run(name, opts, (asOf) => this.warranty(asOf));
      case 'consistency-check':
        return this.runner.run(name, opts, (asOf) => this.consistency(asOf));
      case 'backup-check':
        return this.runner.run(name, opts, (asOf) => this.backup(asOf));
      case 'daily-digest':
        return this.runner.run(name, { ...opts, independent: true }, (asOf) => {
          const now = opts.asOf ? new Date(`${asOf}T08:30:00+05:00`) : this.clock.now();
          return dailyDigest(this.prisma, this.settings, this.waiting, asOf, now, (id, error) => {
            this.logger.error(`Could not compute daily digest for user ${id}: ${String(error)}`);
          });
        });
      default:
        throw new Error(`Unknown check job: ${name}`);
    }
  }

  private async warranty(asOf: string) {
    const db = this.prisma.client;
    const today = new Date(`${asOf}T00:00:00Z`);
    const [companyDays, overrides] = await Promise.all([
      this.settings.get<number>(WARRANTY_DAYS),
      db.setting.findMany({ where: { key: WARRANTY_DAYS, categoryId: { not: null } }, select: { categoryId: true, value: true } }),
    ]);
    const categoryDays = new Map(overrides.map((row) => [row.categoryId, Number(row.value)]));
    const maxDays = Math.max(companyDays, ...categoryDays.values());
    const eligible = await db.asset.findMany({
      where: { status: { notIn: ['DISPOSED', 'RETIRED', 'LOST'] }, warrantyEnd: { gte: today, lte: new Date(today.getTime() + maxDays * DAY_MS) } },
      select: { id: true, tag: true, warrantyEnd: true, itemModel: { select: { categoryId: true } } },
    });
    const categoryRoles = new Map<string, string>();
    const recipientsByRole = new Map<string, string[]>();
    const data: Prisma.NotificationCreateManyInput[] = [];
    let processed = 0;
    for (const asset of eligible) {
      const { categoryId } = asset.itemModel;
      const days = categoryDays.get(categoryId) ?? companyDays;
      if (!asset.warrantyEnd || asset.warrantyEnd.getTime() - today.getTime() > days * DAY_MS) continue;
      processed += 1;
      let role = categoryRoles.get(categoryId);
      if (!role) {
        role = (await this.assets.managingRole(categoryId)) ?? 'IT_ASSET_MANAGER';
        categoryRoles.set(categoryId, role);
      }
      let recipients = recipientsByRole.get(role);
      if (!recipients) {
        recipients = (await this.roleHolders(role)).filter((u) => !optedOut(u.notificationPrefs, 'WARRANTY_ENDING')).map((u) => u.id);
        recipientsByRole.set(role, recipients);
      }
      const end = asset.warrantyEnd.toISOString().slice(0, 10);
      for (const userId of recipients) {
        data.push({
          userId,
          type: 'WARRANTY_ENDING',
          title: 'Warranty ending',
          message: `Warranty for ${asset.tag} ends on ${end}.`,
          link: `/assets/${asset.id}`,
          entityType: 'asset',
          entityId: asset.id,
          dedupeKey: `WARRANTY_ENDING:${asset.id}:${end}`,
        });
      }
    }
    const created = await this.send(data);
    // One asset can notify multiple holders, so count skipped notifications independently of assets processed.
    return { processed, created, skipped: data.length - created };
  }

  private async consistency(asOf: string) {
    const details = await consistencyFindings(this.prisma.client);
    const n = details.totalFindings;
    const created = n
      ? await this.alertAdmins('JOB_FAILED', 'Consistency check found discrepancies', `Job consistency-check reported ${n} findings. See the jobs console.`, `JOB_FAILED:consistency-check:${asOf}`)
      : 0;
    return { processed: n, created, skipped: 0, details };
  }

  private async backup(asOf: string) {
    const [latest, free] = await Promise.all([latestBackupAt(this.config.backupDir), attachmentFreeBytes(this.config.attachmentDir)]);
    const hours = latest ? Math.max(0, (this.clock.now().getTime() - latest.getTime()) / HOUR_MS) : null;
    const details = { latestBackupAt: latest?.toISOString() ?? null, backupAgeHours: hours, attachmentFreeBytes: free };
    if (hours !== null && hours <= 26) return { processed: 1, created: 0, skipped: 0, details };
    const message = hours === null ? 'No database backup was found.' : `The latest database backup is ${hours.toFixed(1)} hours old.`;
    const created = await this.alertAdmins('BACKUP_FAILED', 'Database backup overdue', message, `BACKUP_FAILED:${asOf}`);
    return { processed: 1, created, skipped: 0, details };
  }

  private roleHolders(code: string) {
    return this.prisma.client.user.findMany({
      where: { status: { not: 'INACTIVE' }, userRolesByUser: { some: { role: { code, archivedAt: null } } } },
      select: { id: true, notificationPrefs: true },
    });
  }

  private async alertAdmins(type: 'JOB_FAILED' | 'BACKUP_FAILED', title: string, message: string, dedupeKey: string) {
    const admins = await this.roleHolders('SYSTEM_ADMIN');
    return this.send(admins.map(({ id }) => ({ userId: id, type, title, message, dedupeKey, link: '/settings/jobs' })));
  }

  private async send(data: Prisma.NotificationCreateManyInput[]): Promise<number> {
    if (data.length === 0) return 0;
    return (await this.prisma.client.notification.createMany({ data, skipDuplicates: true })).count;
  }
}
