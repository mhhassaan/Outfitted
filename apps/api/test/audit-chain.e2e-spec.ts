import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { ClsService } from 'nestjs-cls';
import { AuditAction } from '../src/audit/audit-actions';
import { HashedAuditFields, ZERO_HASH, computeRowHash } from '../src/audit/audit-hash';
import { AuditVerifier } from '../src/audit/audit-verifier';
import { AuditService } from '../src/audit/audit.service';
import { ClockService } from '../src/common/clock.service';
import { RequestContext } from '../src/common/request-context.service';
import { mapDbError } from '../src/common/map-db-error';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp, insertUser, ownerClient, resetDatabase } from './helpers';

/**
 * T-36 / T-45 style: the hash chain under concurrency, recomputation, tamper detection, rollback and the
 * append-only privileges (SRS 4.6.11, 4.6.13, 9.1.5).
 */
describe('audit hash chain (integration)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let audit: AuditService;
  let verifier: AuditVerifier;
  let owner: PrismaClient;
  let clock: ClockService;
  let ctx: RequestContext;
  const key = process.env.AUDIT_HMAC_KEY as string;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    audit = app.get(AuditService);
    verifier = app.get(AuditVerifier);
    clock = app.get(ClockService);
    ctx = app.get(RequestContext);
    owner = ownerClient();
  });
  afterAll(async () => {
    await owner.$disconnect();
    await app.close();
  });
  beforeEach(() => resetDatabase());

  const write = (i: number, extra: Record<string, unknown> = {}) => prisma.runInTx(() => audit.record({ action: AuditAction.ASSET_UPDATE, entityType: 'asset', after: { i, ...extra } }));

  const rows = () => owner.$queryRaw<{ sequence: bigint; row_hash: string; prev_hash: string }[]>`SELECT sequence, row_hash, prev_hash FROM audit_logs ORDER BY sequence`;

  /** Runs `fn` as the owner with the immutability and chain triggers disabled, like an attacker with DB rights. */
  async function tamper(fn: (tx: Omit<PrismaClient, '$transaction' | '$connect' | '$disconnect' | '$on' | '$use' | '$extends'>) => Promise<void>) {
    await owner.$transaction(async (tx) => {
      await tx.$executeRawUnsafe('ALTER TABLE audit_logs DISABLE TRIGGER USER');
      await fn(tx);
      await tx.$executeRawUnsafe('ALTER TABLE audit_logs ENABLE TRIGGER USER');
    });
  }

  describe('writes', () => {
    it('chains sequential rows from 64 zeros', async () => {
      for (let i = 0; i < 5; i++) await write(i);
      const r = await rows();
      expect(r.map((x) => Number(x.sequence))).toEqual([1, 2, 3, 4, 5]);
      expect(r[0].prev_hash).toBe(ZERO_HASH);
      for (let i = 1; i < r.length; i++) expect(r[i].prev_hash).toBe(r[i - 1].row_hash);
      const v = await verifier.verifyChain();
      expect(v).toMatchObject({ ok: true, code: null, checked: 5, firstSequence: '1', lastSequence: '5', headSequence: '5', breaks: [] });
    });

    it.each([30, 100])('%d parallel audit writes keep a gapless, valid chain', async (n) => {
      await Promise.all(Array.from({ length: n }, (_, i) => write(i)));
      const r = await rows();
      expect(r).toHaveLength(n);
      expect(r.map((x) => Number(x.sequence))).toEqual(Array.from({ length: n }, (_, i) => i + 1));
      for (let i = 1; i < r.length; i++) expect(r[i].prev_hash).toBe(r[i - 1].row_hash);
      const v = await verifier.verifyChain({ batchSize: 40 });
      expect(v.ok).toBe(true);
      expect(v.checked).toBe(n);
      const head = await owner.$queryRaw<{ last_sequence: bigint; last_hash: string }[]>`SELECT * FROM audit_chain_head`;
      expect(Number(head[0].last_sequence)).toBe(n);
      expect(head[0].last_hash).toBe(r[n - 1].row_hash);
    });

    it('recomputing the hash from the stored values matches to the last digit', async () => {
      const userId = await insertUser(owner, 1);
      await app.get(ClsService).run(async () => {
        ctx.setActor({ type: 'USER', id: userId, name: 'Test User 1', sessionId: 'fam-1' });
        await clock.runAt(new Date('2026-12-17T09:30:15.123Z'), () =>
          prisma.runInTx(() =>
            audit.record({
              action: AuditAction.ASSET_UPDATE,
              entityType: 'asset',
              entityId: 'AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA',
              reason: 'because of a reason',
              before: { n: 1.5, big: 12345678901n, nested: { z: [1, 'é', null], a: true } },
              after: { when: new Date('2026-01-01T00:00:00Z') },
              ip: '2001:0db8:0000:0000:0000:0000:0000:0001',
              userAgent: 'jest/1',
            }),
          ),
        );
      });
      const stored = await owner.$queryRaw<Record<string, any>[]>`
        SELECT sequence::text AS sequence,
               to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS created_at,
               actor_type::text AS actor_type, actor_id::text AS actor_id, job_name, on_behalf_of_id::text AS on_behalf_of_id,
               session_id, correlation_id::text AS correlation_id, action, outcome::text AS outcome, entity_type,
               entity_id::text AS entity_id, reason, "before", "after", abbrev(ip) AS ip, user_agent, request_id,
               prev_hash, row_hash, actor_name
        FROM audit_logs`;
      expect(stored).toHaveLength(1);
      const s = stored[0];
      expect(s.created_at).toBe('2026-12-17T09:30:15.123Z');
      expect(s.ip).toBe('2001:db8::1'); // the form PostgreSQL stores, which is what was hashed
      expect(s.entity_id).toBe('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
      expect(s.actor_name).toBe('Test User 1');
      expect(s.before).toEqual({ n: 1.5, big: '12345678901', nested: { z: [1, 'é', null], a: true } });
      const f: HashedAuditFields = {
        sequence: s.sequence,
        createdAt: s.created_at,
        actorType: s.actor_type,
        actorId: s.actor_id,
        jobName: s.job_name,
        onBehalfOfId: s.on_behalf_of_id,
        sessionId: s.session_id,
        correlationId: s.correlation_id,
        action: s.action,
        outcome: s.outcome,
        entityType: s.entity_type,
        entityId: s.entity_id,
        reason: s.reason,
        before: s.before,
        after: s.after,
        ip: s.ip,
        userAgent: s.user_agent,
        requestId: s.request_id,
      };
      expect(computeRowHash(key, s.prev_hash, f)).toBe(s.row_hash);
      expect(s.prev_hash).toBe(ZERO_HASH);
    });

    it('rolls back the audit row, the sequence and the head with the business transaction (no gap)', async () => {
      await write(1);
      await expect(
        prisma.runInTx(async () => {
          await audit.record({ action: AuditAction.ASSET_UPDATE, entityType: 'asset', after: { doomed: true } });
          throw new Error('business failure after the audit write');
        }),
      ).rejects.toThrow('business failure');
      const head = await owner.$queryRaw<{ last_sequence: bigint }[]>`SELECT last_sequence FROM audit_chain_head`;
      expect(Number(head[0].last_sequence)).toBe(1);
      await write(2);
      expect((await rows()).map((r) => Number(r.sequence))).toEqual([1, 2]);
      expect((await verifier.verifyChain()).ok).toBe(true);
    });

    it('two audit rows of one transaction commit together and rollback together', async () => {
      await prisma.runInTx(async () => {
        await audit.record({ action: AuditAction.ASSET_CREATE, entityType: 'asset' });
        await audit.record({ action: AuditAction.ASSIGNMENT_CREATE, entityType: 'assignment' });
      });
      expect(await rows()).toHaveLength(2);
      await expect(
        prisma.runInTx(async () => {
          await audit.record({ action: AuditAction.ASSET_CREATE, entityType: 'asset' });
          await audit.record({ action: AuditAction.ASSIGNMENT_CREATE, entityType: 'assignment' });
          throw new Error('x');
        }),
      ).rejects.toThrow();
      expect(await rows()).toHaveLength(2);
    });

    it('works with an explicit clock and the SYSTEM_JOB and IMPORT actors', async () => {
      await clock.runAt(new Date('2026-01-05T09:00:00.000Z'), async () => {
        await prisma.runInTx(() => audit.record({ action: AuditAction.JOB_RUN, entityType: 'job', actor: { type: 'SYSTEM_JOB', id: null, name: 'system', jobName: 'low-stock' } }));
        await prisma.runInTx(() => audit.record({ action: AuditAction.ASSET_CREATE, entityType: 'asset', actor: { type: 'IMPORT', id: null, name: 'seed', jobName: 'seed' } }));
      });
      const r = await owner.$queryRaw<{ actor_type: string; job_name: string; actor_id: string | null; created_at: Date }[]>`
        SELECT actor_type::text AS actor_type, job_name, actor_id, created_at FROM audit_logs ORDER BY sequence`;
      expect(r.map((x) => [x.actor_type, x.job_name, x.actor_id])).toEqual([
        ['SYSTEM_JOB', 'low-stock', null],
        ['IMPORT', 'seed', null],
      ]);
      expect(r[0].created_at.toISOString()).toBe('2026-01-05T09:00:00.000Z');
      await expect(audit.record({ action: AuditAction.JOB_RUN, entityType: 'job', actor: { type: 'SYSTEM_JOB', id: null, name: 'system' } })).rejects.toThrow(/jobName/);
      expect((await verifier.verifyChain()).ok).toBe(true);
    });

    it('refuses a missing or short reason where one is required and an action outside the catalogue', async () => {
      await expect(audit.record({ action: AuditAction.SETTING_UPDATE, entityType: 'setting' })).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
      await expect(audit.record({ action: AuditAction.SETTING_UPDATE, entityType: 'setting', reason: '123456789' })).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
      await expect(audit.record({ action: 'made.up', entityType: 'x' })).rejects.toThrow(/catalogue/);
      await audit.record({ action: AuditAction.SETTING_UPDATE, entityType: 'setting', reason: '1234567890' });
      expect(await rows()).toHaveLength(1);
    });

    it('strips secrets and masks personal data before storing', async () => {
      await write(1, { password: 'hunter2', passwordHash: 'abc', user: { employeeCode: 'E1', name: 'Ayesha Khan', email: 'ayesha@x.test', phone: '0300', refreshToken: 't' } });
      const r = await owner.$queryRaw<{ after: any }[]>`SELECT "after" FROM audit_logs`;
      expect(r[0].after).toEqual({ i: 1, user: { employeeCode: 'E1', name: 'A. K.', email: 'a***@x.test' } });
    });
  });

  describe('DENIED rows', () => {
    it('are written in their own transaction, survive the rollback and merge repeats within a minute', async () => {
      clock.freeze(new Date('2026-06-01T10:00:00.000Z'));
      try {
        await expect(
          prisma.runInTx(async () => {
            await audit.record({ action: AuditAction.STOCK_ISSUE, entityType: 'stock_level', after: { qty: 1 } });
            throw new Error('INSUFFICIENT_STOCK');
          }),
        ).rejects.toThrow();
        // After the rollback the filter writes the refusal.
        for (let i = 0; i < 4; i++) {
          await audit.recordDenied({ action: 'stock.issue', entityType: 'stock_level', errorCode: 'INSUFFICIENT_STOCK', input: { requested: 5 + i } });
        }
        let r = await owner.$queryRaw<{ action: string; outcome: string; after: any }[]>`SELECT action, outcome::text AS outcome, "after" FROM audit_logs ORDER BY sequence`;
        expect(r).toHaveLength(1);
        expect(r[0]).toMatchObject({ action: 'stock.issue.denied', outcome: 'DENIED' });
        expect(r[0].after).toMatchObject({ errorCode: 'INSUFFICIENT_STOCK', count: 1 });

        await audit.flushDenied();
        r = await owner.$queryRaw<{ action: string; outcome: string; after: any }[]>`SELECT action, outcome::text AS outcome, "after" FROM audit_logs ORDER BY sequence`;
        expect(r).toHaveLength(2);
        expect(r[1].after).toMatchObject({ aggregated: true, repeatCount: 3 });

        // After the window a new row is written
        clock.freeze(new Date('2026-06-01T10:01:01.000Z'));
        await audit.recordDenied({ action: 'stock.issue', entityType: 'stock_level', errorCode: 'INSUFFICIENT_STOCK' });
        expect(await rows()).toHaveLength(3);
        await audit.flushDenied();
        expect((await verifier.verifyChain()).ok).toBe(true);
      } finally {
        clock.unfreeze();
      }
    });

    it('failed logins store a keyed hash of the email, never the email, throttled per email and IP', async () => {
      await audit.recordFailedLogin({ email: 'Someone@Example.test', ip: '10.1.1.1' });
      await audit.recordFailedLogin({ email: 'someone@example.test', ip: '10.1.1.1' });
      await audit.recordFailedLogin({ email: 'someone@example.test', ip: '10.1.1.2' });
      const r = await owner.$queryRaw<{ action: string; after: any; ip: string }[]>`SELECT action, "after", abbrev(ip) AS ip FROM audit_logs ORDER BY sequence`;
      expect(r).toHaveLength(2);
      expect(JSON.stringify(r)).not.toMatch(/someone/i);
      expect(r[0].after.emailHash).toBe(audit.hashEmail('someone@example.test'));
      expect(r[0].after.emailHash).toMatch(/^[0-9a-f]{64}$/);
      expect(r[0].action).toBe('auth.login.failed');
      await audit.flushDenied();
    });
  });

  describe('tamper detection (verifier reports the exact sequence)', () => {
    beforeEach(async () => {
      for (let i = 1; i <= 8; i++) await write(i);
      expect((await verifier.verifyChain()).ok).toBe(true);
    });

    it('detects an edited row as owner with the trigger disabled', async () => {
      await tamper(async (tx) => {
        await tx.$executeRawUnsafe(`UPDATE audit_logs SET "after" = '{"i": 999}'::jsonb WHERE sequence = 4`);
      });
      const v = await verifier.verifyChain();
      expect(v.ok).toBe(false);
      expect(v.code).toBe('AUDIT_CHAIN_BROKEN');
      expect(v.firstBreakSequence).toBe('4');
      expect(v.breaks).toEqual([expect.objectContaining({ sequence: '4', kind: 'ROW_HASH' })]);
    });

    it('detects an edit of any hashed column (reason, action, createdAt, actor)', async () => {
      await tamper(async (tx) => {
        await tx.$executeRawUnsafe(`UPDATE audit_logs SET action = 'asset.create' WHERE sequence = 2`);
        await tx.$executeRawUnsafe(`UPDATE audit_logs SET created_at = created_at + interval '1 millisecond' WHERE sequence = 6`);
        await tx.$executeRawUnsafe(`UPDATE audit_logs SET reason = 'edited later' WHERE sequence = 7`);
      });
      const v = await verifier.verifyChain();
      expect(v.breaks.map((b) => [b.sequence, b.kind])).toEqual([
        ['2', 'ROW_HASH'],
        ['6', 'ROW_HASH'],
        ['7', 'ROW_HASH'],
      ]);
    });

    it('does not flag the actor name, which is excluded from the hash (anonymisation)', async () => {
      await tamper(async (tx) => {
        await tx.$executeRawUnsafe(`UPDATE audit_logs SET actor_name = 'anonymised' WHERE sequence = 3`);
      });
      expect((await verifier.verifyChain()).ok).toBe(true);
    });

    it('detects a deleted middle row at the missing sequence', async () => {
      await tamper(async (tx) => {
        await tx.$executeRawUnsafe(`DELETE FROM audit_logs WHERE sequence = 5`);
      });
      const v = await verifier.verifyChain();
      expect(v.ok).toBe(false);
      expect(v.firstBreakSequence).toBe('5');
      expect(v.breaks).toEqual([expect.objectContaining({ sequence: '5', kind: 'MISSING' })]);
    });

    it('detects a deleted first row', async () => {
      await tamper(async (tx) => {
        await tx.$executeRawUnsafe(`DELETE FROM audit_logs WHERE sequence = 1`);
      });
      const v = await verifier.verifyChain();
      expect(v.firstBreakSequence).toBe('1');
      expect(v.breaks[0].kind).toBe('MISSING');
    });

    it('detects a forged row appended with a valid link but no key', async () => {
      await tamper(async (tx) => {
        const last = await tx.$queryRaw<{ row_hash: string }[]>`SELECT row_hash FROM audit_logs WHERE sequence = 8`;
        await tx.$executeRawUnsafe(
          `INSERT INTO audit_logs (sequence, created_at, actor_type, actor_name, correlation_id, action, outcome, entity_type, prev_hash, row_hash)
           VALUES (9, now(), 'USER', 'mallory', gen_random_uuid(), 'asset.create', 'SUCCESS', 'asset', '${last[0].row_hash}', '${'a'.repeat(64)}')`,
        );
      });
      const v = await verifier.verifyChain();
      expect(v.ok).toBe(false);
      expect(v.breaks.map((b) => [b.sequence, b.kind])).toEqual(
        expect.arrayContaining([
          ['9', 'ROW_HASH'],
          ['9', 'HEAD'],
        ]),
      );
      expect(v.firstBreakSequence).toBe('9');
    });

    it('detects a forged row whose hash was recomputed with the wrong key', async () => {
      await tamper(async (tx) => {
        const last = await tx.$queryRaw<{ row_hash: string }[]>`SELECT row_hash FROM audit_logs WHERE sequence = 8`;
        const f: HashedAuditFields = {
          sequence: '9',
          createdAt: '2026-01-01T00:00:00.000Z',
          actorType: 'USER',
          actorId: null,
          jobName: null,
          onBehalfOfId: null,
          sessionId: null,
          correlationId: '33333333-3333-4333-8333-333333333333',
          action: 'asset.create',
          outcome: 'SUCCESS',
          entityType: 'asset',
          entityId: null,
          reason: null,
          before: null,
          after: null,
          ip: null,
          userAgent: null,
          requestId: null,
        };
        const forged = computeRowHash('not-the-key', last[0].row_hash, f);
        await tx.$executeRawUnsafe(
          `INSERT INTO audit_logs (sequence, created_at, actor_type, actor_name, correlation_id, action, outcome, entity_type, prev_hash, row_hash)
           VALUES (9, '2026-01-01T00:00:00.000Z', 'USER', 'mallory', '33333333-3333-4333-8333-333333333333', 'asset.create', 'SUCCESS', 'asset', '${last[0].row_hash}', '${forged}')`,
        );
        await tx.$executeRawUnsafe(`UPDATE audit_chain_head SET last_sequence = 9, last_hash = '${forged}'`);
      });
      const v = await verifier.verifyChain();
      expect(v.firstBreakSequence).toBe('9');
      expect(v.breaks).toEqual([expect.objectContaining({ sequence: '9', kind: 'ROW_HASH' })]);
    });

    it('detects a rewind (newest rows and head removed) against an exported head', async () => {
      const exported = (await rows())[7];
      await tamper(async (tx) => {
        await tx.$executeRawUnsafe(`DELETE FROM audit_logs WHERE sequence > 6`);
        await tx.$executeRawUnsafe(`UPDATE audit_chain_head SET last_sequence = 6, last_hash = (SELECT row_hash FROM audit_logs WHERE sequence = 6)`);
      });
      expect((await verifier.verifyChain()).ok).toBe(true); // the chain alone cannot show it
      const v = await verifier.verifyChain({ expectedHead: { sequence: exported.sequence, rowHash: exported.row_hash } });
      expect(v.ok).toBe(false);
      expect(v.breaks).toEqual([expect.objectContaining({ sequence: '8', kind: 'EXPORTED_HEAD' })]);
    });

    it('detects a head that no longer matches the last row', async () => {
      await tamper(async (tx) => {
        await tx.$executeRawUnsafe(`UPDATE audit_chain_head SET last_hash = '${'b'.repeat(64)}'`);
      });
      const v = await verifier.verifyChain();
      expect(v.breaks.map((b) => b.kind)).toEqual(['HEAD']);
    });

    it('verifies a purged chain through its anchor and detects a bad anchor link', async () => {
      const r = await rows();
      await tamper(async (tx) => {
        await tx.$executeRawUnsafe(`INSERT INTO audit_chain_anchor (sequence, row_hash) VALUES (3, '${r[2].row_hash}')`);
        await tx.$executeRawUnsafe(`DELETE FROM audit_logs WHERE sequence <= 3`);
      });
      const ok = await verifier.verifyChain();
      expect(ok).toMatchObject({ ok: true, anchorSequence: '3', firstSequence: '4', checked: 5 });
      await tamper(async (tx) => {
        await tx.$executeRawUnsafe(`UPDATE audit_chain_anchor SET row_hash = '${'c'.repeat(64)}'`);
      });
      const bad = await verifier.verifyChain();
      expect(bad.ok).toBe(false);
      expect(bad.firstBreakSequence).toBe('4');
      expect(bad.breaks[0].kind).toBe('PREV_HASH');
    });

    it('stops collecting at maxBreaks and says so', async () => {
      await tamper(async (tx) => {
        await tx.$executeRawUnsafe(`UPDATE audit_logs SET reason = 'x' WHERE sequence IN (2,3,4,5)`);
      });
      const v = await verifier.verifyChain({ maxBreaks: 2 });
      expect(v.breaks).toHaveLength(2);
      expect(v.truncated).toBe(true);
    });
  });

  describe('privileges of ims_app (SRS 4.6.6, 4.6.13)', () => {
    beforeEach(async () => {
      await write(1);
      await write(2);
    });
    const raw = (sql: string) => prisma.$executeRawUnsafe(sql);

    it('cannot UPDATE audit_logs', async () => {
      await expect(raw(`UPDATE audit_logs SET reason = 'x' WHERE sequence = 1`)).rejects.toThrow(/permission denied|append-only/);
    });
    it('cannot DELETE from audit_logs', async () => {
      await expect(raw(`DELETE FROM audit_logs WHERE sequence = 1`)).rejects.toThrow(/permission denied|append-only/);
    });
    it('cannot TRUNCATE audit_logs', async () => {
      await expect(raw(`TRUNCATE audit_logs`)).rejects.toThrow(/permission denied|append-only/);
    });
    it('cannot UPDATE or INSERT the chain head, anchor or retention config', async () => {
      await expect(raw(`UPDATE audit_chain_head SET last_sequence = 0`)).rejects.toThrow(/permission denied/);
      await expect(raw(`INSERT INTO audit_chain_anchor (sequence, row_hash) VALUES (1, '${'a'.repeat(64)}')`)).rejects.toThrow(/permission denied/);
      await expect(raw(`UPDATE audit_retention_config SET retention_years = 1`)).rejects.toThrow(/permission denied/);
    });
    it('cannot read the head with FOR UPDATE directly (needs the definer function)', async () => {
      await expect(prisma.$queryRawUnsafe(`SELECT * FROM audit_chain_head FOR UPDATE`)).rejects.toThrow(/permission denied/);
    });
    it('an INSERT that does not continue the chain is refused by the guard trigger and maps to 500 plus an alert', async () => {
      let err: unknown;
      try {
        await prisma.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT * FROM audit_chain_lock()`;
          await tx.$executeRawUnsafe(
            `INSERT INTO audit_logs (sequence, created_at, actor_type, actor_name, correlation_id, action, outcome, entity_type, prev_hash, row_hash)
             VALUES (99, now(), 'USER', 'x', gen_random_uuid(), 'asset.create', 'SUCCESS', 'asset', '${'0'.repeat(64)}', '${'0'.repeat(64)}')`,
          );
        });
      } catch (e) {
        err = e;
      }
      expect(err).toBeDefined();
      const mapped = mapDbError(err);
      expect(mapped.constraint).toBe('trg_audit_chain_order');
      expect(mapped.error.getStatus()).toBe(500);
      expect(mapped.alert).toBe('AUDIT_CHAIN_BROKEN');
      expect(mapped.error.details).toMatchObject({ expected: '3' });
    });
    it('even the owner is blocked by the append-only trigger while it is enabled', async () => {
      let err: unknown;
      try {
        await owner.$executeRawUnsafe(`UPDATE audit_logs SET reason = 'x' WHERE sequence = 1`);
      } catch (e) {
        err = e;
      }
      expect(mapDbError(err)).toMatchObject({ constraint: 'trg_append_only', alert: 'APPEND_ONLY_VIOLATION' });
    });
  });
});
