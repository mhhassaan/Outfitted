/**
 * `npm run db:seed` (apps/api and repository root). Loads the demo seed (SRS 4.9) through the application
 * services in a standalone Nest context, as the ims_app role (DATABASE_URL). Exits 0 when the seed ran and the
 * audit chain verifies, 1 on an error, 2 when the chain is broken.
 *
 *   SEED_MODE=none|small|full   default: full in development and demo, small in test, required in production
 */
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { ApiError } from '../src/common/api-error';
import { loadConfig } from '../src/config/env.schema';
import { loadDotEnv } from '../src/config/load-env';
import { isTransientDbError } from '../src/prisma/prisma.service';
import { DemoModule } from '../src/demo/demo.module';
import { DemoResetService } from '../src/demo/demo-reset.service';
import { SeedModule, SeedConfigError, SeedRunner, resolveSeedOptions } from '../src/seed';

async function main(): Promise<number> {
  loadDotEnv();
  // Against a remote database every statement costs a network round trip, so allow long transactions
  // (set DB_TX_TIMEOUT_MS yourself to change it). The API itself keeps the 15 s default.
  // A blank value in .env counts as not set. A transaction that loses its connection (Prisma P2028) runs again.
  process.env.DB_TX_TIMEOUT_MS ||= '600000';
  process.env.DB_TX_MAX_WAIT_MS ||= '60000';
  process.env.DB_TX_RETRIES ||= '4';
  const options = resolveSeedOptions(process.env); // fails fast before any connection
  const reset = process.argv.includes('--reset');
  if (reset) {
    const config = loadConfig(process.env);
    if (config.isProduction || !config.enableDbReset) throw new SeedConfigError('Database reset is disabled in this environment');
  }
  const app = await NestFactory.createApplicationContext(reset ? DemoModule : SeedModule, { logger: ['error', 'warn'] });
  try {
    if (reset) return (await app.get(DemoResetService).resetFromCli(console.log)).ok ? 0 : 2;
    // The seed is safe to run again, so a lost connection outside a transaction starts the run again (it skips what exists).
    const runs = 4;
    for (let n = 1; ; n++) {
      try {
        return (await app.get(SeedRunner).run(options)).ok ? 0 : 2;
      } catch (e) {
        if (n >= runs || !isTransientDbError(e)) throw e;
        console.warn(`seed: the database connection was lost (${(e as { code?: string }).code}); starting again in 5 s (run ${n + 1} of ${runs}), done work is skipped`);
        await new Promise((resolve) => setTimeout(resolve, 5000));
      }
    }
  } finally {
    await app.close();
  }
}

main().then(
  (code) => process.exit(code),
  (e) => {
    console.error(e instanceof SeedConfigError ? `seed: ${e.message}` : e);
    process.exit(e instanceof ApiError && e.code === 'AUDIT_CHAIN_BROKEN' ? 2 : 1);
  },
);
