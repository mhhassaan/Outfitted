import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditAction } from '../audit/audit-actions';
import { AuditService } from '../audit/audit.service';
import { requireScope } from '../auth/scope';
import { ApiError } from '../common/api-error';
import { ClockService } from '../common/clock.service';
import { Page, parseFilters, parsePagination, toPage } from '../common/pagination';
import type { Principal } from '../common/permissions';
import { FlatQuery } from '../assets/flat-query';
import { CsvParseError, parseCsv } from '../master/csv/csv';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { LicensesService, seatScopeWhere } from './licenses.service';
import { AssignSeatBody, RevokeSeatBody } from './licenses.dto';
import { LicPerm } from './license-permissions';
import { SEAT_INCLUDE, SeatRow, toSeatView } from './license-seat-view';
import { effectiveStatus } from './license-view';

const DAY = 86_400_000;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_CSV_BYTES = 10 * 1024 * 1024;
/** Hour (UTC) stored for a usage day entered by hand or by CSV: working hours in Asia/Karachi, so the day never shifts. */
const USAGE_HOUR_UTC = 7;

export interface AssignInput {
  licenseId: string;
  userId?: string | null;
  departmentId?: string | null;
  requestId?: string | null;
  performedById: string;
  note?: string | null;
  accessGranted?: boolean;
  /** Written to the audit row so a seat created by a request, an import or the seed can be told apart. */
  source?: string;
}

export interface UsageImportResult {
  dryRun: boolean;
  rows: number;
  matched: number;
  updated: number;
  unchanged: number;
  unmatched: { row: number; email: string; reason: string }[];
  invalid: { row: number; message: string }[];
  applied: boolean;
}

/**
 * Seat assignment, revoke, vendor-console ticks and last-used updates (SRS FR-LIC-004 to 008, 010, 021, 023, 4.5.9, 4.6.3).
 * Every method that changes seats takes the row lock of the license first, so seats used never exceed seats bought.
 * `assign` and `revokeForUser` serve the request fulfilment port; `revokeRow` serves leaver and mover clearance.
 */
