import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditAction } from '../audit/audit-actions';
import { AssetLifecycle } from '../assets/asset-lifecycle.service';
import { dateOnly } from '../assets/asset-view';
import { FlatQuery } from '../assets/flat-query';
import { ApiError } from '../common/api-error';
import { ClockService } from '../common/clock.service';
import { Page, parsePagination, toPage } from '../common/pagination';
import type { Principal } from '../common/permissions';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { LoanNotifier } from './loan-notifier';
import { LoanRulesService } from './loan-rules.service';
import { LIVE_LOAN_STATUSES, Occupancy, addWorkingDays, calendarDays, companyDay, holdExpiry, queuePosition } from './loan-math';
import { LoanPerm } from './loans-permissions';
import type { CancelReservationBody, CreateReservationBody } from './loans.dto';

const RESERVATION_INCLUDE = {
  user: { select: { id: true, name: true, employeeCode: true } },
  itemModel: { select: { id: true, name: true, manufacturer: true } },
  loansByReservation: { where: { status: 'RESERVED' }, select: { id: true, asset: { select: { id: true, tag: true } } } },
} satisfies Prisma.LoanReservationInclude;
type ReservationRow = Prisma.LoanReservationGetPayload<{ include: typeof RESERVATION_INCLUDE }>;

const FILTERS = ['itemModelId', 'status', 'userId'] as const;
const OPEN_STATUSES = ['WAITING', 'OFFERED'] as const;
const SYSTEM_PRINCIPAL = (userId: string): Pick<Principal, 'userId'> => ({ userId });

/**
 * The reservation queue per item model (FR-ASG-013 to 015, 048; BR-032 to BR-034): first come first served, an offered
 * asset is held for two working days as a RESERVED loan, an unclaimed hold expires and the next person is offered it.
 */
