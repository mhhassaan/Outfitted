/**
 * `npm run admin:create -- --role SYSTEM_ADMIN --name "Full Name" --email person@company.com` (SRS 4.9 "Safety").
 *
 * Creates one administrator for a named person with a generated one-time temporary password that is printed once
 * and `mustChangePassword` true, never a default password. Refuses to run on a database that already has users
 * unless `--force` is given. Run it once per role (SYSTEM_ADMIN, SUPER_ADMIN) after `SEED_MODE=none npm run db:seed`.
 *
 *   --role SYSTEM_ADMIN|SUPER_ADMIN   required
 *   --name <text>                     required
 *   --email <address>                 required
 *   --force                           allow when users already exist
 *   --employee-code <code>            default: next free E####
 */
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { ClsService } from 'nestjs-cls';
import { RequestContext } from '../common/request-context.service';
import { loadDotEnv } from '../config/load-env';
import { PrismaService } from '../prisma/prisma.service';
import { SeedModule, SeedUsersService } from '../seed';

const ROLES = ['SYSTEM_ADMIN', 'SUPER_ADMIN'] as const;

function parse(argv: string[]): Record<string, string | true> {
  const out: Record<string, string | true> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const [k, inline] = a.slice(2).split(/=(.*)/s);
    if (inline !== undefined) out[k] = inline;
    else if (argv[i + 1] && !argv[i + 1].startsWith('--')) out[k] = argv[++i];
    else out[k] = true;
  }
  return out;
}

function fail(message: string): never {
  console.error(`admin:create: ${message}`);
  process.exit(1);
}

async function main(): Promise<void> {
  loadDotEnv();
  const args = parse(process.argv.slice(2));
  const role = args.role;
  const name = typeof args.name === 'string' ? args.name.trim() : '';
  const email = typeof args.email === 'string' ? args.email.trim().toLowerCase() : '';
  if (typeof role !== 'string' || !(ROLES as readonly string[]).includes(role)) fail(`--role must be one of ${ROLES.join(', ')}`);
  if (name.length < 2 || name.length > 120) fail('--name is required (2 to 120 characters)');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail('--email must be a valid email address');
  if (/@outfitted\.demo$/.test(email)) fail('--email must be a real address, not a demo address');

  const app = await NestFactory.createApplicationContext(SeedModule, { logger: ['error', 'warn'] });
  try {
    const users = app.get(SeedUsersService);
    const prisma = app.get(PrismaService);
    const cls = app.get(ClsService);
    const ctx = app.get(RequestContext);
    await cls.run(async () => {
      ctx.setActor({ type: 'IMPORT', id: null, name: 'admin-create', jobName: 'admin-create' });
      ctx.setMeta({ requestId: `admin-create-${Date.now().toString(36)}` });
      const existing = await users.userCount();
      if (existing > 0 && args.force !== true) fail(`the database already has ${existing} user(s); pass --force to add another administrator`);
      const hasRoles = await prisma.client.role.count({ where: { code: { in: [...ROLES] }, archivedAt: null } });
      if (hasRoles < 2) fail('roles are not set up: run `SEED_MODE=none npm run db:seed` first');
      const floor = await prisma.client.location.findFirst({ where: { type: 'FLOOR', archivedAt: null }, orderBy: { floorNumber: 'asc' }, select: { id: true } });
      if (!floor) fail('no floor location exists: run `SEED_MODE=none npm run db:seed` first');
      const code = typeof args['employee-code'] === 'string' ? (args['employee-code'] as string) : await users.nextEmployeeCode();
      const result = await users.create({
        employeeCode: code,
        name,
        email,
        departmentId: null,
        managerId: null,
        floorLocationId: floor.id,
        jobTitle: role === 'SUPER_ADMIN' ? 'Super Admin (Executive)' : 'System Administrator',
        joinedAt: new Date().toISOString().slice(0, 10),
        roles: [role, 'EMPLOYEE'],
        access: 'temporary',
      });
      if (!result.created) fail(`a user with ${email} already exists; nothing changed`);
      console.log(`admin:create: created ${role} ${name} <${email}> (employee code ${code})`);
      console.log('');
      console.log(`  One-time temporary password (shown once, not stored): ${result.temporaryPassword}`);
      console.log('  The person must change it at first sign-in.');
      console.log('');
    });
  } finally {
    await app.close();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
