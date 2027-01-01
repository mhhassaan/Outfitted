import { mkdtemp, rm, symlink, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ClockService } from '../common/clock.service';
import type { JobOptions } from '../common/job-runner';
import { latestBackupAt } from './backup-check';
import { CheckJobs } from './check-jobs';

const opts = { trigger: 'MANUAL', asOf: '2026-12-21' } satisfies JobOptions;
const at = (date: string) => new Date(`${date}T00:00:00Z`);

function jobs(db: object, config: object = {}, settingValues: Record<string, unknown> = {}) {
  const clock = new ClockService();
  clock.freeze(at('2026-12-21'));
  return new CheckJobs(
    { client: db } as never,
    { run: async (_name: string, _opts: JobOptions, work: (day: string) => Promise<unknown>) => work(opts.asOf) } as never,
    { get: async (key: string) => settingValues[key] } as never,
    { managingRole: async (id: string) => (id === 'non-it' ? 'ADMIN_STORE' : 'IT_ASSET_MANAGER') } as never,
    {} as never,
    clock,
    config as never,
  );
}

describe('CheckJobs', () => {
  it('uses per-category warranty windows and only sends to holders of the managing role who receive the alert', async () => {
    const createMany = jest.fn().mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 });
    const db = {
      setting: { findMany: async () => [{ categoryId: 'non-it', value: 3 }] },
      asset: {
        findMany: jest.fn(async () => [
          { id: 'outside', tag: 'OUT', warrantyEnd: at('2026-12-25'), itemModel: { categoryId: 'non-it' } },
          { id: 'inside', tag: 'IN', warrantyEnd: at('2026-12-24'), itemModel: { categoryId: 'non-it' } },
        ]),
      },
      user: {
        findMany: jest.fn(async () => [
          { id: 'store', notificationPrefs: {} },
          { id: 'opted-out', notificationPrefs: { WARRANTY_ENDING: false } },
        ]),
      },
      notification: { createMany },
    };
    const check = jobs(db, {}, { 'alert.warrantyDays': 30 });
    await expect(check.run('warranty-ending', opts)).resolves.toMatchObject({ processed: 1, created: 1 });
    expect(db.asset.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { status: { notIn: ['DISPOSED', 'RETIRED', 'LOST'] }, warrantyEnd: { gte: at(opts.asOf), lte: at('2027-01-20') } },
      }),
    );
    expect(db.user.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { status: { not: 'INACTIVE' }, userRolesByUser: { some: { role: { code: 'ADMIN_STORE', archivedAt: null } } } },
      }),
    );
    expect(createMany).toHaveBeenCalledWith({
      data: [expect.objectContaining({ userId: 'store', dedupeKey: 'WARRANTY_ENDING:inside:2026-12-24' })],
      skipDuplicates: true,
    });
    await expect(check.run('warranty-ending', opts)).resolves.toMatchObject({ processed: 1, created: 0, skipped: 1 });
  });

  it('reports reconciliation counts and alerts System Admin even when samples are capped', async () => {
    const createMany = jest.fn().mockResolvedValue({ count: 1 });
    const db = {
      $queryRaw: async () => [
        { kind: 'asset_custody', id: 'asset-id', details: { tag: 'IT-1' }, count: 42 },
        { kind: 'stock_balance', id: 'stock-id', details: { ledger: '25.000' }, count: 1 },
      ],
      user: { findMany: async () => [{ id: 'admin' }] },
      notification: { createMany },
    };
    await expect(jobs(db).run('consistency-check', opts)).resolves.toMatchObject({
      processed: 43,
      created: 1,
      details: { totalFindings: 43, counts: { asset_custody: 42, stock_balance: 1 } },
    });
    expect(createMany).toHaveBeenCalledWith({
      data: [expect.objectContaining({ userId: 'admin', dedupeKey: 'JOB_FAILED:consistency-check:2026-12-21' })],
      skipDuplicates: true,
    });
  });

  describe('backup check', () => {
    let path: string;
    beforeEach(async () => {
      path = await mkdtemp(join(tmpdir(), 'outfitted-backup-check-'));
    });
    afterEach(async () => {
      await rm(path, { recursive: true, force: true });
    });

    it('finds the latest nonempty dump and ignores files still being written or unrelated to PostgreSQL', async () => {
      const old = join(path, 'old.dump');
      const latest = join(path, 'latest.sql.gz');
      await Promise.all([writeFile(old, 'dump'), writeFile(latest, 'dump')]);
      await Promise.all([
        utimes(old, at('2026-12-18'), at('2026-12-18')),
        utimes(latest, at('2026-12-19'), at('2026-12-19')),
        writeFile(join(path, 'partial.dump.tmp'), 'partial'),
        writeFile(join(path, 'empty.dump'), ''),
        writeFile(join(path, '.hidden.dump'), 'dump'),
        writeFile(join(path, 'attachments.tar.gz'), 'attachments'),
        symlink(latest, join(path, 'linked.dump')),
      ]);
      await expect(latestBackupAt(path)).resolves.toEqual(at('2026-12-19'));
      await expect(latestBackupAt(join(path, 'missing'))).resolves.toBeNull();
    });

    it('alerts for a missing or over-26-hour backup and records age and available upload bytes', async () => {
      const createMany = jest.fn().mockResolvedValue({ count: 1 });
      const check = jobs({ user: { findMany: async () => [{ id: 'admin' }] }, notification: { createMany } }, { backupDir: path, attachmentDir: path });
      await expect(check.run('backup-check', opts)).resolves.toMatchObject({ created: 1, details: { latestBackupAt: null, backupAgeHours: null, attachmentFreeBytes: expect.any(Number) } });
      const dump = join(path, 'db.dump');
      const boundary = new Date('2026-12-19T22:00:00Z');
      await writeFile(dump, 'dump');
      await utimes(dump, boundary, boundary);
      await expect(check.run('backup-check', opts)).resolves.toMatchObject({ created: 0, details: { backupAgeHours: 26 } });
      await utimes(dump, at('2026-12-19'), at('2026-12-19'));
      await expect(check.run('backup-check', opts)).resolves.toMatchObject({ created: 1, details: { backupAgeHours: 48 } });
      expect(createMany).toHaveBeenCalledTimes(2);
      for (const [input] of createMany.mock.calls) {
        expect(input).toEqual({ data: [expect.objectContaining({ userId: 'admin', dedupeKey: 'BACKUP_FAILED:2026-12-21' })], skipDuplicates: true });
      }
    });
  });
});
