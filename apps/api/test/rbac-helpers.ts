import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import { AppModule } from '../src/app.module';
import { AuthMailer } from '../src/auth/auth-mailer.service';
import { APP_CONFIG } from '../src/config';
import { RbacSeedService } from '../src/rbac/rbac-seed.service';
import { setupApp } from '../src/setup';
import { ADMIN_PASSWORD, Client, FixtureUser, loginAs, makeUser, resetFixtureCache } from './auth-helpers';
import { resetDatabase, testConfig } from './helpers';

/** A mailer that can be switched to "delivers" and remembers what it was asked to send. */
export class FakeMailer extends AuthMailer {
  deliver = false;
  sent: { email: string; password: string }[] = [];
  override get delivers(): boolean {
    return this.deliver;
  }
  override async sendTemporaryPassword(to: { email: string }, temporary: string): Promise<void> {
    if (!this.deliver) throw new Error('not delivering');
    this.sent.push({ email: to.email, password: temporary });
  }
}

export async function createRbacApp(): Promise<{ app: INestApplication; mailer: FakeMailer }> {
  const config = testConfig({ TRUST_PROXY: 'true' });
  const mailer = new FakeMailer(config);
  const mod = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(APP_CONFIG)
    .useValue(config)
    .overrideProvider(AuthMailer)
    .useValue(mailer)
    .compile();
  const app = mod.createNestApplication();
  setupApp(app);
  await app.init();
  return { app, mailer };
}

/** Empties the database and writes the reference data through the seed service. Returns role code to id. */
export async function freshRbacWorld(app: INestApplication): Promise<Record<string, string>> {
  resetDatabase();
  resetFixtureCache();
  const seed = await app.get(RbacSeedService).seedReferenceData();
  return seed.roleIds;
}

export interface Person {
  user: FixtureUser;
  c: Client;
}

let ip = 0;
/** Creates a user with the given roles and signs them in from a fresh IP. */
export async function person(app: INestApplication, owner: PrismaClient, roles: Record<string, string>, roleCodes: string[], name: string): Promise<Person> {
  const user = await makeUser(owner, roles, { roles: roleCodes, name, password: ADMIN_PASSWORD });
  ip += 1;
  const c = await loginAs(app, user, `10.${100 + Math.floor(ip / 250)}.${ip % 250}.1`);
  return { user, c };
}

export async function auditActions(owner: PrismaClient, entityId?: string): Promise<string[]> {
  const rows = entityId
    ? await owner.$queryRaw<{ action: string }[]>`SELECT action FROM audit_logs WHERE entity_id = ${entityId}::uuid ORDER BY sequence`
    : await owner.$queryRaw<{ action: string }[]>`SELECT action FROM audit_logs ORDER BY sequence`;
  return rows.map((r) => r.action);
}

export async function countAudit(owner: PrismaClient, action: string): Promise<number> {
  const r = await owner.$queryRaw<{ n: bigint }[]>`SELECT COUNT(*)::bigint AS n FROM audit_logs WHERE action = ${action}`;
  return Number(r[0].n);
}
