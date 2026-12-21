import { Inject, Injectable } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { createReadStream, type ReadStream } from 'node:fs';
import { mkdir, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { ApiError } from '../../common/api-error';
import { APP_CONFIG, AppConfig } from '../../config';

const KEY_RE = /^[0-9a-f]{2}\/[0-9a-f]{32}\.[a-z0-9]{2,5}$/;

/** Files on the local attachment volume (ATTACHMENT_DIR), outside any served path, under random names. */
@Injectable()
export class AttachmentStorage {
  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  private pathFor(key: string): string {
    if (!KEY_RE.test(key)) throw ApiError.internal('Invalid storage key');
    const root = resolve(this.config.attachmentDir);
    const full = resolve(root, key);
    if (!full.startsWith(root + sep)) throw ApiError.internal('Invalid storage key');
    return full;
  }

  /** Writes the bytes under a fresh random key and returns it. Never overwrites (flag wx). */
  async put(bytes: Buffer, ext: string): Promise<string> {
    const hex = randomBytes(16).toString('hex');
    const key = `${hex.slice(0, 2)}/${hex}.${ext}`;
    const full = this.pathFor(key);
    await mkdir(dirname(full), { recursive: true, mode: 0o750 });
    await writeFile(full, bytes, { flag: 'wx', mode: 0o640 });
    return key;
  }

  async exists(key: string): Promise<boolean> {
    return stat(this.pathFor(key)).then(
      (s) => s.isFile(),
      () => false,
    );
  }

  open(key: string): ReadStream {
    return createReadStream(this.pathFor(key));
  }

  /** Discards a file written for a transaction that failed. */
  async discard(key: string): Promise<void> {
    await unlink(this.pathFor(key)).catch(() => undefined);
  }

  /** Soft removal: the bytes move to `.removed/` (never served) and stay for retention. */
  async retire(key: string): Promise<void> {
    const from = this.pathFor(key);
    const to = join(resolve(this.config.attachmentDir), '.removed', key.replace('/', '_'));
    await mkdir(dirname(to), { recursive: true, mode: 0o750 });
    await rename(from, to).catch(() => undefined);
  }

  /** Short-lived files (credentials CSV of an import): written under `tmp/`. */
  async putTemp(name: string, bytes: Buffer): Promise<string> {
    const key = `tmp/${name}`;
    const full = join(resolve(this.config.attachmentDir), key);
    await mkdir(dirname(full), { recursive: true, mode: 0o750 });
    await writeFile(full, bytes, { flag: 'wx', mode: 0o600 });
    return key;
  }

  async takeTemp(key: string): Promise<Buffer | null> {
    if (!/^tmp\/[0-9a-f-]{36}\.csv$/.test(key)) return null;
    const full = join(resolve(this.config.attachmentDir), key);
    const { readFile } = await import('node:fs/promises');
    const bytes = await readFile(full).catch(() => null);
    await unlink(full).catch(() => undefined);
    return bytes;
  }

  /** Removes an expired credentials file. Surface storage errors so cleanup can retry. */
  async discardTemp(key: string): Promise<void> {
    if (!/^tmp\/[0-9a-f-]{36}\.csv$/.test(key)) throw ApiError.internal('Invalid temporary storage key');
    await unlink(join(resolve(this.config.attachmentDir), key)).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error;
    });
  }
}
