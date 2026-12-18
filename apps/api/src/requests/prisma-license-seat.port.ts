import { Injectable } from '@nestjs/common';
import { AuditAction } from '../audit/audit-actions';
import { AuditService } from '../audit/audit.service';
import { ApiError } from '../common/api-error';
import { ClockService } from '../common/clock.service';
import { PrismaService } from '../prisma/prisma.service';
import { LicenseSeatPort } from './request-ports';

/**
 * Default LicenseSeatPort: the seat rules of SRS 5.2.2 (`POST /licenses/{id}/seats`) on the license tables, in the
 * caller's transaction. The license row is locked, so two requests cannot take the last seat.
 */
@Injectable()
export class PrismaLicenseSeatPort implements LicenseSeatPort {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly clock: ClockService,
  ) {}

  private get db() {
    return this.prisma.client;
  }

  async assign(i: { licenseId: string; userId: string; requestId: string; performedById: string; note?: string }): Promise<{ seatId: string }> {
    const rows = await this.db.$queryRaw<{ seats_bought: number; seats_assigned: number; license_type: string; name: string; status: string }[]>`
      SELECT seats_bought, seats_assigned, license_type::text AS license_type, name, status::text AS status FROM software_licenses WHERE id = ${i.licenseId}::uuid FOR UPDATE`;
    const lic = rows[0];
    if (!lic) throw ApiError.notFound('License');
    if (lic.status !== 'ACTIVE') throw ApiError.conflict(`${lic.name} is ${lic.status} and has no seats to give`, { licenseId: i.licenseId, status: lic.status });
    if (lic.license_type === 'PER_SEAT') {
      const held = await this.db.licenseSeat.findFirst({ where: { licenseId: i.licenseId, userId: i.userId, revokedAt: null }, select: { id: true } });
      if (held) throw ApiError.conflict(`The user already holds a ${lic.name} seat`, { seatId: held.id });
    }
    if (lic.seats_assigned >= lic.seats_bought) {
      throw new ApiError('NO_FREE_SEAT', `${lic.name} has no free seat (${lic.seats_assigned} of ${lic.seats_bought} used)`, { licenseId: i.licenseId });
    }
    const now = this.clock.now();
    const seat = await this.db.licenseSeat.create({
      data: { licenseId: i.licenseId, userId: i.userId, assignedById: i.performedById, assignedAt: now, accessGrantedAt: now, requestId: i.requestId, note: i.note ?? null },
      select: { id: true },
    });
    await this.db.softwareLicense.update({ where: { id: i.licenseId }, data: { seatsAssigned: { increment: 1 }, version: { increment: 1 } } });
    await this.audit.record({
      action: AuditAction.LICENSE_SEAT_ASSIGN,
      entityType: 'license_seat',
      entityId: seat.id,
      after: { licenseId: i.licenseId, userId: i.userId, requestId: i.requestId, seatsAssigned: lic.seats_assigned + 1, seatsBought: lic.seats_bought },
    });
    return { seatId: seat.id };
  }

  async revoke(i: { licenseId: string; userId: string; performedById: string; reason: string }): Promise<{ seatId: string } | null> {
    await this.db.$queryRaw`SELECT id FROM software_licenses WHERE id = ${i.licenseId}::uuid FOR UPDATE`;
    const seat = await this.db.licenseSeat.findFirst({ where: { licenseId: i.licenseId, userId: i.userId, revokedAt: null }, select: { id: true } });
    if (!seat) return null;
    const now = this.clock.now();
    await this.db.licenseSeat.update({ where: { id: seat.id }, data: { revokedAt: now, revokedById: i.performedById, accessRemovedAt: now } });
    await this.db.softwareLicense.update({ where: { id: i.licenseId }, data: { seatsAssigned: { decrement: 1 }, version: { increment: 1 } } });
    await this.audit.record({
      action: AuditAction.LICENSE_SEAT_REVOKE,
      entityType: 'license_seat',
      entityId: seat.id,
      reason: i.reason,
      before: { revokedAt: null },
      after: { revokedAt: now.toISOString(), licenseId: i.licenseId, userId: i.userId },
    });
    return { seatId: seat.id };
  }
}
