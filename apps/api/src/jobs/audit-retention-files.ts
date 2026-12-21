import { randomUUID } from 'node:crypto';
import { mkdir, open, rename, unlink } from 'node:fs/promises';
import { dirname, join } from 'node:path';

export interface ExportedHead {
  sequence: string;
  rowHash: string;
  exportedAt: string;
}

/** The last newline-delimited head is sufficient for rewind detection. */
export async function readExportedHead(path: string): Promise<ExportedHead | null> {
  const file = await open(path, 'r').catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return null;
    throw error;
  });
  if (!file) return null;
  try {
    const { size } = await file.stat();
    const length = Math.min(size, 1024);
    const bytes = Buffer.alloc(length);
    await file.read(bytes, 0, length, size - length);
    const line = bytes.toString('utf8').trimEnd().split('\n').at(-1);
    let value: ExportedHead | null = null;
    try {
      value = JSON.parse(line ?? '');
    } catch {
      // An incomplete or malformed head must be reported as a chain break.
    }
    if (
      !value ||
      typeof value.sequence !== 'string' ||
      !/^(0|[1-9]\d{0,18})$/.test(value.sequence) ||
      BigInt(value.sequence) > 9223372036854775807n ||
      typeof value.rowHash !== 'string' ||
      !/^[a-f0-9]{64}$/.test(value.rowHash) ||
      typeof value.exportedAt !== 'string' ||
      !Number.isFinite(Date.parse(value.exportedAt))
    ) {
      throw new Error('The exported audit head is malformed');
    }
    return value;
  } finally {
    await file.close();
  }
}

async function syncDirectory(path: string): Promise<void> {
  const directory = await open(path, 'r');
  try {
    await directory.sync();
  } finally {
    await directory.close();
  }
}

export async function appendExportedHead(path: string, head: ExportedHead): Promise<void> {
  const dir = dirname(path);
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const file = await open(path, 'a', 0o600);
  try {
    await file.writeFile(`${JSON.stringify(head)}\n`, 'utf8');
    await file.sync();
  } finally {
    await file.close();
  }
  await syncDirectory(dir);
}

/** An archive is visible by its final name only after all rows are safely on the archive volume. */
export async function archiveAuditRows(dir: string, first: bigint, last: bigint, batches: AsyncIterable<string[]>): Promise<string> {
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const archive = `audit-${first}-${last}-${randomUUID()}.jsonl`;
  const temp = join(dir, `.${archive}.tmp`);
  const file = await open(temp, 'wx', 0o600);
  try {
    try {
      for await (const rows of batches) await file.writeFile(`${rows.join('\n')}\n`, 'utf8');
      await file.sync();
    } finally {
      await file.close();
    }
    await rename(temp, join(dir, archive));
    await syncDirectory(dir);
    return archive;
  } catch (error) {
    await unlink(temp).catch(() => undefined);
    throw error;
  }
}