@Injectable()
export class LicenseSeatsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly clock: ClockService,
    private readonly settings: SettingsService,
    private readonly licenses: LicensesService,
  ) {}

  private get db() {
    return this.prisma.client;
  }

  // ---- read ------------------------------------------------------------------------------------------------------------

  async list(licenseId: string, q: FlatQuery, principal: Principal): Promise<Page<ReturnType<typeof toSeatView>>> {
    await this.licenses.scoped(licenseId, principal);
    const scope = requireScope(principal, LicPerm.READ);
    const paging = parsePagination(q);
    const f = parseFilters(q as unknown as Record<string, unknown>, ['active', 'userId']);
    const and: Prisma.LicenseSeatWhereInput[] = [{ licenseId }, seatScopeWhere(scope, principal.userId)];
    const active = f.active?.[0];
    if (active !== undefined) {
      if (active !== 'true' && active !== 'false') throw new ApiError('INVALID_FILTER', 'filter[active] must be true or false', { field: 'filter[active]' });
      and.push({ revokedAt: active === 'true' ? null : { not: null } });
    }
    if (f.userId) and.push({ userId: { in: f.userId } });
    if (q.q) and.push({ OR: [{ user: { is: { name: { contains: q.q.trim(), mode: 'insensitive' } } } }, { department: { is: { name: { contains: q.q.trim(), mode: 'insensitive' } } } }] });
    const where = { AND: and };
    const [total, rows] = await Promise.all([
      this.db.licenseSeat.count({ where }),
      this.db.licenseSeat.findMany({
        where,
        include: SEAT_INCLUDE,
        orderBy: [{ revokedAt: { sort: 'asc', nulls: 'first' } }, { assignedAt: 'asc' }, { id: 'asc' }],
        skip: paging.skip,
        take: paging.take,
      }),
    ]);
    const now = this.clock.now();
    return toPage(
      rows.map((r) => toSeatView(r, now)),
      total,
      paging,
    );
  }

  /** The seat row inside the caller's scope (OWN and TEAM see seats of their own people only), else 404. */
  async scoped(seatId: string, principal: Principal): Promise<SeatRow> {
    const scope = requireScope(principal, LicPerm.READ);
    const row = await this.db.licenseSeat.findFirst({ where: { AND: [{ id: seatId }, seatScopeWhere(scope, principal.userId)] }, include: SEAT_INCLUDE });
    if (!row) throw ApiError.notFound('License seat');
    return row;
  }

  async load(seatId: string): Promise<SeatRow> {
    const row = await this.db.licenseSeat.findUnique({ where: { id: seatId }, include: SEAT_INCLUDE });
    if (!row) throw ApiError.notFound('License seat');
    return row;
  }

  async view(seatId: string) {
    return toSeatView(await this.load(seatId), this.clock.now());
  }

  // ---- assign ----------------------------------------------------------------------------------------------------------

  /** HTTP entry: POST /licenses/{id}/seats. */
  async assignSeat(licenseId: string, body: AssignSeatBody, principal: Principal) {
    const seatId = await this.prisma.runInTx(
      async () =>
        (
          await this.assign({
            licenseId,
            userId: body.userId,
            departmentId: body.departmentId,
            requestId: body.requestId,
            note: body.note,
            accessGranted: body.accessGranted,
            performedById: principal.userId,
            source: 'api',
          })
        ).seatId,
    );
    return this.view(seatId);
  }

  /**
   * Gives one seat to a person or a team (FR-LIC-004 to 007, 010). Row lock on the license, then the checks, then the insert
   * and the counter, all in the caller's transaction. 409 NO_FREE_SEAT offers a purchase request (FR-LIC-005).
   */
  async assign(i: AssignInput): Promise<{ seatId: string }> {
    return this.prisma.runInTx(async () => {
      const lic = await this.licenses.lock(i.licenseId);
      const denied = (code: 'NO_FREE_SEAT' | 'CONFLICT', message: string, details: Record<string, unknown>) =>
        new ApiError(code, message, details).withDenied({
          action: AuditAction.LICENSE_SEAT_ASSIGN,
          entityType: 'software_license',
          entityId: i.licenseId,
          input: { userId: i.userId ?? null, departmentId: i.departmentId ?? null },
        });
      if (!!i.userId === !!i.departmentId) throw ApiError.validation([{ field: i.userId ? 'departmentId' : 'userId', message: 'give a person or a team, not both and not neither' }]);
      if (lic.archivedAt) throw ApiError.conflict(`${lic.name} is archived and has no seats to give`, { licenseId: lic.id });
      if (effectiveStatus(lic, this.licenses.today()) === 'EXPIRED') {
        throw ApiError.conflict(`${lic.name} is expired: record a renewal before assigning seats (FR-LIC-026)`, { licenseId: lic.id, status: 'EXPIRED' });
      }
      if (i.userId) {
        const u = await this.db.user.findUnique({ where: { id: i.userId }, select: { status: true } });
        if (!u || u.status === 'INACTIVE') throw ApiError.validation([{ field: 'userId', message: 'user not found or inactive' }]);
      } else {
        if (lic.licenseType !== 'SERVER' && lic.licenseType !== 'PER_ACCOUNT') {
          throw ApiError.businessRule('BR-097', 'A seat goes to a team only for a SERVER or PER_ACCOUNT license', { field: 'departmentId', licenseType: lic.licenseType });
        }
        if (!(await this.db.department.findUnique({ where: { id: i.departmentId as string }, select: { id: true } })))
          throw ApiError.validation([{ field: 'departmentId', message: 'department not found' }]);
      }
      if (i.requestId && !(await this.db.request.findUnique({ where: { id: i.requestId }, select: { id: true } }))) throw ApiError.validation([{ field: 'requestId', message: 'request not found' }]);
      const held = await this.db.licenseSeat.findFirst({
        where: { licenseId: i.licenseId, revokedAt: null, ...(i.userId ? { userId: i.userId } : { departmentId: i.departmentId }) },
        select: { id: true },
      });
      if (held) throw denied('CONFLICT', i.userId ? `The user already holds a ${lic.name} seat` : `The team already holds a ${lic.name} seat`, { seatId: held.id, licenseId: i.licenseId });
      if (lic.seatsAssigned >= lic.seatsBought) {
        throw denied('NO_FREE_SEAT', `${lic.name} has no free seat (${lic.seatsAssigned} of ${lic.seatsBought} used)`, {
          licenseId: i.licenseId,
          seatsAssigned: lic.seatsAssigned,
          seatsBought: lic.seatsBought,
          purchaseRequest: { offer: true, path: `/purchase-requests/new?softwareLicenseId=${i.licenseId}` },
        });
      }
      const now = this.clock.now();
      const seat = await this.db.licenseSeat.create({
        data: {
          licenseId: i.licenseId,
          userId: i.userId ?? null,
          departmentId: i.departmentId ?? null,
          assignedById: i.performedById,
          assignedAt: now,
          accessGrantedAt: i.accessGranted ? now : null,
          requestId: i.requestId ?? null,
          note: i.note ?? null,
        },
        select: { id: true },
      });
      await this.db.softwareLicense.update({ where: { id: i.licenseId }, data: { seatsAssigned: { increment: 1 }, version: { increment: 1 } } });
      await this.audit.record({
        action: AuditAction.LICENSE_SEAT_ASSIGN,
        entityType: 'license_seat',
        entityId: seat.id,
        after: {
          licenseId: i.licenseId,
          product: lic.name,
          userId: i.userId ?? null,
          departmentId: i.departmentId ?? null,
          requestId: i.requestId ?? null,
          accessGrantedAt: i.accessGranted ? now.toISOString() : null,
          seatsAssigned: lic.seatsAssigned + 1,
          seatsBought: lic.seatsBought,
          ...(i.source ? { source: i.source } : {}),
        },
      });
      return { seatId: seat.id };
    });
  }

  // ---- revoke ----------------------------------------------------------------------------------------------------------

  /** HTTP entry: POST /license-seats/{id}/revoke. 409 CONFLICT when the seat is already revoked. */
  async revokeSeat(seatId: string, body: RevokeSeatBody, principal: Principal) {
    await this.prisma.runInTx(async () => {
      const seat = await this.db.licenseSeat.findUnique({ where: { id: seatId }, select: { licenseId: true, revokedAt: true } });
      if (!seat) throw ApiError.notFound('License seat');
      await this.licenses.lock(seat.licenseId);
      const r = await this.revokeRow(seatId, { byUserId: principal.userId, now: this.clock.now(), accessRemoved: body.accessRemoved });
      if (!r.changed) throw ApiError.conflict('The seat is already revoked', { seatId, licenseId: r.licenseId });
      await this.audit.record({
        action: AuditAction.LICENSE_SEAT_REVOKE,
        entityType: 'license_seat',
        entityId: seatId,
        reason: body.reason,
        before: { revokedAt: null },
        after: { revokedAt: r.revokedAt, licenseId: r.licenseId, userId: r.userId, departmentId: r.departmentId, accessRemovedAt: r.accessRemovedAt, seatsAssigned: r.seatsAssigned, source: 'api' },
      });
    });
    return this.view(seatId);
  }

  /**
   * Revokes a seat row without writing the audit row (the caller records it with its own reason): sets `revokedAt`,
   * `revokedById`, optionally the vendor-console tick, and frees the seat. Safe to repeat: a revoked seat is returned
   * with `changed` false (and the tick is added when asked for). Used by the HTTP route, by leaver and mover clearance and by requests.
   */
  async revokeRow(
    seatId: string,
    o: { byUserId: string; now: Date; accessRemoved?: boolean },
  ): Promise<{ licenseId: string; changed: boolean; revokedAt: string | null; userId: string | null; departmentId: string | null; accessRemovedAt: string | null; seatsAssigned: number }> {
    return this.prisma.runInTx(async () => {
      const s = await this.db.licenseSeat.findUnique({ where: { id: seatId } });
      if (!s) throw ApiError.notFound('License seat');
      const lic = await this.licenses.lock(s.licenseId);
      const cur = await this.db.licenseSeat.findUniqueOrThrow({ where: { id: seatId } });
      if (cur.revokedAt) {
        if (o.accessRemoved && !cur.accessRemovedAt) await this.db.licenseSeat.update({ where: { id: seatId }, data: { accessRemovedAt: o.now } });
        return {
          licenseId: cur.licenseId,
          changed: false,
          revokedAt: cur.revokedAt.toISOString(),
          userId: cur.userId,
          departmentId: cur.departmentId,
          accessRemovedAt: (cur.accessRemovedAt ?? (o.accessRemoved ? o.now : null))?.toISOString() ?? null,
          seatsAssigned: lic.seatsAssigned,
        };
      }
      const accessRemovedAt = o.accessRemoved ? (cur.accessRemovedAt ?? o.now) : cur.accessRemovedAt;
      await this.db.licenseSeat.update({ where: { id: seatId }, data: { revokedAt: o.now, revokedById: o.byUserId, accessRemovedAt } });
      const next = await this.db.softwareLicense.update({ where: { id: cur.licenseId }, data: { seatsAssigned: { decrement: 1 }, version: { increment: 1 } }, select: { seatsAssigned: true } });
      return {
        licenseId: cur.licenseId,
        changed: true,
        revokedAt: o.now.toISOString(),
        userId: cur.userId,
        departmentId: cur.departmentId,
        accessRemovedAt: accessRemovedAt?.toISOString() ?? null,
        seatsAssigned: next.seatsAssigned,
      };
    });
  }

  /** Revokes the open seat of a user (RETURN requests, FR-ASG-031). Null when the user holds none. Writes the audit row. */
  async revokeForUser(i: { licenseId: string; userId: string; performedById: string; reason: string }): Promise<{ seatId: string } | null> {
    return this.prisma.runInTx(async () => {
      await this.licenses.lock(i.licenseId);
      const seat = await this.db.licenseSeat.findFirst({ where: { licenseId: i.licenseId, userId: i.userId, revokedAt: null }, select: { id: true } });
      if (!seat) return null;
      const r = await this.revokeRow(seat.id, { byUserId: i.performedById, now: this.clock.now() });
      await this.audit.record({
        action: AuditAction.LICENSE_SEAT_REVOKE,
        entityType: 'license_seat',
        entityId: seat.id,
        reason: i.reason.length >= 10 ? i.reason : `Return request: ${i.reason}`,
        before: { revokedAt: null },
        after: { revokedAt: r.revokedAt, licenseId: i.licenseId, userId: i.userId, seatsAssigned: r.seatsAssigned, source: 'request' },
      });
      return { seatId: seat.id };
    });
  }

  // ---- vendor console ticks ---------------------------------------------------------------------------------------------

  /** POST /license-seats/{id}/confirm-access: IT ticks "granted in vendor console" (FR-LIC-007) or "removed" (FR-LIC-008). */
  async confirmAccess(seatId: string, action: 'GRANTED' | 'REVOKED', principal: Principal) {
    await this.prisma.runInTx(async () => {
      const s = await this.db.licenseSeat.findUnique({ where: { id: seatId } });
      if (!s) throw ApiError.notFound('License seat');
      await this.licenses.lock(s.licenseId);
      const cur = await this.db.licenseSeat.findUniqueOrThrow({ where: { id: seatId } });
      const now = this.clock.now();
      if (action === 'GRANTED') {
        if (cur.revokedAt) throw new ApiError('INVALID_TRANSITION', 'A revoked seat cannot be confirmed as granted', { from: 'REVOKED', to: 'GRANTED', allowed: ['REVOKED'] });
        if (cur.accessGrantedAt) return;
        await this.db.licenseSeat.update({ where: { id: seatId }, data: { accessGrantedAt: now } });
        await this.audit.record({
          action: AuditAction.LICENSE_SEAT_ASSIGN,
          entityType: 'license_seat',
          entityId: seatId,
          before: { accessGrantedAt: null },
          after: { accessGrantedAt: now.toISOString(), confirmedAction: 'GRANTED', licenseId: cur.licenseId, confirmedById: principal.userId },
        });
      } else {
        if (!cur.revokedAt) throw new ApiError('INVALID_TRANSITION', 'Revoke the seat before confirming that access was removed', { from: 'ASSIGNED', to: 'REVOKED', allowed: ['ASSIGNED'] });
        if (cur.accessRemovedAt) return;
        await this.db.licenseSeat.update({ where: { id: seatId }, data: { accessRemovedAt: now } });
        await this.audit.record({
          action: AuditAction.LICENSE_SEAT_REVOKE,
          entityType: 'license_seat',
          entityId: seatId,
          reason: 'Access removed in the vendor console',
          before: { accessRemovedAt: null },
          after: { accessRemovedAt: now.toISOString(), confirmedAction: 'REVOKED', licenseId: cur.licenseId, confirmedById: principal.userId },
        });
      }
    });
    return this.view(seatId);
  }

  // ---- last used --------------------------------------------------------------------------------------------------------

  private usageStamp(day: string): Date {
    return new Date(`${day}T0${USAGE_HOUR_UTC}:00:00.000Z`);
  }

  private checkDay(day: string, field = 'lastUsedAt'): void {
    const errs: { field: string; message: string }[] = [];
    if (!DATE_RE.test(day) || Number.isNaN(Date.parse(day))) errs.push({ field, message: 'give a date as YYYY-MM-DD' });
    else if (this.usageStamp(day).getTime() > this.clock.now().getTime() + DAY) errs.push({ field, message: 'the last used date cannot be in the future' });
    if (errs.length) throw ApiError.validation(errs);
  }

  /** PATCH /license-seats/{id}: IT sets when the seat was last used (FR-LIC-023). */
  async setLastUsed(seatId: string, day: string, principal: Principal) {
    this.checkDay(day);
    await this.prisma.runInTx(async () => {
      const s = await this.db.licenseSeat.findUnique({ where: { id: seatId }, select: { licenseId: true } });
      if (!s) throw ApiError.notFound('License seat');
      await this.licenses.lock(s.licenseId);
      await this.applyLastUsed(seatId, day, 'MANUAL', principal.userId);
    });
    return this.view(seatId);
  }

  private async applyLastUsed(seatId: string, day: string, source: 'MANUAL' | 'CSV', byId: string): Promise<boolean> {
    const cur = await this.db.licenseSeat.findUniqueOrThrow({ where: { id: seatId } });
    if (cur.revokedAt) throw ApiError.conflict('The seat is revoked', { seatId });
    const stamp = this.usageStamp(day);
    if (cur.lastUsedAt && cur.lastUsedAt.getTime() === stamp.getTime() && cur.lastUsedSource === source) return false;
    await this.db.licenseSeat.update({ where: { id: seatId }, data: { lastUsedAt: stamp, lastUsedSource: source } });
    await this.audit.record({
      action: AuditAction.LICENSE_SEAT_LASTUSED,
      entityType: 'license_seat',
      entityId: seatId,
      before: { lastUsedAt: cur.lastUsedAt?.toISOString() ?? null },
      after: { lastUsedAt: stamp.toISOString(), source, licenseId: cur.licenseId, setById: byId },
    });
    return true;
  }

  /**
   * POST /licenses/{id}/usage-import: CSV `email,lastUsedAt` (FR-LIC-023). A dry run only reports; the real run updates every
   * matched seat that gets a later date in one transaction. Emails that hold no open seat are listed as unmatched.
   */
  async importUsage(licenseId: string, file: { buffer: Buffer; size: number } | undefined, dryRun: boolean, principal: Principal): Promise<UsageImportResult> {
    if (!file) throw ApiError.validation([{ field: 'file', message: 'attach a CSV file with the columns email,lastUsedAt' }]);
    if (file.size > MAX_CSV_BYTES) throw new ApiError('FILE_TOO_LARGE', 'The file is larger than 10 MB');
    let table: string[][];
    try {
      table = parseCsv(file.buffer.toString('utf8'));
    } catch (e) {
      if (e instanceof CsvParseError) throw ApiError.validation([{ field: 'file', message: e.message }]);
      throw e;
    }
    const header = (table.shift() ?? []).map((h) => h.trim().toLowerCase());
    const ci = header.indexOf('email');
    const di = header.findIndex((h) => h === 'lastusedat' || h === 'last_used_at' || h === 'last used');
    if (ci < 0 || di < 0) throw ApiError.validation([{ field: 'file', message: 'the first row must name the columns email and lastUsedAt' }]);
    const max = await this.settings.get<number>('import.maxRows');
    if (table.length > max) throw new ApiError('FILE_TOO_LARGE', `The file has more than ${max} rows`, { maxRows: max });
    const run = async (): Promise<UsageImportResult> => {
      const lic = await this.licenses.lock(licenseId);
      if (lic.archivedAt) throw ApiError.conflict('The license is archived');
      const result: UsageImportResult = { dryRun, rows: table.length, matched: 0, updated: 0, unchanged: 0, unmatched: [], invalid: [], applied: false };
      const seats = await this.db.licenseSeat.findMany({ where: { licenseId, revokedAt: null, userId: { not: null } }, select: { id: true, lastUsedAt: true, user: { select: { email: true } } } });
      const byEmail = new Map(seats.map((s) => [s.user?.email.toLowerCase() as string, s]));
      const seen = new Set<string>();
      for (const [idx, cells] of table.entries()) {
        const row = idx + 2;
        const email = (cells[ci] ?? '').trim().toLowerCase();
        const day = (cells[di] ?? '').trim().slice(0, 10);
        if (!email) {
          result.invalid.push({ row, message: 'email is empty' });
          continue;
        }
        if (!DATE_RE.test(day) || Number.isNaN(Date.parse(day))) {
          result.invalid.push({ row, message: `"${(cells[di] ?? '').trim()}" is not a date (YYYY-MM-DD)` });
          continue;
        }
        if (this.usageStamp(day).getTime() > this.clock.now().getTime() + DAY) {
          result.invalid.push({ row, message: 'the date is in the future' });
          continue;
        }
        if (seen.has(email)) {
          result.invalid.push({ row, message: `${email} appears twice` });
          continue;
        }
        seen.add(email);
        const seat = byEmail.get(email);
        if (!seat) {
          result.unmatched.push({ row, email, reason: 'no open seat of this license for this email' });
          continue;
        }
        result.matched += 1;
        const stamp = this.usageStamp(day);
        if (seat.lastUsedAt && seat.lastUsedAt.getTime() >= stamp.getTime()) {
          result.unchanged += 1;
          continue;
        }
        result.updated += 1;
        if (!dryRun) await this.applyLastUsed(seat.id, day, 'CSV', principal.userId);
      }
      result.applied = !dryRun && result.invalid.length === 0;
      if (!dryRun && result.invalid.length > 0)
        throw ApiError.validation(
          result.invalid.map((r) => ({ field: `row ${r.row}`, message: r.message })),
          'The file has rows with errors; nothing was saved',
        );
      return result;
    };
    return dryRun ? run() : this.prisma.runInTx(run, { timeoutMs: 60_000 });
  }
}
