import { Inject, Injectable } from '@nestjs/common';
import { AuditAction } from '../audit/audit-actions';
import { AuditService } from '../audit/audit.service';
import { PasswordService } from '../auth/password.service';
import { ApiError } from '../common/api-error';
import { ClockService } from '../common/clock.service';
import { APP_CONFIG, AppConfig } from '../config';
import { PrismaService } from '../prisma/prisma.service';
import { RbacSeedService } from '../rbac/rbac-seed.service';
import { SettingsService } from '../settings/settings.service';
import { DEMO_PASSWORD } from './seed.data';
import { assertDemoPasswordAllowed } from './seed.options';

export interface SeedUserInput {
  employeeCode: string;
  name: string;
  email: string;
  departmentId: string | null;
  managerId: string | null;
  floorLocationId: string;
  deskLocationId?: string | null;
  jobTitle?: string | null;
  phone?: string | null;
  joinedAt: string;
  employmentType?: 'EMPLOYEE' | 'INTERN' | 'CONTRACTOR' | 'CONSULTANT';
  contractEndsAt?: string | null;
  roles: string[];
  /** `demo`: the shared demo password, no forced change. `temporary`: generated one-time password, forced change. */
  access: 'demo' | 'temporary';
}

export interface SeedUserResult {
  id: string;
  created: boolean;
  /** Only for access 'temporary', only when the user was created by this call. Shown once, never stored in clear. */
  temporaryPassword?: string;
}

const toDate = (s: string | null | undefined): Date | null => (s ? new Date(`${s}T00:00:00.000Z`) : null);

/**
 * User creation for the seed and for `admin:create` (SRS 4.9 Safety). The regular UsersService.create needs a
 * signed-in principal, always sets a temporary password and cannot grant admin roles, so the bootstrap path
 * lives here: same table, same audit action (user.create), roles through RbacSeedService.assignRolesForSeed.
 */
@Injectable()
export class SeedUsersService {
  private demoHash: string | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly clock: ClockService,
    private readonly passwords: PasswordService,
    private readonly settings: SettingsService,
    private readonly rbac: RbacSeedService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /** Hash of the shared demo password, computed once per run. Throws in production. */
  private async demoPasswordHash(): Promise<string> {
    assertDemoPasswordAllowed(this.config.nodeEnv);
    this.demoHash ??= await this.passwords.hash(DEMO_PASSWORD);
    return this.demoHash;
  }

  async userCount(): Promise<number> {
    return this.prisma.client.user.count();
  }

  async findReadyDemoUsers(plan: { email: string; roles: string[] }[]): Promise<Map<string, string>> {
    const rows = await this.prisma.client.user.findMany({
      where: { email: { in: plan.map(({ email }) => email) } },
      select: { id: true, email: true, userRolesByUser: { select: { role: { select: { code: true, archivedAt: true } } } } },
    });
    const byEmail = new Map(rows.map((row) => [row.email.toLowerCase(), row]));
    const ready = new Map<string, string>();
    for (const user of plan) {
      const row = byEmail.get(user.email);
      if (!row) continue;
      const held = new Set(row.userRolesByUser.filter(({ role }) => !role.archivedAt).map(({ role }) => role.code));
      if (user.roles.every((code) => held.has(code))) ready.set(user.email, row.id);
    }
    return ready;
  }

  async create(input: SeedUserInput): Promise<SeedUserResult> {
    const email = input.email.trim().toLowerCase();
    const found = await this.prisma.client.user.findFirst({ where: { OR: [{ email }, { employeeCode: input.employeeCode }] }, select: { id: true, email: true } });
    if (found) {
      if (found.email.toLowerCase() !== email) throw ApiError.conflict(`Employee code ${input.employeeCode} belongs to another user`);
      await this.rbac.assignRolesForSeed(found.id, input.roles); // no-op when already held
      return { id: found.id, created: false };
    }
    const now = this.clock.now();
    let hash: string;
    let temporaryPassword: string | undefined;
    const temp = input.access === 'temporary';
    if (temp) {
      temporaryPassword = this.passwords.generateTemporary();
      hash = await this.passwords.hash(temporaryPassword);
    } else {
      hash = await this.demoPasswordHash();
    }
    const hours = await this.settings.get<number>('security.tempPasswordHours').catch(() => 72);
    const id = await this.prisma.runInTx(async () => {
      const row = await this.prisma.client.user.create({
        data: {
          employeeCode: input.employeeCode,
          name: input.name,
          email,
          passwordHash: hash,
          departmentId: input.departmentId,
          managerId: input.managerId,
          floorLocationId: input.floorLocationId,
          deskLocationId: input.deskLocationId ?? null,
          jobTitle: input.jobTitle ?? null,
          phone: input.phone ?? null,
          joinedAt: toDate(input.joinedAt) as Date,
          employmentType: input.employmentType ?? 'EMPLOYEE',
          contractEndsAt: toDate(input.contractEndsAt),
          mustChangePassword: temp,
          passwordChangedAt: temp ? null : now,
          tempPasswordIssuedAt: temp ? now : null,
          tempPasswordExpiresAt: temp ? new Date(now.getTime() + hours * 3_600_000) : null,
        },
        select: { id: true },
      });
      await this.audit.record({
        action: AuditAction.USER_CREATE,
        entityType: 'user',
        entityId: row.id,
        after: {
          employeeCode: input.employeeCode,
          name: input.name,
          email,
          departmentId: input.departmentId,
          managerId: input.managerId,
          floorLocationId: input.floorLocationId,
          deskLocationId: input.deskLocationId ?? null,
          jobTitle: input.jobTitle ?? null,
          joinedAt: input.joinedAt,
          employmentType: input.employmentType ?? 'EMPLOYEE',
          contractEndsAt: input.contractEndsAt ?? null,
          initialAccess: temp ? 'GENERATED_ONE_TIME' : 'SEED_SHARED_DEMO_PASSWORD',
        },
      });
      return row.id;
    });
    await this.rbac.assignRolesForSeed(id, input.roles);
    return { id, created: true, ...(temporaryPassword ? { temporaryPassword } : {}) };
  }

  async setManager(userId: string, managerId: string): Promise<void> {
    const cur = await this.prisma.client.user.findUniqueOrThrow({ where: { id: userId }, select: { managerId: true } });
    if (cur.managerId === managerId) return;
    await this.prisma.runInTx(async () => {
      await this.prisma.client.user.update({ where: { id: userId }, data: { managerId } });
      await this.audit.record({ action: AuditAction.USER_UPDATE, entityType: 'user', entityId: userId, before: { managerId: cur.managerId }, after: { managerId } });
    });
  }

  /** First free employee code E0001, E0002, ... */
  async nextEmployeeCode(): Promise<string> {
    const rows = await this.prisma.client.$queryRaw<{ n: number | null }[]>`
      SELECT max(substring(employee_code from 2)::int) AS n FROM users WHERE employee_code ~ '^E[0-9]+$'`;
    return `E${String((rows[0]?.n ?? 0) + 1).padStart(4, '0')}`;
  }
}
