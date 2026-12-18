import { Injectable } from '@nestjs/common';
import { LicenseSeatPort } from '../requests/request-ports';
import { LicenseSeatsService } from './license-seats.service';

/**
 * The LICENSE_SEAT_PORT of the request module, bound to the same seat service the licenses screens use, so request
 * fulfilment, return requests and clearance share one set of rules: row lock, NO_FREE_SEAT, one seat per person (FR-LIC-004 to 006).
 * A seat given by a request starts without the "granted in vendor console" tick; IT ticks it (FR-LIC-007).
 */
@Injectable()
export class LicenseSeatPortAdapter implements LicenseSeatPort {
  constructor(private readonly seats: LicenseSeatsService) {}

  assign(i: { licenseId: string; userId: string; requestId: string; performedById: string; note?: string }): Promise<{ seatId: string }> {
    return this.seats.assign({ licenseId: i.licenseId, userId: i.userId, requestId: i.requestId, performedById: i.performedById, note: i.note, source: 'request' });
  }

  revoke(i: { licenseId: string; userId: string; performedById: string; reason: string }): Promise<{ seatId: string } | null> {
    return this.seats.revokeForUser(i);
  }
}
