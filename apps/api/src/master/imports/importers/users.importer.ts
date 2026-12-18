import { Injectable } from '@nestjs/common';
import type { EmploymentType, Prisma } from '@prisma/client';
import { AuditAction } from '../../../audit/audit-actions';
import { AuditService } from '../../../audit/audit.service';
import { EMPLOYEE_ROLE_CODE } from '../../../auth/auth.constants';
import { PasswordService } from '../../../auth/password.service';
import { ApiError } from '../../../common/api-error';
import { ClockService } from '../../../common/clock.service';
import { PrismaService } from '../../../prisma/prisma.service';
import { SettingsService } from '../../../settings/settings.service';
import { EMPLOYMENT_TYPES } from '../../../users/users.dto';
import { ImportApplyContext, ImportApplyResult, ImportColumn, ImportCredential, ImportPlan, ImportRow, Importer, RowErrors, normPath, validIsoDate } from '../import.types';
import { ImportLookups } from './import-lookups';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CODE_RE = /^[A-Za-z0-9-]{3,20}$/;
const PHONE_RE = /^[0-9 +-]{7,20}$/;

interface UserOp {
  row: number;
  employeeCode: string;
  name: string;
  email: string;
  departmentId: string | null;
  managerCode: string | null;
  floorLocationId: string;
  deskLocationId: string | null;
  jobTitle: string | null;
  phone: string | null;
  joinedAt: string;
  employmentType: EmploymentType;
  contractEndsAt: string | null;
  /** Filled by prepare(). */
  temporaryPassword?: string;
  passwordHash?: string;
}

const toDate = (s: string | null): Date | null => (s ? new Date(`${s}T00:00:00.000Z`) : null);

/**
 * Users from CSV (FR-MDS-022): manager by employee code (may appear later in the file, cycles checked over the whole
 * file), every user gets the EMPLOYEE role only and a temporary password. A row for an existing employee code or
 * email is rejected (existing users are edited through the users endpoints).
 */
@Injectable()
export class UsersImporter implements Importer {
  readonly entity = 'users' as const;
  readonly columns: readonly ImportColumn[] = [
    { name: 'employee_code', required: true, example: 'E-2001', description: '3 to 20 letters, digits or hyphen' },
    { name: 'name', required: true, example: 'Sara Ahmed' },
    { name: 'email', required: true, example: 'sara.ahmed@example.test' },
    { name: 'department', required: false, example: 'ENG', description: 'Department code or name' },
    { name: 'manager_employee_code', required: false, example: 'E-1001' },
    { name: 'floor', required: true, example: 'HQ / Main Building / Floor 2', description: 'Full path of a FLOOR location' },
    { name: 'desk', required: false, example: 'HQ / Main Building / Floor 2 / Open Office A / F2-D01', description: 'Full path of a DESK location' },
    { name: 'employment_type', required: false, example: 'EMPLOYEE', description: EMPLOYMENT_TYPES.join(', ') },
    { name: 'contract_ends_at', required: false, example: '', description: 'YYYY-MM-DD, required unless EMPLOYEE' },
    { name: 'joined_at', required: true, example: '2026-01-05', description: 'YYYY-MM-DD' },
    { name: 'job_title', required: false, example: 'Engineer' },
    { name: 'phone', required: false, example: '+92 300 1234567' },
  ];

