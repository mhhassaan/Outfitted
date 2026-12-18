/**
 * `npm run db:seed` (apps/api and repository root). Loads the Phase 1 seed (SRS 4.9) through the application
 * services in a standalone Nest context, as the ims_app role (DATABASE_URL). Exits 0 when the seed ran and the
 * audit chain verifies, 1 on an error, 2 when the chain is broken.
 *
 *   SEED_MODE=none|small|full   default: full in development and demo, small in test, required in production
 */
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { loadDotEnv } from '../src/config/load-env';
import { SeedModule, SeedConfigError, SeedRunner, resolveSeedOptions } from '../src/seed';

async function main(): Promise<number> {
  loadDotEnv();
  // Against a remote database every statement costs a network round trip, so allow long transactions
  // (set DB_TX_TIMEOUT_MS yourself to change it). The API itself keeps the 15 s default.
  process.env.DB_TX_TIMEOUT_MS ??= '600000';
  process.env.DB_TX_MAX_WAIT_MS ??= '60000';
  const options = resolveSeedOptions(process.env); // fails fast before any connection
  const app = await NestFactory.createApplicationContext(SeedModule, { logger: ['error', 'warn'] });
  try {
    const report = await app.get(SeedRunner).run(options);
    return report.ok ? 0 : 2;
  } finally {
    await app.close();
  }
}

main().then(
  (code) => process.exit(code),
  (e) => {
    console.error(e instanceof SeedConfigError ? `seed: ${e.message}` : e);
    process.exit(1);
  },
);
