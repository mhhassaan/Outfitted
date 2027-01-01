import { Injectable } from '@nestjs/common';
import { AuditAction } from '../audit/audit-actions';
import { AuditService } from '../audit/audit.service';
import { ClockService } from '../common/clock.service';
import type { Principal } from '../common/permissions';
import { EmployeeEventsService } from '../employees/employee-events.service';
import { EmployeeLifecycleService } from '../employees/employee-lifecycle.service';
import { dateOnly } from '../employees/people-permissions';
import { PrismaService } from '../prisma/prisma.service';
import { SeedRecorder } from './seed-recorder.service';
import { DEMO_DOMAIN } from './seed.data';

/** Tags of the few assets the people seed hands to the demo leaver and mover, outside the range the assets phase numbers from. */
const TAGS = { leaverLaptop: 'OFT-LAP-98001', leaverMonitor: 'OFT-MON-98002', moverLaptop: 'OFT-LAP-98003' } as const;

/**
 * A joiner, a leaver in notice and a mover, created through the same event service the API uses (SRS 4.9, FR-AUD-041).
 * The assets phase does not exist yet, so the people the events are about receive three assets and one license seat
 * here (rows plus their `assignment.create` and `license.seat.assign` audit rows) to give the leaver clearance lines.
 */
@Injectable()
export class SeedPeopleEventsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly clock: ClockService,
    private readonly rec: SeedRecorder,
    private readonly events: EmployeeEventsService,
    private readonly lifecycle: EmployeeLifecycleService,
  ) {}

  private get db() {
    return this.prisma.client;
  }

  private async userByEmail(local: string) {
    return this.db.user.findUnique({ where: { email: `${local}@${DEMO_DOMAIN}` } });
  }

  private async ensureAsset(tag: string, categoryName: string, userId: string, byId: string): Promise<void> {
    const model = await this.db.itemModel.findFirst({ where: { category: { name: categoryName }, archivedAt: null }, orderBy: { name: 'asc' } });
    if (!model) return;
    await this.rec.ensure(
      'seed asset',
      () => this.db.asset.findUnique({ where: { tag }, select: { id: true } }),
      async () => {
        const asset = await this.db.asset.create({
          data: {
            tag,
            itemModelId: model.id,
            status: 'ASSIGNED',
            condition: 'GOOD',
            currentHolderId: userId,
            serial: `SEED-${tag}`,
            purchaseCost: model.defaultUnitCost ?? 0,
            notes: 'Seed asset for the people demo data',
          },
        });
        const a = await this.db.assignment.create({ data: { assetId: asset.id, userId, assignedById: byId, conditionOut: 'GOOD', note: 'Seed' } });
        await this.audit.record({ action: AuditAction.ASSIGNMENT_CREATE, entityType: 'asset', entityId: asset.id, after: { tag, holderId: userId, assignmentId: a.id, source: 'seed' } });
        return asset;
      },
      { action: AuditAction.ASSET_CREATE, entityType: 'asset', after: { tag, source: 'seed' } },
    );
  }

  private async ensureSeat(licenseName: string, userId: string, byId: string): Promise<void> {
    const lic = await this.db.softwareLicense.findFirst({ where: { name: { contains: licenseName, mode: 'insensitive' }, archivedAt: null } });
    if (!lic) return;
    await this.rec.ensure(
      'seed license seat',
      () => this.db.licenseSeat.findFirst({ where: { licenseId: lic.id, userId, revokedAt: null }, select: { id: true } }),
      async () => {
        const seat = await this.db.licenseSeat.create({ data: { licenseId: lic.id, userId, assignedById: byId, accessGrantedAt: this.clock.now(), note: 'Seed' } });
        await this.db.softwareLicense.update({ where: { id: lic.id }, data: { seatsAssigned: { increment: 1 } } });
        return seat;
      },
      { action: AuditAction.LICENSE_SEAT_ASSIGN, entityType: 'license_seat', after: { licenseId: lic.id, holderId: userId, source: 'seed' } },
    );
  }

  async seed(log: (line: string) => void): Promise<void> {
    const hr = await this.userByEmail('hr');
    const leaver = await this.userByEmail('leaver');
    const mover = await this.userByEmail('mover');
    if (!hr || !leaver || !mover) return;
    const principal: Principal = { userId: hr.id, name: hr.name, sessionId: null, permissions: new Set(['employees.manage', 'employees.read']), scopes: new Map([['employees.manage', 'ALL']]) };
    const today = await this.events.today();
    const plus = (n: number) => dateOnly(new Date(Date.parse(`${today}T00:00:00Z`) + n * 86_400_000)) as string;
    const open = (userId: string, type: 'JOINER' | 'LEAVER' | 'MOVER') =>
      this.db.employeeEvent.findFirst({ where: { userId, type, status: { in: ['PLANNED', 'IN_PROGRESS'] } }, select: { id: true } });
    const created: string[] = [];

    // Leaver in notice, with a laptop, a monitor and a Claude Code seat to clear.
    await this.ensureAsset(TAGS.leaverLaptop, 'Laptop', leaver.id, hr.id);
    await this.ensureAsset(TAGS.leaverMonitor, 'Monitor', leaver.id, hr.id);
    await this.ensureSeat('Claude Code', leaver.id, hr.id);
    if (!(await open(leaver.id, 'LEAVER'))) {
      await this.events.create({ type: 'LEAVER', userId: leaver.id, effectiveDate: plus(10), note: 'Seed: resignation, last working day in ten days' }, principal);
      created.push('leaver');
    }

    // Mover: Sales to Engineering in two weeks, keeps the laptop, leaves the desk set behind.
    await this.ensureAsset(TAGS.moverLaptop, 'Laptop', mover.id, hr.id);
    const eng = await this.db.department.findFirst({ where: { code: 'ENG' } });
    const lead = await this.userByEmail('lead');
    if (eng && lead && !(await open(mover.id, 'MOVER')) && mover.departmentId !== eng.id) {
      await this.events.create({ type: 'MOVER', userId: mover.id, effectiveDate: plus(14), toDepartmentId: eng.id, toManagerId: lead.id, note: 'Seed: transfer to Engineering' }, principal);
      created.push('mover');
    }

    // Joiner: the last generated Engineering employee, who starts next week.
    const demoMail = ['employee', 'leaver', 'lead', 'cto'].map((l) => `${l}@${DEMO_DOMAIN}`);
    const joiner = await this.db.user.findFirst({
      where: { department: { code: 'ENG' }, employmentType: 'EMPLOYEE', status: 'ACTIVE', email: { notIn: demoMail }, userRolesByUser: { every: { role: { code: 'EMPLOYEE' } } } },
      orderBy: { employeeCode: 'desc' },
    });
    if (joiner && !(await this.db.employeeEvent.findFirst({ where: { userId: joiner.id, type: 'JOINER' } }))) {
      await this.events.create(
        { type: 'JOINER', userId: joiner.id, effectiveDate: plus(7), toFloorLocationId: joiner.floorLocationId, toDeskLocationId: joiner.deskLocationId ?? undefined, note: 'Seed: starts next week' },
        principal,
      );
      created.push('joiner');
    }
    // HR-06: the contract-end notice for contractors inside the window exists right after the seed, not only after the 08:20 job.
    await this.lifecycle.checkContracts(today);
    log(`seed: people events ${created.length ? `created (${created.join(', ')})` : 'already in place'}`);
  }
}
