/**
 * `npm run audit-verify -w @outfitted/api` (after `npm run build`): recomputes the whole audit chain and
 * exits 0 when intact, 2 when broken (AUDIT_CHAIN_BROKEN, with the exact sequences), 1 on a runtime error.
 * Reads DATABASE_URL and AUDIT_HMAC_KEY from the environment or the repository .env.
 *
 *   --batch=<n>        rows per batch (default 10000)
 *   --json             print the full report as JSON
 *   --head=<seq>:<hash>  compare with a head exported earlier (FR-AUD-037)
 */
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { Module } from '@nestjs/common';
import { ClsModule } from 'nestjs-cls';
import { ConfigModule } from '../config/config.module';
import { PrismaModule } from '../prisma/prisma.module';
import { AuditVerifier } from './audit-verifier';

@Module({ imports: [ConfigModule, ClsModule.forRoot({ global: true }), PrismaModule], providers: [AuditVerifier] })
class AuditVerifyCliModule {}

async function main(): Promise<number> {
  const args = process.argv.slice(2);
  const arg = (name: string) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
  const json = args.includes('--json');
  const batchSize = arg('batch') ? Number(arg('batch')) : undefined;
  const head = arg('head');
  let expectedHead: { sequence: string; rowHash: string } | undefined;
  if (head) {
    const [sequence, rowHash] = head.split(':');
    expectedHead = { sequence, rowHash };
  }
  const app = await NestFactory.createApplicationContext(AuditVerifyCliModule, { logger: ['error', 'warn'] });
  try {
    const result = await app.get(AuditVerifier).verifyChain({ batchSize, expectedHead });
    if (json) {
      console.log(JSON.stringify(result, null, 2));
    } else if (result.ok) {
      console.log(`audit-verify OK: ${result.checked} rows, sequence ${result.firstSequence ?? '-'}..${result.lastSequence ?? '-'}, head ${result.headSequence}`);
    } else {
      console.error(`AUDIT_CHAIN_BROKEN: first break at sequence ${result.firstBreakSequence}`);
      for (const b of result.breaks) console.error(`  sequence ${b.sequence}  ${b.kind}  ${b.message}`);
      if (result.truncated) console.error('  (more breaks not listed)');
    }
    return result.ok ? 0 : 2;
  } finally {
    await app.close();
  }
}

main().then(
  (code) => process.exit(code),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
