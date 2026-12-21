import { readdir, stat, statfs } from 'node:fs/promises';
import { join } from 'node:path';

const DUMP_FILE = /\.(?:dump|pgdump|backup|sql)(?:\.(?:gz|zst))?$/i;

function isMissing(err: unknown): boolean {
  return (err as NodeJS.ErrnoException).code === 'ENOENT';
}

/** Newest non-empty PostgreSQL dump by modification time, excluding directories, symlinks and partial files. */
export async function latestBackupAt(directory: string): Promise<Date | null> {
  const entries = await readdir(directory, { withFileTypes: true }).catch((err: unknown) => {
    if (isMissing(err)) return [];
    throw err;
  });
  let latest: Date | null = null;
  for (const entry of entries) {
    if (!entry.isFile() || entry.name.startsWith('.') || !DUMP_FILE.test(entry.name)) continue;
    const file = await stat(join(directory, entry.name)).catch((err: unknown) => {
      // Retention may remove a dump while the directory is being scanned.
      if (isMissing(err)) return null;
      throw err;
    });
    if (file?.isFile() && file.size > 0 && (!latest || file.mtime > latest)) latest = file.mtime;
  }
  return latest;
}

export async function attachmentFreeBytes(directory: string): Promise<number | null> {
  try {
    const volume = await statfs(directory);
    return volume.bavail * volume.bsize;
  } catch (err) {
    if (isMissing(err)) return null;
    throw err;
  }
}
