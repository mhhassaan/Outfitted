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
import { DemoModule } from '../src/demo/demo.module';
import { DemoResetService } from '../src/demo/demo-reset.service';
import { SeedModule, SeedConfigError, SeedRunner, resolveSeedOptions } from '../src/seed';

async function main(): Promise<number> {
  loadDotEnv();
  // Against a remote database every statement costs a network round trip, so allow long transactions
  // (set DB_TX_TIMEOUT_MS yourself to change it). The API itself keeps the 15 s default.
  process.env.DB_TX_TIMEOUT_MS ??= '600000';
  process.env.DB_TX_MAX_WAIT_MS ??= '60000';
  const options = resolveSeedOptions(process.env); // fails fast before any connection
  const reset = process.argv.includes('--reset');
  if (reset) {
    const config = loadConfig(process.env);
    if (config.isProduction || !config.enableDbReset) throw new SeedConfigError('Database reset is disabled in this environment');
  }
  const app = await NestFactory.createApplicationContext(reset ? DemoModule : SeedModule, { logger: ['error', 'warn'] });
  try {
    const report = reset ? await app.get(DemoResetService).resetFromCli(console.log) : await app.get(SeedRunner).run(options);
    return report.ok ? 0 : 2;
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
