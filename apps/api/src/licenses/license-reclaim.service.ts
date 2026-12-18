import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditAction } from '../audit/audit-actions';
import { AuditService } from '../audit/audit.service';
import { ApiError } from '../common/api-error';
import { ClockService } from '../common/clock.service';
import { Page, parseFilters, parsePagination, toPage } from '../common/pagination';
import type { Principal } from '../common/permissions';
import { FlatQuery } from '../assets/flat-query';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { LicenseNotice, LicenseNotifier } from './license-notifier';
import { canSeeLicenseCost } from './license-permissions';
import { daysUnused, licenseCost, noticeStatus, usageDate } from './license-math';
import { SEAT_INCLUDE, SeatRow, toSeatView } from './license-seat-view';
import { LicensesService } from './licenses.service';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY = 86_400_000;
export const RECLAIM_TASK_REASON = 'reclaimed, unused';

export interface ReclaimCandidate {
  seatId: string;
  licenseId: string;
  product: string;
  userId: string | null;
  name: string;
  employeeCode: string | null;
  holderStatus: string | null;
  reason: 'INACTIVE_HOLDER' | 'UNUSED';
  lastUsedAt: string | null;
  usageDate: string;
  daysUnused: number;
  costPerSeat?: string;
  currency: string;
  costPerSeatPkr?: string;
  noticeStatus: string;
  noticeAt: string | null;
  repliedAt: string | null;
  reply: string | null;
  taskAt: string | null;
}

/**
 * Seat reclaim (FR-LIC-024, FR-LIC-025, 4.5.9): the candidate list, the notice to the holder and the line manager, the
 * "I still need it" reply, and the revoke task the daily job opens for IT when a notice goes unanswered. The seat is
 * freed only by a normal revoke.
 */
