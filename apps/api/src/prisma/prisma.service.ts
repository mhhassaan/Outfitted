import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { ClsService } from 'nestjs-cls';
import { APP_CONFIG, AppConfig } from '../config';

/** CLS key holding the interactive transaction client of the current business action. */
export const TX_KEY = 'prisma.tx';

export const TX_MAX_WAIT_MS = 15_000;
export const TX_TIMEOUT_MS = 15_000;

/**
 * Transaction limits in force. The defaults are the 15 s of FR-AUD-038. DB_TX_TIMEOUT_MS and DB_TX_MAX_WAIT_MS raise
 * them for a database with a high round-trip time (the seed against a remote Neon project sets 10 minutes).
 */
export function txLimits(env: NodeJS.ProcessEnv = process.env): { maxWait: number; timeout: number } {
  const num = (v: string | undefined, d: number) => (v && Number.isFinite(Number(v)) && Number(v) >= 1000 ? Math.floor(Number(v)) : d);
  return { maxWait: num(env.DB_TX_MAX_WAIT_MS, TX_MAX_WAIT_MS), timeout: num(env.DB_TX_TIMEOUT_MS, TX_TIMEOUT_MS) };
}
export const LOCK_TIMEOUT_MS = 10_000;

export type Db = Prisma.TransactionClient;

const JOIN_OPERATIONS = new Set(['findMany', 'findFirst', 'findFirstOrThrow', 'findUnique', 'findUniqueOrThrow']);

/**
 * Reads that load relations (`include`, or a `select` with relations) run as one SQL statement with joins, not one
 * statement per relation level. On a database that is far away every statement costs a network round trip, so a list
 * with five relations took six round trips one after the other and now takes one (measured: 2.0 s to 0.3 s at 120 ms
 * per round trip). A call can still choose with `relationLoadStrategy: 'query'`.
 */
export function withRelationJoins<C extends { $extends: PrismaClient['$extends'] }>(client: C) {
  return client.$extends({
    name: 'relation-joins',
    query: {
      $allModels: {
        $allOperations({ operation, args, query }) {
          const a = args as { include?: unknown; select?: unknown; relationLoadStrategy?: unknown } | undefined;
          if (a && JOIN_OPERATIONS.has(operation) && (a.include || a.select) && a.relationLoadStrategy === undefined) {
            return query({ ...a, relationLoadStrategy: 'join' } as typeof args);
          }
          return query(args);
        },
      },
    },
  });
}

/**
 * One transaction path for every service (SRS FR-AUD-038, 4.6.12).
 *
 *   await prisma.runInTx(async () => {
 *     await prisma.client.asset.create(...);     // `client` is the transaction client
 *     await audit.record({...});                 // joins the same transaction through CLS
 *   });
 *
 * Services never pass `tx` by hand: they read `prisma.client`, which is the CLS transaction when one is
 * active and the plain client otherwise. Nested runInTx calls join the outer transaction.
 */
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);
  /** The same connections with relation joins switched on. Every service reads and writes through this one. */
  private readonly joined = withRelationJoins(this) as unknown as Db & Pick<PrismaClient, '$transaction'>;

  constructor(
    private readonly cls: ClsService,
    @Inject(APP_CONFIG) config: AppConfig,
  ) {
    super({ datasources: { db: { url: config.databaseUrl } } });
  }

  async onModuleInit(): Promise<void> {
    await this.$connect();
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }

  /** The client to use: the transaction of the current action, or this client outside one. */
  get client(): Db {
    return (this.cls.isActive() ? this.cls.get<Db | undefined>(TX_KEY) : undefined) ?? this.joined;
  }

  /** True while the current async context is inside a runInTx transaction. */
  get inTx(): boolean {
    return this.cls.isActive() && !!this.cls.get(TX_KEY);
  }

  /**
   * Runs `fn` in one transaction with maxWait/timeout 15 s and lock_timeout 10 s (FR-AUD-038, FR-AUD-039).
   * Joins the transaction already open in this context. Works outside an HTTP request too (jobs, CLI,
   * seed): a CLS context is opened on demand. `timeoutMs` raises the 15 s timeout for bulk work (CSV imports).
   */
  async runInTx<T>(fn: () => Promise<T>, opts: { timeoutMs?: number } = {}): Promise<T> {
    if (!this.cls.isActive()) return this.cls.run(() => this.runInTx(fn, opts));
    if (this.cls.get(TX_KEY)) return fn();
    return this.joined.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT set_config('lock_timeout', ${`${LOCK_TIMEOUT_MS}ms`}, true)`;
        this.cls.set(TX_KEY, tx);
        try {
          return await fn();
        } finally {
          this.cls.set(TX_KEY, undefined);
        }
      },
      { maxWait: txLimits().maxWait, timeout: opts.timeoutMs ?? txLimits().timeout },
    );
  }

  /**
   * Runs `fn` in a brand new transaction even when the caller context already holds one. Used for the
   * rows that must survive a rollback (DENIED and failed-login audit rows, FR-AUD-017). Call it only
   * after the business transaction has ended: it never waits for, or shares, the chain lock of another
   * transaction held by the same request.
   */
  async runInNewTx<T>(fn: () => Promise<T>): Promise<T> {
    const run = () =>
      this.cls.run(() => {
        this.cls.set(TX_KEY, undefined);
        return this.runInTx(fn);
      });
    return this.cls.isActive() ? run() : this.cls.run(run);
  }

  /** SELECT 1 round trip used by readiness. */
  async ping(): Promise<void> {
    await this.$queryRaw`SELECT 1`;
  }
}