@Injectable()
export class LoanReservationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly life: AssetLifecycle,
    private readonly clock: ClockService,
    private readonly settings: SettingsService,
    private readonly notifier: LoanNotifier,
    private readonly rules: LoanRulesService,
  ) {}

  private get db() {
    return this.prisma.client;
  }

  private async view(r: ReservationRow) {
    const waiting = r.status === 'WAITING' ? await this.db.loanReservation.findMany({ where: { itemModelId: r.itemModelId, status: 'WAITING' }, select: { id: true, queuedAt: true } }) : [];
    const held = r.loansByReservation[0];
    return {
      id: r.id,
      user: r.user,
      itemModel: r.itemModel,
      status: r.status,
      queuedAt: r.queuedAt.toISOString(),
      neededFrom: dateOnly(r.neededFrom),
      neededUntil: dateOnly(r.neededUntil),
      expiresAt: r.expiresAt?.toISOString() ?? null,
      requestId: r.requestId,
      note: r.note,
      queuePosition: r.status === 'WAITING' ? queuePosition(waiting, r.id) : 0,
      loanId: held?.id ?? null,
      heldAsset: held ? { id: held.asset.id, tag: held.asset.tag } : null,
    };
  }

  private async load(id: string): Promise<ReservationRow> {
    const r = await this.db.loanReservation.findUnique({ where: { id }, include: RESERVATION_INCLUDE });
    if (!r) throw ApiError.notFound('Reservation');
    return r;
  }

  // ---- reads ---------------------------------------------------------------------------------------------------

  async list(q: FlatQuery, principal: Principal): Promise<Page<Awaited<ReturnType<LoanReservationsService['view']>>>> {
    const f = q.filter ?? {};
    for (const k of Object.keys(f)) if (!(FILTERS as readonly string[]).includes(k)) throw new ApiError('INVALID_FILTER', `Unknown filter ${k}`, { field: `filter[${k}]`, allowed: [...FILTERS] });
    const manages = principal.permissions.has(LoanPerm.MANAGE);
    const and: Prisma.LoanReservationWhereInput[] = [manages ? {} : { userId: principal.userId }];
    const str = (k: string) => (typeof f[k] === 'string' && f[k] !== '' ? (f[k] as string) : undefined);
    if (str('itemModelId')) and.push({ itemModelId: str('itemModelId') });
    if (str('userId')) and.push({ userId: str('userId') });
    const status = str('status');
    if (status) {
      const list = status.split(',');
      if (list.some((s) => !['WAITING', 'OFFERED', 'FULFILLED', 'CANCELLED', 'EXPIRED'].includes(s))) throw new ApiError('INVALID_FILTER', 'Unknown reservation status', { field: 'filter[status]' });
      and.push({ status: { in: list as never[] } });
    }
    const paging = parsePagination(q);
    const where = { AND: and };
    const [total, rows] = await Promise.all([
      this.db.loanReservation.count({ where }),
      this.db.loanReservation.findMany({ where, include: RESERVATION_INCLUDE, orderBy: [{ itemModelId: 'asc' }, { queuedAt: 'asc' }, { id: 'asc' }], skip: paging.skip, take: paging.take }),
    ]);
    return toPage(await Promise.all(rows.map((r) => this.view(r))), total, paging);
  }

  /** Per item model calendar (SCR-106, FR-ASG-048): free pool items per day, the loans and holds behind them, and the queue. */
  async calendarFor(itemModelId: string, fromQ?: string, toQ?: string) {
    const model = await this.db.itemModel.findUnique({ where: { id: itemModelId }, select: { id: true, name: true, category: { select: { isLoanPoolEligible: true } } } });
    if (!model) throw ApiError.notFound('Item model');
    const today = companyDay(this.clock.now());
    const date = (v: string | undefined, field: string, d: string): string => {
      if (v === undefined) return d;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(v))) throw ApiError.validation([{ field, message: 'must be a date (YYYY-MM-DD)' }]);
      return v;
    };
    const from = date(fromQ, 'from', today);
    const to = date(toQ, 'to', new Date(Date.parse(`${from}T00:00:00Z`) + 27 * 86_400_000).toISOString().slice(0, 10));
    if (to < from) throw ApiError.validation([{ field: 'to', message: 'must not be before from' }]);
    if (Date.parse(to) - Date.parse(from) > 90 * 86_400_000) throw ApiError.validation([{ field: 'to', message: 'the calendar covers at most 90 days' }]);
    const poolSize = await this.db.asset.count({ where: { itemModelId, isLoanPool: true, status: { in: ['IN_STOCK', 'ON_LOAN', 'IN_REPAIR'] } } });
    const cal = await this.rules.calendar();
    const period = await this.settings.get<number>('loan.periodWorkingDays');
    const loans = await this.db.loan.findMany({
      where: { asset: { itemModelId }, OR: [{ status: { in: [...LIVE_LOAN_STATUSES] } }, { status: 'LOST', lostConfirmedAt: null, asset: { lossReviewPending: true } }] },
      select: {
        id: true,
        status: true,
        loanedAt: true,
        dueAt: true,
        reservation: { select: { expiresAt: true } },
        asset: { select: { id: true, tag: true } },
        borrower: { select: { id: true, name: true } },
      },
      orderBy: { loanedAt: 'asc' },
    });
    const waiting = await this.db.loanReservation.findMany({ where: { itemModelId, status: 'WAITING' }, include: RESERVATION_INCLUDE, orderBy: [{ queuedAt: 'asc' }, { id: 'asc' }] });
    const spans: Occupancy[] = [];
    const loanRows = loans.map((l) => {
      const start = companyDay(l.loanedAt);
      const due = dateOnly(l.dueAt);
      let end: string;
      let kind: 'LOAN' | 'HOLD' = 'LOAN';
      if (l.status === 'RESERVED') {
        kind = 'HOLD';
        end = l.reservation?.expiresAt ? companyDay(l.reservation.expiresAt) : addWorkingDays(start, 2, cal);
      } else {
        end = !due || due < today || l.status === 'LOST' ? '9999-12-31' : due;
      }
      spans.push({ from: start, to: end, kind });
      return { id: l.id, kind, status: l.status, from: start, to: due ?? end, asset: l.asset, borrower: l.borrower };
    });
    for (const r of waiting) {
      if (!r.neededFrom) continue;
      const start = dateOnly(r.neededFrom) as string;
      spans.push({ from: start, to: dateOnly(r.neededUntil) ?? addWorkingDays(start, period, cal), kind: 'HOLD' });
    }
    return {
      itemModel: { id: model.id, name: model.name },
      poolEligible: model.category.isLoanPoolEligible,
      poolSize,
      from,
      to,
      days: calendarDays(from, to, poolSize, spans),
      loans: loanRows,
      queue: await Promise.all(waiting.map((r) => this.view(r))),
    };
  }

  // ---- create and cancel ---------------------------------------------------------------------------------------

  async create(dto: CreateReservationBody, principal: Principal) {
    const now = this.clock.now();
    const today = companyDay(now);
    const manages = principal.permissions.has(LoanPerm.MANAGE);
    const userId = dto.userId ?? principal.userId;
    if (userId !== principal.userId && !manages) throw ApiError.forbidden('Only IT can queue for someone else', { required: [LoanPerm.MANAGE] });
    if (dto.neededFrom && dto.neededFrom < today) throw ApiError.validation([{ field: 'neededFrom', message: 'cannot be before today' }]);
    if (dto.neededUntil && dto.neededFrom && dto.neededUntil < dto.neededFrom) throw ApiError.validation([{ field: 'neededUntil', message: 'cannot be before neededFrom' }]);
    if (dto.neededUntil && !dto.neededFrom) throw ApiError.validation([{ field: 'neededFrom', message: 'is required with neededUntil' }]);
    const id = await this.prisma.runInTx(async () => {
      const model = await this.db.itemModel.findUnique({ where: { id: dto.itemModelId }, select: { id: true, name: true } });
      if (!model) throw ApiError.validation([{ field: 'itemModelId', message: 'item model not found' }]);
      const pooled = await this.db.asset.count({ where: { itemModelId: model.id, isLoanPool: true, status: { in: ['IN_STOCK', 'ON_LOAN', 'IN_REPAIR'] } } });
      if (pooled === 0) throw ApiError.businessRule('BR-029', `${model.name} has no shared pool assets to reserve`);
      const user = await this.db.user.findUnique({ where: { id: userId }, select: { id: true, name: true, status: true } });
      if (!user) throw ApiError.validation([{ field: 'userId', message: 'user not found' }]);
      if (user.status === 'INACTIVE') throw ApiError.conflict(`${user.name} is inactive and cannot reserve`, { userId });
      if (dto.requestId && !(await this.db.request.findUnique({ where: { id: dto.requestId }, select: { id: true } })))
        throw ApiError.validation([{ field: 'requestId', message: 'request not found' }]);
      await this.rules.assertNoOverdue(userId, today);
      const startsNow = !dto.neededFrom || dto.neededFrom <= today;
      if (startsNow) {
        const free = await this.freeAssets(model.id);
        const ahead = await this.db.loanReservation.count({ where: { itemModelId: model.id, status: 'WAITING' } });
        if (free.length > ahead) throw ApiError.conflict(`A ${model.name} is free now; ask IT to check it out instead of queuing`, { free: free.length, freeAssetIds: free.map((a) => a.id) });
      }
      const rows = await this.db.$queryRaw<{ id: string }[]>`
        INSERT INTO loan_reservations (user_id, item_model_id, status, queued_at, needed_from, needed_until, request_id, note, created_at, updated_at)
        VALUES (${userId}::uuid, ${model.id}::uuid, 'WAITING', ${now}, ${dto.neededFrom ?? null}::date, ${dto.neededUntil ?? null}::date, ${dto.requestId ?? null}::uuid, ${dto.note ?? null}, ${now}, ${now})
        ON CONFLICT (user_id, item_model_id) WHERE status = 'WAITING' DO NOTHING
        RETURNING id::text AS id`;
      if (rows.length === 0) {
        const dup = await this.db.loanReservation.findFirst({ where: { userId, itemModelId: model.id, status: 'WAITING' }, select: { id: true } });
        throw ApiError.conflict('You are already in the queue for this item model', { reservationId: dup?.id ?? null });
      }
      const rid = rows[0].id;
      await this.life.audit.record({
        action: AuditAction.LOAN_RESERVATION_CREATE,
        entityType: 'loan_reservation',
        entityId: rid,
        after: { userId, itemModelId: model.id, model: model.name, neededFrom: dto.neededFrom ?? null, neededUntil: dto.neededUntil ?? null, requestId: dto.requestId ?? null },
      });
      return rid;
    });
    return this.view(await this.load(id));
  }

  async cancel(id: string, dto: CancelReservationBody, principal: Principal): Promise<void> {
    await this.prisma.runInTx(async () => {
      const r = await this.load(id);
      const manages = principal.permissions.has(LoanPerm.MANAGE);
      if (r.userId !== principal.userId && !manages) throw ApiError.notFound('Reservation');
      await this.cancelOpen(r, { reason: dto.reason, principal, audit: true });
    });
  }

  /** Leaver departure (FR-ASG-046): cancels without a principal check; the caller writes `employee.reassign.reservation`. */
  async cancelSystem(id: string, o: { byUserId?: string; reason: string }): Promise<void> {
    await this.prisma.runInTx(async () => {
      const r = await this.load(id);
      if (!(OPEN_STATUSES as readonly string[]).includes(r.status)) return;
      await this.cancelOpen(r, { reason: o.reason, principal: SYSTEM_PRINCIPAL(o.byUserId ?? ''), audit: false });
    });
  }

  private async cancelOpen(r: ReservationRow, o: { reason?: string; principal: Pick<Principal, 'userId'>; audit: boolean }): Promise<void> {
    if (!(OPEN_STATUSES as readonly string[]).includes(r.status))
      throw new ApiError('INVALID_TRANSITION', `A ${r.status} reservation cannot be cancelled`, { from: r.status, allowed: [...OPEN_STATUSES] });
    const held = r.loansByReservation[0];
    await this.db.loanReservation.update({ where: { id: r.id }, data: { status: 'CANCELLED', expiresAt: r.status === 'OFFERED' ? r.expiresAt : null } });
    if (held) await this.db.loan.update({ where: { id: held.id }, data: { status: 'CANCELLED', note: `Hold cancelled${o.reason ? `: ${o.reason}` : ''}`.slice(0, 500) } });
    if (o.audit) {
      await this.life.audit.record({
        action: AuditAction.LOAN_RESERVATION_CANCEL,
        entityType: 'loan_reservation',
        entityId: r.id,
        reason: o.reason,
        before: { status: r.status, loanId: held?.id ?? null },
        after: { status: 'CANCELLED', cancelledBy: o.principal.userId, ownReservation: r.userId === o.principal.userId },
      });
    }
    if (held) await this.offerNext(r.itemModelId, null);
  }

  // ---- offering ------------------------------------------------------------------------------------------------

  /** Pool assets of a model that can be handed out now: in stock, no live loan or assignment, wiped, no pending disposal or loss. */
  async freeAssets(itemModelId: string) {
    const rows = await this.db.asset.findMany({
      where: {
        itemModelId,
        isLoanPool: true,
        status: 'IN_STOCK',
        disposalPending: false,
        lossReviewPending: false,
        loansByAsset: { none: { status: { in: [...LIVE_LOAN_STATUSES] } } },
        assignmentsByAsset: { none: { returnedAt: null } },
      },
      select: { id: true, tag: true, itemModel: { select: { category: { select: { requiresDataWipe: true } } } } },
      orderBy: { tag: 'asc' },
    });
    const out: { id: string; tag: string }[] = [];
    for (const a of rows) if (await this.rules.isWiped(a.id, a.itemModel.category.requiresDataWipe)) out.push({ id: a.id, tag: a.tag });
    return out;
  }

  /**
   * Offers every free pool asset of the model to the first waiting reservations (FR-ASG-014): the reservation becomes
   * OFFERED and a RESERVED loan holds the asset until `loan.holdWorkingDays` have passed. Runs inside the caller's
   * transaction (a return, a cancelled hold, the expiry job). Returns what was offered.
   */
  async offerNext(itemModelId: string, principal: Pick<Principal, 'userId'> | null): Promise<{ reservationId: string; loanId: string; userId: string; assetTag: string }[]> {
    const now = this.clock.now();
    const today = companyDay(now);
    const offered: { reservationId: string; loanId: string; userId: string; assetTag: string }[] = [];
    const free = await this.freeAssets(itemModelId);
    if (free.length === 0) return offered;
    const waiting = await this.db.loanReservation.findMany({
      where: { itemModelId, status: 'WAITING' },
      orderBy: [{ queuedAt: 'asc' }, { id: 'asc' }],
      select: { id: true, userId: true, requestId: true, neededFrom: true },
    });
    const holdDays = await this.settings.get<number>('loan.holdWorkingDays');
    const cal = await this.rules.calendar();
    for (const r of waiting) {
      if (free.length === 0) break;
      if (r.neededFrom && dateOnly(r.neededFrom)! > today) continue;
      if (!(await this.rules.canBorrow(r.userId, today))) continue;
      const pick = free[0];
      const asset = await this.life.lock(pick.id);
      const taken = await this.db.loan.findFirst({ where: { assetId: asset.id, status: { in: [...LIVE_LOAN_STATUSES] } }, select: { id: true } });
      if (taken || asset.status !== 'IN_STOCK') {
        free.shift();
        continue;
      }
      free.shift();
      const expiresAt = holdExpiry(now, holdDays, cal);
      const issuer = principal?.userId ?? this.life.actorId(null) ?? r.userId;
      const loan = await this.db.loan.create({
        data: { assetId: asset.id, borrowerId: r.userId, status: 'RESERVED', loanedAt: now, issuedById: issuer, reservationId: r.id, requestId: r.requestId, note: 'Held for the reservation queue' },
        select: { id: true },
      });
      await this.db.loanReservation.update({ where: { id: r.id }, data: { status: 'OFFERED', expiresAt } });
      await this.notifier.send([r.userId], {
        type: 'RESERVATION_AVAILABLE',
        title: 'A pool laptop is ready for you',
        message: `${asset.itemModel.name} (${asset.tag}) is held for you until ${companyDay(expiresAt)}. Collect it from IT before then.`,
        link: '/loans/reservations',
        entityType: 'loan_reservation',
        entityId: r.id,
        dedupeKey: `RESERVATION_AVAILABLE:${r.id}`,
      });
      await this.life.audit.record({
        action: AuditAction.LOAN_RESERVATION_OFFER,
        entityType: 'loan_reservation',
        entityId: r.id,
        before: { status: 'WAITING' },
        after: { status: 'OFFERED', loanId: loan.id, assetId: asset.id, tag: asset.tag, expiresAt: expiresAt.toISOString(), userId: r.userId },
      });
      offered.push({ reservationId: r.id, loanId: loan.id, userId: r.userId, assetTag: asset.tag });
    }
    return offered;
  }

  /**
   * `reservation-expiry` (5.4): holds not collected by their expiry are released: the reservation EXPIRED, the RESERVED
   * loan CANCELLED, and the next person in the queue is offered the asset (FR-ASG-015, BR-034). Idempotent by status.
   */
  async expireDue(): Promise<{ expired: number; offered: number }> {
    const now = this.clock.now();
    const due = await this.db.loanReservation.findMany({ where: { status: 'OFFERED', expiresAt: { lt: now } }, include: RESERVATION_INCLUDE, orderBy: [{ expiresAt: 'asc' }, { id: 'asc' }] });
    let expired = 0;
    let offered = 0;
    for (const r of due) {
      await this.prisma.runInTx(async () => {
        const cur = await this.load(r.id);
        if (cur.status !== 'OFFERED') return;
        const held = cur.loansByReservation[0];
        await this.db.loanReservation.update({ where: { id: cur.id }, data: { status: 'EXPIRED' } });
        if (held) await this.db.loan.update({ where: { id: held.id }, data: { status: 'CANCELLED', note: 'Hold expired: never collected' } });
        await this.notifier.send([cur.userId], {
          type: 'RESERVATION_AVAILABLE',
          title: 'Your reservation hold expired',
          message: `The ${cur.itemModel.name} held for you was not collected in time and went to the next person. Reserve again if you still need one.`,
          link: '/loans/reservations',
          entityType: 'loan_reservation',
          entityId: cur.id,
          dedupeKey: `RESERVATION_EXPIRED:${cur.id}`,
        });
        await this.life.audit.record({
          action: AuditAction.LOAN_RESERVATION_EXPIRE,
          entityType: 'loan_reservation',
          entityId: cur.id,
          before: { status: 'OFFERED', loanId: held?.id ?? null, expiresAt: cur.expiresAt?.toISOString() ?? null },
          after: { status: 'EXPIRED', loanStatus: held ? 'CANCELLED' : null },
        });
        expired += 1;
        offered += (await this.offerNext(cur.itemModelId, null)).length;
      });
    }
    return { expired, offered };
  }
}
