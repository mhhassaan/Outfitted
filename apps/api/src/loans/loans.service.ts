import { Injectable } from '@nestjs/common';
import { AssetCondition, Prisma } from '@prisma/client';
import { AuditAction } from '../audit/audit-actions';
import { AssetLifecycle } from '../assets/asset-lifecycle.service';
import { dateOnly } from '../assets/asset-view';
import { scopeFor, scopeWhere } from '../auth/scope';
import { ApiError } from '../common/api-error';
import { ClockService } from '../common/clock.service';
import { Page, parsePagination, toPage } from '../common/pagination';
import type { Principal } from '../common/permissions';
import { FlatQuery } from '../assets/flat-query';
import { PrismaService } from '../prisma/prisma.service';
import { DisposalsService } from '../disposals/disposals.service';
import { SettingsService } from '../settings/settings.service';
import { LoanNotifier } from './loan-notifier';
import { HELD_LOAN_STATUSES, LIVE_LOAN_STATUSES, addWorkingDays, companyDay, maxDueDate } from './loan-math';
import { LOAN_INCLUDE, LoanRow, toLoanView } from './loan-view';
import { DAMAGED_CONDITIONS, LoanPerm } from './loans-permissions';
import type { AcknowledgeLoanBody, CheckoutBody, ExtendBody, FulfilReservationBody, RecordLoanWipeBody, ResolveLostBody, ReturnLoanBody } from './loans.dto';
import { LoanReservationsService } from './loan-reservations.service';
import { LoanRulesService } from './loan-rules.service';

const FILTERS = ['status', 'borrowerId', 'itemModelId', 'assetId', 'overdue', 'lossReviewPending', 'stage'] as const;
const SORTS: Record<string, Prisma.LoanOrderByWithRelationInput[]> = {
  dueAt: [{ dueAt: 'asc' }, { id: 'asc' }],
  '-dueAt': [{ dueAt: 'desc' }, { id: 'asc' }],
  loanedAt: [{ loanedAt: 'asc' }, { id: 'asc' }],
  '-loanedAt': [{ loanedAt: 'desc' }, { id: 'asc' }],
};

/** Options for the internal callers (leaver clearance, jobs): the audit row is the caller's, or the wipe is recorded later. */
export interface InternalLoanOptions {
  /** The caller writes its own audit row (the clearance does). */
  skipAudit?: boolean;
  /** A returned device whose wipe is not known yet: the loan closes, the next checkout waits for the record (BR-043). */
  deferWipe?: boolean;
}

/**
 * Pool loans (SRS 3.5, 4.5.4, 7.3): checkout, collection of a held reservation, extension, check-in with condition and
 * wipe record, loss reporting and the loss review. Every write runs under the asset row lock, changes the asset
 * through AssetLifecycle and ends with its audit row.
 */