@Injectable()
export class LicenseReclaimService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly clock: ClockService,
    private readonly settings: SettingsService,
    private readonly notifier: LicenseNotifier,
    private readonly licenses: LicensesService,
  ) {}

  private get db() {
    return this.prisma.client;
  }

  async cutoff(days?: number): Promise<{ days: number; cutoff: Date }> {
    const d = days ?? (await this.settings.get<number>('license.reclaimDays'));
    return { days: d, cutoff: new Date(this.clock.now().getTime() - d * DAY) };
  }

  /** `GET /licenses/reclaim-candidates` and `GET /reports/seat-reclaim-candidates` (R34). Oldest usage first. */
  async candidates(q: FlatQuery, principal: Principal): Promise<Page<ReclaimCandidate>> {
    const paging = parsePagination(q);
    const f = parseFilters(q as unknown as Record<string, unknown>, ['licenseId', 'days', 'noticeStatus']);
    let days: number | undefined;
    if (f.days) {
      days = Number(f.days[0]);
      if (!Number.isInteger(days) || days < 1 || days > 3650) throw new ApiError('INVALID_FILTER', 'filter[days] must be 1 to 3650', { field: 'filter[days]' });
    }
    if (f.licenseId?.some((x) => !UUID_RE.test(x))) throw new ApiError('INVALID_FILTER', 'filter[licenseId] needs ids', { field: 'filter[licenseId]' });
    const { cutoff } = await this.cutoff(days);
    const lic = f.licenseId?.length ? Prisma.sql`AND s.license_id = ANY(${f.licenseId}::uuid[])` : Prisma.empty;
    const search = q.q
      ? Prisma.sql`AND (u.name ILIKE ${'%' + q.q.trim().replace(/[\\%_]/g, (c) => `\\${c}`) + '%'} OR l.name ILIKE ${'%' + q.q.trim().replace(/[\\%_]/g, (c) => `\\${c}`) + '%'})`
      : Prisma.empty;
    const base = Prisma.sql`
      FROM license_seats s
      JOIN software_licenses l ON l.id = s.license_id AND l.archived_at IS NULL
      LEFT JOIN users u ON u.id = s.user_id
     WHERE s.revoked_at IS NULL
       AND (u.status = 'INACTIVE' OR COALESCE(s.last_used_at, s.assigned_at) < ${cutoff})
       ${lic} ${search}`;
    const [count, ids] = await Promise.all([
      this.db.$queryRaw<{ n: bigint }[]>`SELECT count(*)::bigint AS n ${base}`,
      this.db.$queryRaw<{ id: string }[]>`SELECT s.id::text AS id ${base} ORDER BY COALESCE(s.last_used_at, s.assigned_at) ASC, s.id ASC LIMIT ${paging.take} OFFSET ${paging.skip}`,
    ]);
    const rows = await this.db.licenseSeat.findMany({ where: { id: { in: ids.map((r) => r.id) } }, include: { ...SEAT_INCLUDE, license: true } });
    const order = new Map(ids.map((r, i) => [r.id, i]));
    rows.sort((a, b) => (order.get(a.id) as number) - (order.get(b.id) as number));
    const now = this.clock.now();
    const cost = canSeeLicenseCost(principal);
    const items = rows.map((s) => {
      const c = licenseCost({
        licenseType: s.license.licenseType,
        billingCycle: s.license.billingCycle,
        seatsBought: s.license.seatsBought,
        costPerSeat: s.license.costPerSeat.toString(),
        currency: s.license.currency,
        exchangeRateToPkr: s.license.exchangeRateToPkr.toString(),
      });
      const per = Number(c.monthlySeatCost);
      const rate = s.license.currency === 'PKR' ? 1 : Number(s.license.exchangeRateToPkr);
      return {
        seatId: s.id,
        licenseId: s.licenseId,
        product: s.license.name,
        userId: s.userId,
        name: s.user?.name ?? s.department?.name ?? '',
        employeeCode: s.user?.employeeCode ?? null,
        holderStatus: s.user?.status ?? null,
        reason: (s.user?.status === 'INACTIVE' ? 'INACTIVE_HOLDER' : 'UNUSED') as ReclaimCandidate['reason'],
        lastUsedAt: s.lastUsedAt?.toISOString() ?? null,
        usageDate: usageDate(s).toISOString(),
        daysUnused: daysUnused(s, now),
        currency: s.license.currency,
        ...(cost ? { costPerSeat: s.license.costPerSeat.toFixed(2), costPerSeatPkr: (per * rate).toFixed(2) } : {}),
        noticeStatus: noticeStatus(s),
        noticeAt: s.reclaimNoticeAt?.toISOString() ?? null,
        repliedAt: s.reclaimRepliedAt?.toISOString() ?? null,
        reply: s.reclaimReply,
        taskAt: s.reclaimTaskAt?.toISOString() ?? null,
      };
    });
    const wanted = f.noticeStatus;
    const out = wanted ? items.filter((i) => wanted.includes(i.noticeStatus)) : items;
    return toPage(out, wanted ? out.length : Number(count[0].n), paging);
  }

  /** People who hear about a seat: the holder and the line manager, or the head of the team that holds it. */
  private async audience(seat: SeatRow): Promise<string[]> {
    const ids = new Set<string>();
    if (seat.user) {
      if (seat.user.status !== 'INACTIVE') ids.add(seat.user.id);
      if (seat.user.managerId) ids.add(seat.user.managerId);
    } else if (seat.departmentId) {
      const d = await this.db.department.findUnique({ where: { id: seat.departmentId }, select: { headId: true } });
      if (d?.headId) ids.add(d.headId);
    }
    if (ids.size === 0) for (const id of await this.licenses.holdersOf(['IT_ASSET_MANAGER'])) ids.add(id);
    return [...ids];
  }

  /** POST /license-seats/{id}/reclaim-notice (FR-LIC-025). 409 CONFLICT while a notice is open. */
  async sendNotice(seatId: string, note: string | undefined, principal: Principal) {
    await this.prisma.runInTx(() => this.notice(seatId, note ?? null, principal.userId));
    return toSeatView(await this.loadSeat(seatId), this.clock.now());
  }

  /** Several notices in one call, each in its own result (a refused seat does not stop the others). */
  async sendNotices(seatIds: string[], note: string | undefined, principal: Principal) {
    if (seatIds.length === 0 || seatIds.length > 200) throw ApiError.validation([{ field: 'seatIds', message: 'select 1 to 200 seats' }]);
    const results: { seatId: string; ok: boolean; code?: string; message?: string }[] = [];
    for (const id of [...new Set(seatIds)]) {
      try {
        await this.prisma.runInTx(() => this.notice(id, note ?? null, principal.userId));
        results.push({ seatId: id, ok: true });
      } catch (e) {
        if (e instanceof ApiError) results.push({ seatId: id, ok: false, code: e.code, message: e.message });
        else throw e;
      }
    }
    return { sent: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok).length, results };
  }

  private async loadSeat(seatId: string): Promise<SeatRow> {
    const s = await this.db.licenseSeat.findUnique({ where: { id: seatId }, include: SEAT_INCLUDE });
    if (!s) throw ApiError.notFound('License seat');
    return s;
  }

  private async notice(seatId: string, note: string | null, byId: string): Promise<void> {
    const found = await this.loadSeat(seatId);
    await this.licenses.lock(found.licenseId);
    const seat = await this.loadSeat(seatId);
    if (seat.revokedAt) throw ApiError.conflict('The seat is already revoked', { seatId });
    const { days, cutoff } = await this.cutoff();
    const idle = usageDate(seat) < cutoff;
    if (!idle && seat.user?.status !== 'INACTIVE') throw ApiError.businessRule('FR-LIC-025', `The seat was used within the last ${days} days, so it is not a reclaim candidate`, { seatId, days });
    const state = noticeStatus(seat);
    if (state === 'NOTICE_OPEN' || state === 'TASK_OPEN') throw ApiError.conflict('A reclaim notice is already open for this seat', { seatId, noticeStatus: state });
    const now = this.clock.now();
    const noticeDays = await this.settings.get<number>('license.reclaimNoticeDays');
    await this.db.licenseSeat.update({ where: { id: seatId }, data: { reclaimNoticeAt: now, reclaimTaskAt: null, reclaimReply: null } });
    const who = seat.user?.name ?? seat.department?.name ?? 'the team';
    const unused = daysUnused(seat, now);
    const recipients = await this.audience(seat);
    const key = `SEAT_RECLAIM_NOTICE:${seatId}:${now.toISOString()}`;
    await this.notifier.send(
      recipients.map((userId): LicenseNotice => ({
        userId,
        type: 'SEAT_RECLAIM_NOTICE',
        title: `${seat.license.name} seat not used`,
        message: `Your ${seat.license.name} seat was not used for ${unused} days${seat.user && userId !== seat.user.id ? ` (${who})` : ''}. Reply within ${noticeDays} days if you still need it.`,
        dedupeKey: key,
        link: `/licenses/${seat.licenseId}`,
        entityType: 'license_seat',
        entityId: seatId,
      })),
    );
    await this.audit.record({
      action: AuditAction.LICENSE_SEAT_RECLAIM_NOTICE,
      entityType: 'license_seat',
      entityId: seatId,
      before: { reclaimNoticeAt: seat.reclaimNoticeAt?.toISOString() ?? null },
      after: { reclaimNoticeAt: now.toISOString(), licenseId: seat.licenseId, holder: who, daysUnused: unused, noticeDays, notified: recipients, note, sentById: byId },
    });
  }

  /** POST /license-seats/{id}/reclaim-reply: the holder or the line manager says "I still need it" (FR-LIC-025). */
  async reply(seatId: string, note: string | undefined, principal: Principal) {
    await this.prisma.runInTx(async () => {
      const found = await this.loadSeat(seatId);
      const mayAnswer = (s: SeatRow) => s.userId === principal.userId || s.user?.managerId === principal.userId;
      let isHeadOfTeam = false;
      if (found.departmentId) isHeadOfTeam = (await this.db.department.findUnique({ where: { id: found.departmentId }, select: { headId: true } }))?.headId === principal.userId;
      if (!mayAnswer(found) && !isHeadOfTeam) throw ApiError.notFound('License seat');
      await this.licenses.lock(found.licenseId);
      const seat = await this.loadSeat(seatId);
      if (seat.revokedAt) throw ApiError.conflict('The seat is already revoked', { seatId });
      const state = noticeStatus(seat);
      if (state === 'NONE' || state === 'REPLIED') throw ApiError.conflict('There is no open reclaim notice for this seat', { seatId, noticeStatus: state });
      const noticeDays = await this.settings.get<number>('license.reclaimNoticeDays');
      const now = this.clock.now();
      if (state === 'TASK_OPEN' || now.getTime() > (seat.reclaimNoticeAt as Date).getTime() + noticeDays * DAY + DAY) {
        throw ApiError.conflict(`The ${noticeDays} days to answer the notice have passed; IT has a revoke task for this seat`, { seatId, noticeStatus: 'TASK_OPEN' });
      }
      await this.db.licenseSeat.update({
        where: { id: seatId },
        data: { reclaimRepliedAt: now, reclaimReply: (note?.trim() || 'I still need it').slice(0, 300), lastUsedAt: now, lastUsedSource: 'MANUAL' },
      });
      await this.audit.record({
        action: AuditAction.LICENSE_SEAT_RECLAIM_REPLY,
        entityType: 'license_seat',
        entityId: seatId,
        before: { reclaimRepliedAt: null, lastUsedAt: seat.lastUsedAt?.toISOString() ?? null },
        after: { reclaimRepliedAt: now.toISOString(), stillNeeded: true, note: note ?? null, lastUsedAt: now.toISOString(), licenseId: seat.licenseId, repliedById: principal.userId },
      });
    });
    return toSeatView(await this.loadSeat(seatId), this.clock.now());
  }

  /**
   * Job step of `license-reclaim` (5.4): notices past `license.reclaimNoticeDays` with no reply get a revoke task for IT
   * (`reclaimTaskAt` and one notification per IT person). Keyed by seat and notice date, so a second run adds nothing.
   */
  async openRevokeTasks(): Promise<{ checked: number; created: number; skipped: number }> {
    const noticeDays = await this.settings.get<number>('license.reclaimNoticeDays');
    const now = this.clock.now();
    const due = new Date(now.getTime() - noticeDays * DAY);
    const seats = await this.db.licenseSeat.findMany({
      where: { revokedAt: null, reclaimNoticeAt: { lte: due }, reclaimTaskAt: null, license: { archivedAt: null } },
      include: SEAT_INCLUDE,
      orderBy: { reclaimNoticeAt: 'asc' },
    });
    const it = await this.licenses.holdersOf(['IT_ASSET_MANAGER']);
    let created = 0;
    let skipped = 0;
    for (const seat of seats) {
      const noticeAt = seat.reclaimNoticeAt as Date;
      if (seat.reclaimRepliedAt && seat.reclaimRepliedAt >= noticeAt) {
        skipped += 1;
        continue;
      }
      await this.db.licenseSeat.update({ where: { id: seat.id }, data: { reclaimTaskAt: now } });
      const who = seat.user?.name ?? seat.department?.name ?? 'a team';
      await this.notifier.send(
        it.map((userId): LicenseNotice => ({
          userId,
          type: 'SEAT_RECLAIM_NOTICE',
          title: `Revoke ${seat.license.name} seat of ${who}`,
          message: `No reply to the reclaim notice sent ${noticeAt.toISOString().slice(0, 10)}. Revoke the ${seat.license.name} seat of ${who} (${RECLAIM_TASK_REASON}).`,
          dedupeKey: `SEAT_RECLAIM_NOTICE:task:${seat.id}:${noticeAt.toISOString()}`,
          link: '/licenses/reclaim',
          entityType: 'license_seat',
          entityId: seat.id,
        })),
      );
      await this.audit.record({
        action: AuditAction.LICENSE_SEAT_RECLAIM_NOTICE,
        entityType: 'license_seat',
        entityId: seat.id,
        before: { reclaimTaskAt: null },
        after: { reclaimTaskAt: now.toISOString(), task: 'REVOKE', reason: RECLAIM_TASK_REASON, noticeAt: noticeAt.toISOString(), licenseId: seat.licenseId, notified: it },
      });
      created += 1;
    }
    return { checked: seats.length, created, skipped };
  }

  /** Principal helper for tests and the seed: seats currently listed. */
  async countCandidates(days?: number): Promise<number> {
    const { cutoff } = await this.cutoff(days);
    return this.db.licenseSeat.count({
      where: { revokedAt: null, license: { archivedAt: null }, OR: [{ user: { is: { status: 'INACTIVE' } } }, { lastUsedAt: { lt: cutoff } }, { lastUsedAt: null, assignedAt: { lt: cutoff } }] },
    });
  }
}