  private readonly lookups: ImportLookups;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly passwords: PasswordService,
    private readonly settings: SettingsService,
    private readonly clock: ClockService,
  ) {
    this.lookups = new ImportLookups(prisma);
  }

  async validate(rows: ImportRow[]): Promise<ImportPlan> {
    const errors = new RowErrors();
    const db = this.prisma.client;
    const [locs, depts, users] = await Promise.all([this.lookups.locationsByPath(), this.lookups.departments(), db.user.findMany({ select: { employeeCode: true, email: true, status: true } })]);
    const codes = new Map(users.map((u) => [u.employeeCode.toLowerCase(), u]));
    const emails = new Set(users.map((u) => u.email.toLowerCase()));
    const seenCode = new Map<string, number>();
    const seenEmail = new Map<string, number>();
    const ops: UserOp[] = [];
    for (const r of rows) {
      const v = r.values;
      const before = errors.list.length;
      const code = (v.employee_code ?? '').trim();
      if (!CODE_RE.test(code)) errors.add(r.number, 'employee_code', 'INVALID', 'employee code is 3 to 20 letters, digits or hyphen', code);
      else if (codes.has(code.toLowerCase())) errors.add(r.number, 'employee_code', 'EXISTS', 'a user with this employee code already exists', code);
      else if (seenCode.has(code.toLowerCase())) errors.add(r.number, 'employee_code', 'DUPLICATE_IN_FILE', `the code also appears on row ${seenCode.get(code.toLowerCase())}`, code);
      else seenCode.set(code.toLowerCase(), r.number);
      const name = (v.name ?? '').trim().replace(/\s+/g, ' ');
      if (name.length < 2 || name.length > 100) errors.add(r.number, 'name', 'INVALID', 'name must be 2 to 100 characters', v.name);
      const email = (v.email ?? '').trim().toLowerCase();
      if (!EMAIL_RE.test(email) || email.length > 254) errors.add(r.number, 'email', 'INVALID', 'not a valid email address', v.email);
      else if (emails.has(email)) errors.add(r.number, 'email', 'EXISTS', 'a user with this email already exists', email);
      else if (seenEmail.has(email)) errors.add(r.number, 'email', 'DUPLICATE_IN_FILE', `the email also appears on row ${seenEmail.get(email)}`, email);
      else seenEmail.set(email, r.number);

      let departmentId: string | null = null;
      const dep = (v.department ?? '').trim();
      if (dep) {
        departmentId = depts.byKey.get(dep.toLowerCase()) ?? null;
        if (!departmentId) errors.add(r.number, 'department', 'NOT_FOUND', 'no active department with this code or name', dep);
      }
      const floor = locs.get(normPath(v.floor ?? ''));
      if (!(v.floor ?? '').trim()) errors.add(r.number, 'floor', 'REQUIRED', 'floor is required');
      else if (!floor || floor.type !== 'FLOOR') errors.add(r.number, 'floor', 'NOT_FOUND', 'no active FLOOR location with this full path', v.floor);
      let deskId: string | null = null;
      if ((v.desk ?? '').trim()) {
        const desk = locs.get(normPath(v.desk));
        if (!desk || desk.type !== 'DESK') errors.add(r.number, 'desk', 'NOT_FOUND', 'no active DESK location with this full path', v.desk);
        else deskId = desk.id;
      }
      const type = ((v.employment_type ?? '').trim().toUpperCase() || 'EMPLOYEE') as EmploymentType;
      if (!(EMPLOYMENT_TYPES as readonly string[]).includes(type)) errors.add(r.number, 'employment_type', 'INVALID', `one of ${EMPLOYMENT_TYPES.join(', ')}`, v.employment_type);
      const joined = (v.joined_at ?? '').trim();
      if (!validIsoDate(joined)) errors.add(r.number, 'joined_at', 'INVALID', 'a date as YYYY-MM-DD', v.joined_at);
      const ends = (v.contract_ends_at ?? '').trim();
      if (ends && !validIsoDate(ends)) errors.add(r.number, 'contract_ends_at', 'INVALID', 'a date as YYYY-MM-DD', ends);
      else if (type !== 'EMPLOYEE' && (EMPLOYMENT_TYPES as readonly string[]).includes(type)) {
        if (!ends) errors.add(r.number, 'contract_ends_at', 'REQUIRED', `required for ${type}`);
        else if (validIsoDate(joined) && ends < joined) errors.add(r.number, 'contract_ends_at', 'INVALID', 'must not be before joined_at', ends);
      }
      const phone = (v.phone ?? '').trim();
      if (phone && !PHONE_RE.test(phone)) errors.add(r.number, 'phone', 'INVALID', 'digits, spaces, plus and hyphen, 7 to 20 characters', phone);
      if ((v.job_title ?? '').length > 120) errors.add(r.number, 'job_title', 'TOO_LONG', 'at most 120 characters', v.job_title);
      if (errors.list.length > before) continue;
      ops.push({
        row: r.number,
        employeeCode: code,
        name,
        email,
        departmentId,
        managerCode: (v.manager_employee_code ?? '').trim() || null,
        floorLocationId: (floor as { id: string }).id,
        deskLocationId: deskId,
        jobTitle: (v.job_title ?? '').trim() || null,
        phone: phone || null,
        joinedAt: joined,
        employmentType: type,
        contractEndsAt: ends || null,
      });
    }

    // Managers: a file row or an ACTIVE user, never the person; cycles over the whole file.
    const fileByCode = new Map(ops.map((o) => [o.employeeCode.toLowerCase(), o]));
    for (const o of ops) {
      if (!o.managerCode) continue;
      const k = o.managerCode.toLowerCase();
      if (k === o.employeeCode.toLowerCase()) errors.add(o.row, 'manager_employee_code', 'INVALID', 'a user cannot be their own manager', o.managerCode);
      else if (!fileByCode.has(k)) {
        const ex = codes.get(k);
        // A manager whose own row was rejected is reported on that row, not here.
        if (!ex && !seenCode.has(k)) errors.add(o.row, 'manager_employee_code', 'NOT_FOUND', 'no user with this employee code in the file or the system', o.managerCode);
        else if (ex && ex.status !== 'ACTIVE') errors.add(o.row, 'manager_employee_code', 'INACTIVE', 'the manager must be an ACTIVE user', o.managerCode);
      }
    }
    for (const o of ops) {
      const visited = new Set<UserOp>([o]);
      let cur: UserOp = o;
      while (cur.managerCode) {
        const next = fileByCode.get(cur.managerCode.toLowerCase());
        if (!next || next === cur) break;
        if (visited.has(next)) {
          errors.add(o.row, 'manager_employee_code', 'MANAGER_CYCLE', 'the reporting line forms a cycle', o.managerCode ?? undefined);
          break;
        }
        visited.add(next);
        cur = next;
      }
    }
    return { toCreate: ops.length, toUpdate: 0, errors: errors.list, data: ops };
  }

  async prepare(plan: ImportPlan): Promise<void> {
    const ops = plan.data as UserOp[];
    for (let i = 0; i < ops.length; i += 8) {
      await Promise.all(
        ops.slice(i, i + 8).map(async (o) => {
          o.temporaryPassword = this.passwords.generateTemporary();
          o.passwordHash = await this.passwords.hash(o.temporaryPassword);
        }),
      );
    }
  }

  async apply(plan: ImportPlan, ctx: ImportApplyContext): Promise<ImportApplyResult> {
    const db = this.prisma.client;
    const ops = plan.data as UserOp[];
    const role = await db.role.findFirst({ where: { code: EMPLOYEE_ROLE_CODE, archivedAt: null }, select: { id: true } });
    if (!role) throw ApiError.internal('The EMPLOYEE role is not set up');
    const hours = await this.settings.get<number>('security.tempPasswordHours');
    const now = this.clock.now();
    const ids = new Map<string, string>();
    const credentials: ImportCredential[] = [];
    for (const o of ops) {
      const row = await db.user.create({
        data: {
          employeeCode: o.employeeCode,
          name: o.name,
          email: o.email,
          passwordHash: o.passwordHash as string,
          departmentId: o.departmentId,
          floorLocationId: o.floorLocationId,
          deskLocationId: o.deskLocationId,
          jobTitle: o.jobTitle,
          phone: o.phone,
          joinedAt: toDate(o.joinedAt) as Date,
          employmentType: o.employmentType,
          contractEndsAt: toDate(o.contractEndsAt),
          mustChangePassword: true,
          tempPasswordIssuedAt: now,
          tempPasswordIssuedById: ctx.principal.userId,
          tempPasswordExpiresAt: new Date(now.getTime() + hours * 3_600_000),
          userRolesByUser: { create: [{ roleId: role.id, assignedById: ctx.principal.userId }] },
        } satisfies Prisma.UserUncheckedCreateInput,
        select: { id: true },
      });
      ids.set(o.employeeCode.toLowerCase(), row.id);
      credentials.push({ employeeCode: o.employeeCode, name: o.name, email: o.email, temporaryPassword: o.temporaryPassword as string });
    }
    // Managers second, so a manager may come later in the file.
    const existing = await db.user.findMany({
      where: { employeeCode: { in: ops.map((o) => o.managerCode).filter((c): c is string => !!c), mode: 'insensitive' } },
      select: { id: true, employeeCode: true },
    });
    const managerIds = new Map([...existing.map((e) => [e.employeeCode.toLowerCase(), e.id] as const), ...ids]);
    for (const o of ops) {
      const managerId = o.managerCode ? (managerIds.get(o.managerCode.toLowerCase()) ?? null) : null;
      const id = ids.get(o.employeeCode.toLowerCase()) as string;
      if (managerId) await db.user.update({ where: { id }, data: { managerId } });
      await this.audit.record({
        action: AuditAction.USER_CREATE,
        entityType: 'user',
        entityId: id,
        after: {
          employeeCode: o.employeeCode,
          name: o.name,
          email: o.email,
          departmentId: o.departmentId,
          managerId,
          floorLocationId: o.floorLocationId,
          deskLocationId: o.deskLocationId,
          employmentType: o.employmentType,
          contractEndsAt: o.contractEndsAt,
          joinedAt: o.joinedAt,
          roles: [EMPLOYEE_ROLE_CODE],
          initialAccess: 'GENERATED_ONE_TIME',
          importBatchId: ctx.batchId,
        },
      });
    }
    return { created: ops.length, updated: 0, credentials };
  }
}