@Injectable()
export class LoansService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly life: AssetLifecycle,
    private readonly clock: ClockService,
    private readonly settings: SettingsService,
    private readonly notifier: LoanNotifier,
    private readonly reservations: LoanReservationsService,
    private readonly rules: LoanRulesService,
    private readonly disposals: DisposalsService,
  ) {}

  private get db() {
    return this.prisma.client;
  }

  private async load(id: string): Promise<LoanRow> {
    const l = await this.db.loan.findUnique({ where: { id }, include: LOAN_INCLUDE });
    if (!l) throw ApiError.notFound('Loan');
    return l;
  }

  private async view(l: LoanRow) {
    return toLoanView(l, { today: companyDay(this.clock.now()), cal: await this.rules.calendar() });
  }

  private actor(principal: Pick<Principal, 'userId'> | null | undefined): string {
    const id = this.life.actorId(principal);
    if (!id) throw ApiError.internal('A loan change needs an acting user');
    return id;
  }

  // ---- reads ---------------------------------------------------------------------------------------------------

  /** Row scope of GET /loans: loans.manage sees all, assets.read follows its own scope (OWN, TEAM, ALL), FR-AST-014. */
  private scopeFilter(principal: Principal): Prisma.LoanWhereInput {
    const scope = scopeFor(principal, LoanPerm.MANAGE) ?? scopeFor(principal, LoanPerm.READ);
    if (scope === null) throw ApiError.forbidden('Missing permission', { required: [LoanPerm.MANAGE, LoanPerm.READ] });
    return scopeWhere(scope, principal.userId, { ownerIdField: 'borrowerId', ownerRelation: 'borrower' }) as Prisma.LoanWhereInput;
  }

  async list(q: FlatQuery, principal: Principal): Promise<Page<ReturnType<typeof toLoanView>>> {
    const f = q.filter ?? {};
    for (const k of Object.keys(f)) if (!(FILTERS as readonly string[]).includes(k)) throw new ApiError('INVALID_FILTER', `Unknown filter ${k}`, { field: `filter[${k}]`, allowed: [...FILTERS] });
    const paging = parsePagination(q);
    const today = companyDay(this.clock.now());
    const and: Prisma.LoanWhereInput[] = [this.scopeFilter(principal)];
    const str = (k: string): string | undefined => (typeof f[k] === 'string' && f[k] !== '' ? (f[k] as string) : undefined);
    const uuid = (k: string): string | undefined => {
      const v = str(k);
      if (v && !/^[0-9a-f-]{36}$/i.test(v)) throw new ApiError('INVALID_FILTER', `${k} must be an id`, { field: `filter[${k}]` });
      return v;
    };
    const status = str('status');
    if (status) {
      const list = status.split(',');
      const known = ['RESERVED', 'ACTIVE', 'EXTENDED', 'RETURNED', 'OVERDUE', 'LOST', 'CANCELLED'];
      if (list.some((s) => !known.includes(s))) throw new ApiError('INVALID_FILTER', 'Unknown loan status', { field: 'filter[status]', allowed: known });
      and.push({ status: { in: list as never[] } });
    }
    if (uuid('borrowerId')) and.push({ borrowerId: uuid('borrowerId') });
    if (uuid('assetId')) and.push({ assetId: uuid('assetId') });
    if (uuid('itemModelId')) and.push({ asset: { itemModelId: uuid('itemModelId') } });
    if (str('overdue') === 'true')
      and.push({
        OR: [
          { status: 'OVERDUE' },
          { status: { in: ['ACTIVE', 'EXTENDED'] }, dueAt: { lt: new Date(`${today}T00:00:00Z`) } },
          { status: 'LOST', lostConfirmedAt: null, asset: { lossReviewPending: true } },
        ],
      });
    if (str('lossReviewPending') === 'true') and.push({ status: 'LOST', lostConfirmedAt: null, asset: { lossReviewPending: true } });
    if (str('stage') === 'LIVE') and.push({ status: { in: [...LIVE_LOAN_STATUSES] } });
    if (q.q) and.push({ OR: [{ asset: { tag: { contains: q.q, mode: 'insensitive' } } }, { borrower: { name: { contains: q.q, mode: 'insensitive' } } }] });
    // `sort=dueAt:asc` (the web list state) or `sort=-dueAt`
    const sortKey = q.sort ? (q.sort.includes(':') ? (q.sort.endsWith(':desc') ? `-${q.sort.split(':')[0]}` : q.sort.split(':')[0]) : q.sort) : undefined;
    const orderBy = sortKey ? SORTS[sortKey] : undefined;
    if (q.sort && !orderBy) throw new ApiError('INVALID_FILTER', `Cannot sort by ${q.sort}`, { field: 'sort', allowed: ['dueAt', 'loanedAt'] });
    const where = { AND: and };
    const [total, rows, cal] = await Promise.all([
      this.db.loan.count({ where }),
      this.db.loan.findMany({ where, include: LOAN_INCLUDE, orderBy: orderBy ?? [{ createdAt: 'desc' }, { id: 'asc' }], skip: paging.skip, take: paging.take }),
      this.rules.calendar(),
    ]);
    return toPage(
      rows.map((r) => toLoanView(r, { today, cal })),
      total,
      paging,
    );
  }

  async get(id: string, principal: Principal) {
    const row = await this.db.loan.findFirst({ where: { AND: [{ id }, this.scopeFilter(principal)] }, include: LOAN_INCLUDE });
    if (!row) throw ApiError.notFound('Loan');
    return this.view(row);
  }

  /** The pool at a glance (SCR-22): per item model, how many are free, held, out and queued, and the free assets. */
  async pool() {
    const assets = await this.db.asset.findMany({
      where: { isLoanPool: true, status: { in: ['IN_STOCK', 'ON_LOAN', 'IN_REPAIR'] } },
      select: {
        id: true,
        tag: true,
        status: true,
        condition: true,
        disposalPending: true,
        lossReviewPending: true,
        itemModelId: true,
        itemModel: { select: { id: true, name: true, manufacturer: true, category: { select: { name: true, requiresDataWipe: true } } } },
        loansByAsset: { where: { status: { in: [...LIVE_LOAN_STATUSES] } }, select: { id: true, status: true, borrower: { select: { name: true } } } },
      },
      orderBy: [{ tag: 'asc' }],
    });
    const waiting = await this.db.loanReservation.groupBy({ by: ['itemModelId'], where: { status: 'WAITING' }, _count: { _all: true } });
    const queued = new Map(waiting.map((w) => [w.itemModelId, w._count._all]));
    const models = new Map<
      string,
      {
        itemModelId: string;
        name: string;
        manufacturer: string | null;
        category: string;
        total: number;
        available: number;
        held: number;
        onLoan: number;
        inRepair: number;
        waiting: number;
        availableAssets: { id: string; tag: string; condition: string }[];
      }
    >();
    for (const a of assets) {
      const m = models.get(a.itemModelId) ?? {
        itemModelId: a.itemModelId,
        name: a.itemModel.name,
        manufacturer: a.itemModel.manufacturer,
        category: a.itemModel.category.name,
        total: 0,
        available: 0,
        held: 0,
        onLoan: 0,
        inRepair: 0,
        waiting: queued.get(a.itemModelId) ?? 0,
        availableAssets: [],
      };
      models.set(a.itemModelId, m);
      m.total += 1;
      const live = a.loansByAsset[0];
      if (a.status === 'IN_REPAIR') m.inRepair += 1;
      else if (a.status === 'ON_LOAN') m.onLoan += 1;
      else if (live?.status === 'RESERVED') m.held += 1;
      else if (!a.disposalPending && !a.lossReviewPending && (await this.rules.isWiped(a.id, a.itemModel.category.requiresDataWipe))) {
        // IT-04: a device whose last return has no wipe record cannot be checked out (BR-216), so it is not offered.
        m.available += 1;
        m.availableAssets.push({ id: a.id, tag: a.tag, condition: a.condition });
      }
    }
    return { models: [...models.values()].sort((a, b) => a.name.localeCompare(b.name)) };
  }

  // ---- shared checks -------------------------------------------------------------------------------------------

  private async resolveDue(requested: string | undefined, categoryId: string, todayYmd: string): Promise<string> {
    const period = await this.settings.get<number>('loan.periodWorkingDays', { categoryId });
    const cal = await this.rules.calendar();
    if (!requested) return addWorkingDays(todayYmd, period, cal);
    if (Number.isNaN(Date.parse(requested))) throw ApiError.validation([{ field: 'dueAt', message: 'not a valid date' }]);
    if (requested < todayYmd) throw ApiError.validation([{ field: 'dueAt', message: 'the due date cannot be before today' }]);
    const max = maxDueDate(todayYmd, period, cal);
    if (requested > max) throw ApiError.validation([{ field: 'dueAt', message: `the due date is at most twice the loan period (${max})` }]);
    return requested;
  }

  private denied(e: ApiError, assetId: string, input: Record<string, unknown>): ApiError {
    return e.withDenied({ action: 'loan.checkout', entityType: 'asset', entityId: assetId, input });
  }

  // ---- checkout and collection ---------------------------------------------------------------------------------

  /** Hands a pool asset to a borrower (FR-ASG-010). If the borrower holds a reservation hold on it, this collects it (4.5.4). */
  async checkout(dto: CheckoutBody, principal: Principal) {
    const input = { borrowerId: dto.borrowerId };
    const now = this.clock.now();
    const today = companyDay(now);
    const id = await this.prisma.runInTx(async () => {
      const asset = await this.life.lock(dto.assetId);
      await this.life.assertCategoryAllowed(principal, asset);
      if (!asset.isLoanPool) throw this.denied(ApiError.businessRule('BR-029', 'Only a shared pool asset can be loaned'), asset.id, input);
      const live = await this.db.loan.findFirst({ where: { assetId: asset.id, status: { in: [...LIVE_LOAN_STATUSES] } }, include: { borrower: { select: { id: true, name: true } } } });
      if (live && !(live.status === 'RESERVED' && live.borrowerId === dto.borrowerId)) {
        throw this.denied(
          ApiError.conflict(`The asset is already ${live.status === 'RESERVED' ? 'held for' : 'on loan to'} ${live.borrower.name}`, {
            holder: live.borrower.name,
            holderId: live.borrower.id,
            loanId: live.id,
            status: live.status,
          }),
          asset.id,
          input,
        );
      }
      if (asset.disposalPending) throw this.denied(new ApiError('DISPOSAL_PENDING', 'The asset has a pending disposal and cannot be loaned', { disposalId: asset.pendingDisposalId }), asset.id, input);
      if (asset.status !== 'IN_STOCK')
        throw this.denied(
          new ApiError('INVALID_TRANSITION', `Only an IN_STOCK asset can be loaned (it is ${asset.status})`, { from: asset.status, to: 'ON_LOAN', allowed: ['IN_STOCK'] }),
          asset.id,
          input,
        );
      const open = await this.db.assignment.findFirst({ where: { assetId: asset.id, returnedAt: null }, select: { id: true } });
      if (open) throw this.denied(ApiError.conflict('The asset has an open assignment and cannot be loaned', { assignmentId: open.id }), asset.id, input);
      const borrower = await this.db.user.findUnique({ where: { id: dto.borrowerId }, select: { id: true, name: true, status: true } });
      if (!borrower) throw ApiError.validation([{ field: 'borrowerId', message: 'user not found' }]);
      if (borrower.status === 'INACTIVE') throw this.denied(ApiError.conflict(`${borrower.name} is inactive and cannot borrow`, { userId: borrower.id, status: borrower.status }), asset.id, input);
      if (dto.requestId && !(await this.db.request.findUnique({ where: { id: dto.requestId }, select: { id: true } })))
        throw ApiError.validation([{ field: 'requestId', message: 'request not found' }]);
      await this.rules.assertNoOverdue(borrower.id, today);
      await this.rules.assertUnderLimit(borrower.id);
      await this.rules.assertWiped(asset.id, asset.itemModel.category.requiresDataWipe);
      const due = await this.resolveDue(dto.dueAt, asset.itemModel.categoryId, today);
      if (live) {
        await this.activate(live.id, { asset, dueYmd: due, conditionOut: dto.conditionOut, note: dto.note, principal, now, reservationFulfil: true });
        return live.id;
      }
      const created = await this.db.loan.create({
        data: {
          assetId: asset.id,
          borrowerId: borrower.id,
          status: 'ACTIVE',
          loanedAt: now,
          dueAt: new Date(`${due}T00:00:00Z`),
          conditionOut: dto.conditionOut,
          issuedById: this.actor(principal),
          requestId: dto.requestId ?? null,
          note: dto.note ?? null,
        },
        select: { id: true },
      });
      await this.afterActivation(created.id, { asset, borrowerId: borrower.id, dueYmd: due, conditionOut: dto.conditionOut, principal, now, note: dto.note, collected: false });
      return created.id;
    });
    return this.view(await this.load(id));
  }

  /** RESERVED to ACTIVE: the held loan gets its due date and condition and the reservation is FULFILLED. */
  private async activate(
    loanId: string,
    o: { asset: Awaited<ReturnType<AssetLifecycle['lock']>>; dueYmd: string; conditionOut: AssetCondition; note?: string; principal: Principal; now: Date; reservationFulfil: boolean },
  ): Promise<void> {
    const l = await this.db.loan.findUniqueOrThrow({ where: { id: loanId } });
    await this.db.loan.update({
      where: { id: loanId },
      data: { status: 'ACTIVE', loanedAt: o.now, dueAt: new Date(`${o.dueYmd}T00:00:00Z`), conditionOut: o.conditionOut, issuedById: this.actor(o.principal), note: o.note ?? l.note },
    });
    if (l.reservationId) {
      await this.db.loanReservation.update({ where: { id: l.reservationId }, data: { status: 'FULFILLED' } });
      await this.life.audit.record({
        action: AuditAction.LOAN_RESERVATION_FULFIL,
        entityType: 'loan_reservation',
        entityId: l.reservationId,
        before: { status: 'OFFERED' },
        after: { status: 'FULFILLED', loanId, assetId: o.asset.id, tag: o.asset.tag },
      });
    }
    await this.afterActivation(loanId, { asset: o.asset, borrowerId: l.borrowerId, dueYmd: o.dueYmd, conditionOut: o.conditionOut, principal: o.principal, now: o.now, note: o.note, collected: true });
  }

  /** Asset ON_LOAN, holder, history, notice and audit row: common to a direct checkout and a collection. */
  private async afterActivation(
    loanId: string,
    o: { asset: Awaited<ReturnType<AssetLifecycle['lock']>>; borrowerId: string; dueYmd: string; conditionOut: AssetCondition; principal: Principal; now: Date; note?: string; collected: boolean },
  ): Promise<void> {
    const { asset } = o;
    const actor = this.actor(o.principal);
    const data: Prisma.AssetUncheckedUpdateInput = { currentHolderId: o.borrowerId, condition: o.conditionOut };
    if (!asset.inServiceDate) data.inServiceDate = new Date(`${companyDay(o.now)}T00:00:00Z`);
    await this.life.setStatus(asset, 'ON_LOAN', { reason: o.note ?? (o.collected ? 'Reservation collected' : 'Loan checkout'), actorId: actor, data, refType: 'loan', refId: loanId });
    await this.life.history({ assetId: asset.id, eventType: 'HOLDER_CHANGE', fromHolderId: null, toHolderId: o.borrowerId, reason: o.note ?? 'Loan checkout', refType: 'loan', refId: loanId }, actor);
    if (o.conditionOut !== asset.condition)
      await this.life.history(
        { assetId: asset.id, eventType: 'CONDITION_CHANGE', fromCondition: asset.condition, toCondition: o.conditionOut, reason: 'Condition out', refType: 'loan', refId: loanId },
        actor,
      );
    await this.notifier.send([o.borrowerId], {
      type: 'ASSET_ASSIGNED',
      title: 'You have a pool laptop on loan',
      message: `${asset.tag} (${asset.itemModel.name}) is on loan to you until ${o.dueYmd}. Return it to IT on time.`,
      link: '/my/items?tab=loans',
      entityType: 'loan',
      entityId: loanId,
      dedupeKey: `LOAN_OUT:${loanId}`,
    });
    await this.life.audit.record({
      action: AuditAction.LOAN_CHECKOUT,
      entityType: 'loan',
      entityId: loanId,
      after: { assetId: asset.id, tag: asset.tag, borrowerId: o.borrowerId, dueAt: o.dueYmd, conditionOut: o.conditionOut, collected: o.collected },
    });
  }

  /** `POST /loan-reservations/{id}/fulfil`: collect the held asset, or hand a free asset to the first in the queue. */
  async fulfilReservation(reservationId: string, dto: FulfilReservationBody, principal: Principal) {
    const r = await this.db.loanReservation.findUnique({ where: { id: reservationId }, select: { id: true, status: true, userId: true, itemModelId: true, requestId: true } });
    if (!r) throw ApiError.notFound('Reservation');
    if (r.status !== 'OFFERED' && r.status !== 'WAITING')
      throw new ApiError('INVALID_TRANSITION', `A ${r.status} reservation cannot be fulfilled`, { from: r.status, allowed: ['OFFERED', 'WAITING'] });
    const asset = await this.db.asset.findUnique({ where: { id: dto.assetId }, select: { itemModelId: true, condition: true } });
    if (!asset) throw ApiError.validation([{ field: 'assetId', message: 'asset not found' }]);
    if (asset.itemModelId !== r.itemModelId) throw ApiError.conflict('The asset is not of the reserved item model', { itemModelId: r.itemModelId });
    if (r.status === 'WAITING') {
      const first = await this.db.loanReservation.findFirst({ where: { itemModelId: r.itemModelId, status: 'WAITING' }, orderBy: [{ queuedAt: 'asc' }, { id: 'asc' }], select: { id: true } });
      if (first && first.id !== r.id) throw ApiError.conflict('An earlier reservation for this item model is waiting first', { firstReservationId: first.id });
      const view = await this.checkout(
        { assetId: dto.assetId, borrowerId: r.userId, conditionOut: dto.conditionOut ?? this.conditionOutOf(asset.condition), note: dto.note, requestId: r.requestId ?? undefined },
        principal,
      );
      await this.prisma.runInTx(async () => {
        await this.db.loan.update({ where: { id: view.id }, data: { reservationId: r.id } });
        await this.db.loanReservation.update({ where: { id: r.id }, data: { status: 'FULFILLED' } });
        await this.life.audit.record({
          action: AuditAction.LOAN_RESERVATION_FULFIL,
          entityType: 'loan_reservation',
          entityId: r.id,
          before: { status: 'WAITING' },
          after: { status: 'FULFILLED', loanId: view.id, assetId: dto.assetId },
        });
      });
      return this.view(await this.load(view.id));
    }
    const held = await this.db.loan.findFirst({ where: { reservationId: r.id, status: 'RESERVED' }, select: { id: true, assetId: true } });
    if (!held) throw ApiError.conflict('The hold on this reservation has ended');
    if (held.assetId !== dto.assetId) throw ApiError.conflict('Another asset is held for this reservation', { heldAssetId: held.assetId });
    return this.checkout({ assetId: dto.assetId, borrowerId: r.userId, conditionOut: dto.conditionOut ?? this.conditionOutOf(asset.condition), note: dto.note }, principal);
  }

  private conditionOutOf(c: AssetCondition): AssetCondition {
    return c;
  }

  // ---- extend --------------------------------------------------------------------------------------------------

  async extend(id: string, dto: ExtendBody, principal: Principal) {
    const now = this.clock.now();
    const today = companyDay(now);
    await this.prisma.runInTx(async () => {
      const found = await this.load(id);
      const manages = principal.permissions.has(LoanPerm.MANAGE);
      if (!manages && found.borrowerId !== principal.userId) throw ApiError.notFound('Loan');
      await this.life.lock(found.assetId);
      const l = await this.load(id);
      if (l.status !== 'ACTIVE' && l.status !== 'EXTENDED')
        throw new ApiError('INVALID_TRANSITION', `A ${l.status} loan cannot be extended`, { from: l.status, to: 'EXTENDED', allowed: ['ACTIVE', 'EXTENDED'] });
      const due = dateOnly(l.dueAt) as string;
      if (due < today) throw ApiError.businessRule('BR-031', 'An overdue loan cannot be extended; return it', { dueAt: due });
      const max = await this.settings.get<number>('loan.maxExtensions');
      if (l.extensionCount >= max)
        throw ApiError.conflict(`The loan was already extended ${l.extensionCount} time${l.extensionCount === 1 ? '' : 's'} (the limit is ${max})`, { extensionCount: l.extensionCount, max });
      const waiting = await this.db.loanReservation.count({ where: { itemModelId: l.asset.itemModelId, status: 'WAITING' } });
      if (waiting > 0) throw ApiError.businessRule('BR-031', 'Someone is waiting for this item model, so the loan cannot be extended', { waiting });
      const days = await this.settings.get<number>('loan.extensionWorkingDays');
      const next = addWorkingDays(due, days, await this.rules.calendar());
      await this.db.loan.update({ where: { id }, data: { status: 'EXTENDED', extensionCount: { increment: 1 }, dueAt: new Date(`${next}T00:00:00Z`), extendedUntil: new Date(`${next}T00:00:00Z`) } });
      await this.life.audit.record({
        action: AuditAction.LOAN_EXTEND,
        entityType: 'loan',
        entityId: id,
        reason: dto.reason,
        before: { status: l.status, dueAt: due, extensionCount: l.extensionCount },
        after: { status: 'EXTENDED', dueAt: next, extensionCount: l.extensionCount + 1, tag: l.asset.tag },
      });
    });
    return this.view(await this.load(id));
  }

  // ---- acknowledge ---------------------------------------------------------------------------------------------

  /** `POST /loans/{id}/acknowledge` (BR-044): only the borrower, only while the loan is out. Repeating it changes nothing. */
  async acknowledge(id: string, dto: AcknowledgeLoanBody, principal: Principal) {
    const now = this.clock.now();
    await this.prisma.runInTx(async () => {
      const l = await this.load(id);
      if (l.borrowerId !== principal.userId) throw ApiError.notFound('Loan');
      if (!(HELD_LOAN_STATUSES as readonly string[]).includes(l.status)) throw ApiError.conflict(`A ${l.status} loan cannot be acknowledged`, { status: l.status });
      if (l.acknowledgedAt) return;
      await this.db.loan.update({ where: { id }, data: { acknowledgedAt: now, conditionSeen: dto.condition ?? null } });
      await this.db.notification.updateMany({ where: { type: 'ASSET_ASSIGNED', entityId: id, userId: principal.userId, dismissedAt: null }, data: { readAt: now, dismissedAt: now } });
      await this.life.audit.record({
        action: AuditAction.ASSET_UPDATE,
        entityType: 'loan',
        entityId: id,
        after: { acknowledgedAt: now.toISOString(), conditionSeen: dto.condition ?? null, conditionOut: l.conditionOut, tag: l.asset.tag, note: dto.note ?? null },
      });
    });
    return this.view(await this.load(id));
  }

  // ---- return --------------------------------------------------------------------------------------------------

  async returnLoan(id: string, dto: ReturnLoanBody, principal: Principal, opts: InternalLoanOptions = {}) {
    const lineStatus = dto.lineStatus ?? 'RETURNED';
    const note = dto.note?.trim() ?? '';
    const damaged = lineStatus === 'RETURNED_DAMAGED' || (DAMAGED_CONDITIONS as readonly string[]).includes(dto.conditionIn);
    const errs: { field: string; message: string }[] = [];
    if (dto.conditionIn === 'MISSING_PARTS' && note.length < 10) errs.push({ field: 'note', message: 'a note is required when parts are missing (BR-050)' });
    if (lineStatus === 'RETURNED_DAMAGED' && !(DAMAGED_CONDITIONS as readonly string[]).includes(dto.conditionIn))
      errs.push({ field: 'conditionIn', message: 'RETURNED_DAMAGED needs the condition DAMAGED or MISSING_PARTS' });
    if (errs.length) throw ApiError.validation(errs);
    const now = this.clock.now();
    const actor = this.actor(principal);
    const result = await this.prisma.runInTx(async () => {
      const found = await this.load(id);
      const asset = await this.life.lock(found.assetId);
      await this.life.assertCategoryAllowed(principal, asset);
      const l = await this.load(id);
      const lostPending = l.status === 'LOST' && !l.lostConfirmedAt && asset.lossReviewPending;
      if (!(HELD_LOAN_STATUSES as readonly string[]).includes(l.status) && !lostPending)
        throw new ApiError('INVALID_TRANSITION', `A ${l.status} loan cannot be checked in`, { from: l.status, to: 'RETURNED', allowed: ['ACTIVE', 'EXTENDED', 'OVERDUE'] });
      if (lostPending && note.length < 10) throw ApiError.validation([{ field: 'note', message: 'a note is required when a lost loan is found and checked in' }]);
      const category = asset.itemModel.category;
      let wipe: { method: ReturnLoanBody['dataWipeMethod'] | null; by: string | null; at: Date | null } = { method: null, by: null, at: null };
      if (dto.dataWipeMethod) {
        if (dto.dataWipeMethod === 'NOT_APPLICABLE' && category.requiresDataWipe)
          throw ApiError.businessRule('BR-216', 'NOT_APPLICABLE is allowed only for categories that hold no data', { category: category.name });
        const wipedAt = dto.wipedAt ? new Date(dto.wipedAt) : now;
        if (Number.isNaN(wipedAt.getTime())) throw ApiError.validation([{ field: 'wipedAt', message: 'not a valid date' }]);
        if (dto.wipedById && !(await this.db.user.findUnique({ where: { id: dto.wipedById }, select: { id: true } }))) throw ApiError.validation([{ field: 'wipedById', message: 'user not found' }]);
        wipe = { method: dto.dataWipeMethod, by: dto.wipedById ?? actor, at: wipedAt };
      } else if (category.requiresDataWipe && !damaged && !opts.deferWipe && !lostPending) {
        throw ApiError.businessRule('BR-216', 'A data wipe record (method, who and when) is required before this device can go back to the pool', { category: category.name, needsWipe: true });
      }
      await this.db.loan.update({
        where: { id },
        data: {
          status: 'RETURNED',
          returnedAt: now,
          conditionIn: dto.conditionIn,
          receivedById: actor,
          dataWipeMethod: wipe.method ?? null,
          wipedById: wipe.by,
          wipedAt: wipe.at,
          note: note ? [l.note, `Return (${lineStatus}): ${note}`].filter(Boolean).join('\n').slice(0, 2000) : l.note,
        },
      });
      const target = damaged ? ('IN_REPAIR' as const) : ('IN_STOCK' as const);
      const label = `Loan return ${lineStatus}${note ? `: ${note}` : ''}`;
      await this.life.setStatus(asset, target, { reason: label, actorId: actor, data: { currentHolderId: null, condition: dto.conditionIn, lossReviewPending: false }, refType: 'loan', refId: id });
      await this.life.history({ assetId: asset.id, eventType: 'HOLDER_CHANGE', fromHolderId: l.borrowerId, toHolderId: null, reason: label, refType: 'loan', refId: id }, actor);
      if (dto.conditionIn !== asset.condition)
        await this.life.history({ assetId: asset.id, eventType: 'CONDITION_CHANGE', fromCondition: asset.condition, toCondition: dto.conditionIn, reason: label, refType: 'loan', refId: id }, actor);
      let ticket: { id: string; number: number } | null = null;
      if (damaged) {
        ticket = await this.db.maintenanceTicket.create({
          data: {
            assetId: asset.id,
            type: 'CORRECTIVE',
            status: 'OPEN',
            priority: 'MEDIUM',
            title: `Damaged on return: ${asset.tag}`.slice(0, 150),
            issue: note || `Returned from loan in condition ${dto.conditionIn}`,
            reportedById: actor,
            assetStatusBefore: 'IN_STOCK',
            repairLoanId: l.id,
            currency: asset.currency,
            openedAt: now,
          },
          select: { id: true, number: true },
        });
        await this.life.audit.record({
          action: AuditAction.TICKET_CREATE,
          entityType: 'ticket',
          entityId: ticket.id,
          after: { number: ticket.number, assetId: asset.id, tag: asset.tag, source: 'loan-return', loanId: id, condition: dto.conditionIn },
        });
      }
      if (ticket) await this.offerRepairLoaner(l.id, l.borrowerId, asset.tag, ticket.id);
      await this.notifier.send([l.borrowerId], {
        type: 'ASSET_RETURNED',
        title: 'Return receipt',
        message: `${asset.tag} (${asset.itemModel.name}) was checked in on ${companyDay(now)} in condition ${dto.conditionIn}.`,
        link: '/my/items?tab=loans',
        entityType: 'loan',
        entityId: id,
        dedupeKey: `LOAN_RETURN:${id}`,
      });
      if (!opts.skipAudit) {
        await this.life.audit.record({
          action: AuditAction.LOAN_RETURN,
          entityType: 'loan',
          entityId: id,
          reason: note || undefined,
          before: { status: l.status, borrowerId: l.borrowerId },
          after: {
            status: 'RETURNED',
            tag: asset.tag,
            lineStatus,
            conditionIn: dto.conditionIn,
            assetStatus: target,
            dataWipeMethod: wipe.method ?? null,
            ticketNumber: ticket?.number ?? null,
            foundAfterLoss: lostPending,
          },
        });
      }
      const wiped = !category.requiresDataWipe || !!wipe.method;
      const offered = target === 'IN_STOCK' && wiped ? await this.reservations.offerNext(asset.itemModelId, principal) : [];
      return { assetStatus: target, ticket, needsWipe: !wiped, offered };
    });
    return { ...(await this.view(await this.load(id))), assetStatus: result.assetStatus, maintenanceTicket: result.ticket, needsWipe: result.needsWipe, offeredReservations: result.offered };
  }

  /** The wipe record of a loan that closed without it; lifts the next-checkout block and then offers the asset to the queue. */
  async recordWipe(id: string, dto: RecordLoanWipeBody, principal: Principal) {
    await this.prisma.runInTx(async () => {
      const found = await this.load(id);
      const asset = await this.life.lock(found.assetId);
      await this.life.assertCategoryAllowed(principal, asset);
      const l = await this.load(id);
      if (l.status !== 'RETURNED') throw ApiError.conflict('A wipe is recorded on a returned loan only');
      if (l.dataWipeMethod) throw ApiError.conflict('A wipe is already recorded', { dataWipeMethod: l.dataWipeMethod });
      if (dto.dataWipeMethod === 'NOT_APPLICABLE' && asset.itemModel.category.requiresDataWipe)
        throw ApiError.businessRule('BR-216', 'NOT_APPLICABLE is allowed only for categories that hold no data');
      const wipedAt = dto.wipedAt ? new Date(dto.wipedAt) : this.clock.now();
      if (Number.isNaN(wipedAt.getTime())) throw ApiError.validation([{ field: 'wipedAt', message: 'not a valid date' }]);
      const by = dto.wipedById ?? this.actor(principal);
      await this.db.loan.update({ where: { id }, data: { dataWipeMethod: dto.dataWipeMethod, wipedById: by, wipedAt } });
      await this.life.audit.record({
        action: AuditAction.LOAN_WIPE,
        entityType: 'loan',
        entityId: id,
        before: { dataWipeMethod: null },
        after: { dataWipeMethod: dto.dataWipeMethod, wipedAt: wipedAt.toISOString(), tag: asset.tag },
      });
      if (asset.status === 'IN_STOCK') await this.reservations.offerNext(asset.itemModelId, principal);
    });
    return this.view(await this.load(id));
  }

  // ---- loss ----------------------------------------------------------------------------------------------------

  /** Flags a held loan LOST pending review: the asset stays ON_LOAN with `lossReviewPending` (BR-040). */
  async markLost(id: string, reason: string, principal: Principal | null, opts: InternalLoanOptions = {}) {
    await this.flagLost(id, reason, principal, opts, 'mark_lost');
    return this.view(await this.load(id));
  }

  /** The shared body of a user report and the job's +14 step (the job passes `source` 'ladder'). Returns false when nothing changed. */
  async flagLost(id: string, reason: string, principal: Principal | null, opts: InternalLoanOptions, source: 'mark_lost' | 'ladder'): Promise<boolean> {
    const now = this.clock.now();
    return this.prisma.runInTx(async () => {
      const found = await this.load(id);
      const asset = await this.life.lock(found.assetId);
      if (principal) await this.life.assertCategoryAllowed(principal, asset);
      const l = await this.load(id);
      if (l.status === 'LOST' && source === 'ladder') return false;
      if (!(HELD_LOAN_STATUSES as readonly string[]).includes(l.status))
        throw new ApiError('INVALID_TRANSITION', `A ${l.status} loan cannot be marked lost`, { from: l.status, to: 'LOST', allowed: ['ACTIVE', 'EXTENDED', 'OVERDUE'] });
      await this.db.loan.update({ where: { id }, data: { status: 'LOST' } });
      await this.db.asset.update({ where: { id: asset.id }, data: { lossReviewPending: true, statusChangedAt: now, version: { increment: 1 } } });
      await this.life.history(
        { assetId: asset.id, eventType: 'STATUS_CHANGE', fromStatus: asset.status, toStatus: asset.status, reason: `Loan lost, pending review: ${reason}`, refType: 'loan', refId: id },
        this.life.actorId(principal),
      );
      const it = await this.notifier.holdersOf(LoanPerm.MANAGE);
      await this.notifier.send(it, {
        type: 'LOAN_LOST_REVIEW',
        title: 'Loan flagged for loss review',
        message: `${asset.tag} (${asset.itemModel.name}) borrowed by ${l.borrower.name} needs a loss review. Mark it found or confirm the loss.`,
        link: '/loans/lost-review',
        entityType: 'loan',
        entityId: id,
        dedupeKey: `LOAN_LOST_REVIEW:${id}`,
      });
      if (!opts.skipAudit) {
        await this.life.audit.record({
          action: AuditAction.LOAN_MARK_LOST,
          entityType: 'loan',
          entityId: id,
          reason,
          before: { status: l.status },
          after: { status: 'LOST', lossReviewPending: true, assetStatus: asset.status, tag: asset.tag, source },
        });
      }
      return true;
    });
  }

  /** `POST /loans/{id}/resolve-lost` (FR-ASG-019): found (back in stock) or the loss confirmed (asset LOST). */
  async resolveLost(id: string, dto: ResolveLostBody, principal: Principal) {
    const now = this.clock.now();
    const actor = this.actor(principal);
    await this.prisma.runInTx(async () => {
      const found = await this.load(id);
      const asset = await this.life.lock(found.assetId);
      await this.life.assertCategoryAllowed(principal, asset);
      const l = await this.load(id);
      const reviewing = l.status === 'LOST' && !l.lostConfirmedAt && asset.lossReviewPending;
      const confirmed = l.status === 'LOST' && !!l.lostConfirmedAt && asset.status === 'LOST' && asset.disposalPending;
      if (!reviewing && !(confirmed && dto.outcome === 'FOUND')) {
        throw new ApiError('INVALID_TRANSITION', 'Only a loan under loss review or an unfinished write-off can be resolved', {
          from: l.status,
          lossReviewPending: asset.lossReviewPending,
          allowed: ['LOST (pending review)'],
        });
      }
      let writeOffId: string | null = null;
      let target: 'IN_STOCK' | 'IN_REPAIR' | 'LOST' = 'LOST';
      if (dto.outcome === 'FOUND') {
        const condition = dto.conditionIn ?? asset.condition;
        const damaged = (DAMAGED_CONDITIONS as readonly string[]).includes(condition);
        if (confirmed) await this.disposals.cancelFound(asset, dto.note, actor);
        await this.db.loan.update({
          where: { id },
          data: { status: 'RETURNED', returnedAt: now, conditionIn: condition, receivedById: actor, note: [l.note, `Found: ${dto.note}`].filter(Boolean).join('\n').slice(0, 2000) },
        });
        target = damaged ? 'IN_REPAIR' : 'IN_STOCK';
        const stocked = await this.life.setStatus(asset, confirmed ? 'IN_STOCK' : target, {
          reason: `Loan found: ${dto.note}`,
          actorId: actor,
          data: { currentHolderId: null, condition, lossReviewPending: false, disposalPending: false, pendingDisposalId: null },
          refType: 'loan',
          refId: id,
        });
        if (confirmed && damaged) await this.life.setStatus(stocked, 'IN_REPAIR', { reason: dto.note, actorId: actor, refType: 'loan', refId: id });
        if (reviewing) {
          await this.life.history(
            { assetId: asset.id, eventType: 'HOLDER_CHANGE', fromHolderId: l.borrowerId, toHolderId: null, reason: `Loan found: ${dto.note}`, refType: 'loan', refId: id },
            actor,
          );
        }
      } else {
        await this.db.loan.update({ where: { id }, data: { lostConfirmedById: actor, lostConfirmedAt: now, receivedById: null } });
        const { note, ...evidence } = dto;
        writeOffId = (await this.disposals.openLoss(asset, principal, { ...evidence, reason: note }, { loanId: id, borrowerId: l.borrowerId })).id;
      }
      await this.life.audit.record({
        action: AuditAction.LOAN_RESOLVE_LOST,
        entityType: 'loan',
        entityId: id,
        reason: dto.note,
        before: { status: 'LOST', lossReviewPending: reviewing, assetStatus: asset.status },
        after: { outcome: dto.outcome, tag: asset.tag, assetStatus: target, lossReviewPending: false, writeOffId },
      });
      if (target === 'IN_STOCK' && !asset.itemModel.category.requiresDataWipe) await this.reservations.offerNext(asset.itemModelId, principal);
    });
    return this.view(await this.load(id));
  }

  /** From inside ticket creation, end the held loan and offer a temporary replacement (BR-225). */
  async sendToRepair(asset: Awaited<ReturnType<AssetLifecycle['lock']>>, ticketId: string, principal: Principal, reason: string) {
    const loan = await this.db.loan.findFirst({
      where: { assetId: asset.id, status: { in: [...HELD_LOAN_STATUSES] } },
      select: { id: true, borrowerId: true, status: true, note: true },
    });
    if (!loan || !asset.isLoanPool || asset.lossReviewPending || asset.disposalPending) {
      throw ApiError.conflict('Resolve the current custody or review before sending this loan to repair', { assetId: asset.id });
    }
    await this.db.loan.update({
      where: { id: loan.id },
      data: { status: 'RETURNED', returnedAt: this.clock.now(), conditionIn: asset.condition, receivedById: principal.userId, note: [loan.note, reason].filter(Boolean).join('\n').slice(0, 2000) },
    });
    await this.life.setStatus(asset, 'IN_REPAIR', {
      reason,
      actorId: principal.userId,
      data: { currentHolderId: null },
      refType: 'MaintenanceTicket',
      refId: ticketId,
    });
    await this.life.history(
      {
        assetId: asset.id,
        eventType: 'HOLDER_CHANGE',
        fromHolderId: loan.borrowerId,
        toHolderId: null,
        reason,
        refType: 'MaintenanceTicket',
        refId: ticketId,
      },
      principal.userId,
    );
    await this.life.audit.record({
      action: AuditAction.LOAN_RETURN,
      entityType: 'loan',
      entityId: loan.id,
      reason,
      before: { status: loan.status, borrowerId: loan.borrowerId },
      after: { status: 'RETURNED', assetStatus: 'IN_REPAIR', assetId: asset.id, tag: asset.tag, ticketId },
    });
    await this.offerRepairLoaner(loan.id, loan.borrowerId, asset.tag, ticketId);
    return loan.id;
  }

  private async offerRepairLoaner(loanId: string, borrowerId: string, tag: string, ticketId: string) {
    await this.notifier.send([borrowerId], {
      type: 'TICKET_UPDATED',
      title: 'Temporary loaner offered while your item is repaired',
      message: `Your loan of ${tag} has ended for repair. Contact IT through the ticket to arrange a temporary loaner.`,
      link: `/tickets/${ticketId}`,
      entityType: 'ticket',
      entityId: ticketId,
      dedupeKey: `LOAN_REPAIR_OFFER:${loanId}`,
    });
  }

  // ---- seams used by other modules -----------------------------------------------------------------------------

  /** Clearance of a leaver (FR-ASG-031): returns the loan; the clearance writes its own audit row and the wipe may follow. */
  returnForClearance(loanId: string, o: { damaged: boolean; byUserId: string; reason: string }, principal: Principal) {
    return this.loanReturnInternal(loanId, o, principal);
  }

  private async loanReturnInternal(loanId: string, o: { damaged: boolean; byUserId: string; reason: string }, principal: Principal) {
    const l = await this.db.loan.findUnique({ where: { id: loanId }, include: { asset: { select: { condition: true } } } });
    if (!l) throw ApiError.notFound('Loan');
    if (l.status === 'RETURNED') return { assetId: l.assetId };
    const ok: AssetCondition[] = ['NEW', 'GOOD', 'FAIR'];
    const condition: AssetCondition = o.damaged ? 'DAMAGED' : ok.includes(l.asset.condition) ? l.asset.condition : 'GOOD';
    await this.returnLoan(loanId, { conditionIn: condition, lineStatus: o.damaged ? 'RETURNED_DAMAGED' : 'RETURNED', note: o.reason.slice(0, 1000) }, principal, { skipAudit: true, deferWipe: true });
    return { assetId: l.assetId };
  }
}
