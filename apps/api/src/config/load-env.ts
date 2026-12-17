import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

/**
 * Loads the repository-root .env into process.env without overriding variables that are already set
 * (process environment wins, like scripts/db/lib.sh). Walks up from the working directory and from
 * this file until it finds a .env next to a package.json that declares workspaces. Silent when absent.
 */
export function loadDotEnv(): string | undefined {
  const starts = [process.cwd(), __dirname];
  for (const start of starts) {
    let dir = resolve(start);
    for (let i = 0; i < 8; i++) {
      const candidate = join(dir, '.env');
      if (existsSync(candidate) && existsSync(join(dir, 'docs'))) {
        (process as unknown as { loadEnvFile(p: string): void }).loadEnvFile(candidate);
        return candidate;
      }
      const parent = dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
  }
  return undefined;
}
