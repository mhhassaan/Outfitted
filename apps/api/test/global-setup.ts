import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { loadDotEnv } from '../src/config/load-env';

/**
 * Integration tests run against the local `ims` database as ims_app (DATABASE_URL). Before the run the
 * schema is migrated and every table, including audit_logs, is emptied through the owner script
 * scripts/db/reset.sh (SRS 4.6.15, `ims_test_reset`), which refuses outside development, test and demo.
 */
export default async function globalSetup(): Promise<void> {
  process.env.NODE_ENV = 'test';
  loadDotEnv();
  process.env.NODE_ENV = 'test';
  const repoRoot = join(__dirname, '../../..');
  execFileSync('bash', [join(repoRoot, 'scripts/db/reset.sh')], {
    cwd: repoRoot,
    env: { ...process.env, NODE_ENV: 'test', ENABLE_DB_RESET: 'true' },
    stdio: 'inherit',
  });
}
