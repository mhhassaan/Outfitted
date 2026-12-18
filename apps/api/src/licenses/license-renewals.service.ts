import { Injectable, OnModuleInit } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ApprovalEngine } from '../approvals/approval-engine.service';
import { ApprovalSubjectHandler, ApprovalSubjectInfo, ApprovalSubjectRegistry, DecisionContext } from '../approvals/approval-subject';
import { AuditAction } from '../audit/audit-actions';
import { AuditService } from '../audit/audit.service';
import { ApiError } from '../common/api-error';
import { ClockService } from '../common/clock.service';
import { Page, parseFilters, parsePagination, toPage } from '../common/pagination';
import type { Principal } from '../common/permissions';
import { FlatQuery } from '../assets/flat-query';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { LicenseNotifier } from './license-notifier';
import { LicPerm, canSeeLicenseCost } from './license-permissions';
import { annualCostPkr, needsApproval, rollForward } from './license-math';
import { LicenseRow, dateOnly, toDate } from './license-view';
import { RenewBody } from './licenses.dto';
import { LicensesService } from './licenses.service';

const RENEWAL_INCLUDE = {
  license: { select: { id: true, name: true } },
  requestedBy: { select: { id: true, name: true } },
  decidedBy: { select: { id: true, name: true } },
  reviewedBy: { select: { id: true, name: true } },
} as const;
type RenewalRow = Prisma.LicenseRenewalGetPayload<{ include: typeof RENEWAL_INCLUDE }>;

export function toRenewalView(r: RenewalRow, cost: boolean) {
  return {
    id: r.id,
    licenseId: r.licenseId,
    license: r.license,
    status: r.status,
    previousRenewalDate: dateOnly(r.previousRenewalDate),
    newRenewalDate: dateOnly(r.newRenewalDate),
    seatsBought: r.seatsBought,
    currency: r.currency,
    exchangeRateDate: dateOnly(r.exchangeRateDate),
    requiresApproval: r.requiresApproval,
    requestedBy: r.requestedBy,
    decidedBy: r.decidedBy,
    decidedAt: r.decidedAt?.toISOString() ?? null,
    rejectionReason: r.rejectionReason,
    appliedAt: r.appliedAt?.toISOString() ?? null,
    autoRenewed: r.autoRenewed,
    needsReview: r.autoRenewed && !r.reviewedAt,
    reviewedAt: r.reviewedAt?.toISOString() ?? null,
    reviewedBy: r.reviewedBy,
    note: r.note,
    createdAt: r.createdAt.toISOString(),
    costMasked: !cost,
    ...(cost ? { costPerSeat: r.costPerSeat.toFixed(2), exchangeRateToPkr: r.exchangeRateToPkr.toString(), annualCostPkr: r.annualCostPkr.toFixed(2) } : {}),
  };
}

/**
 * Renewals (SRS FR-LIC-015, FR-LIC-016, FR-LIC-026, 4.5.15): record a renewal, hold it for the Finance head when the annual
 * cost in PKR is at or above `license.renewalApprovalAmount`, apply it on approval, and the automatic renewal of the daily job.
 * Also the LICENSE_RENEWAL subject of the approval engine.
 */
@Injectable()
export class LicenseRenewalsService implements ApprovalSubjectHandler, OnModuleInit {
  readonly subject = 'LICENSE_RENEWAL' as const;
  readonly approveCode = LicPerm.RENEW;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly clock: ClockService,
    private readonly settings: SettingsService,
    private readonly engine: ApprovalEngine,
    private readonly registry: ApprovalSubjectRegistry,
    private readonly notifier: LicenseNotifier,
    private readonly licenses: LicensesService,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  private get db() {
    return this.prisma.client;
  }

  // ---- read --------------------------------------------------------------------------------------------------------------

  async list(q: FlatQuery, principal: Principal, licenseId?: string): Promise<Page<ReturnType<typeof toRenewalView>>> {
    const paging = parsePagination(q);
    const f = parseFilters(q as unknown as Record<string, unknown>, ['status', 'licenseId', 'needsReview']);
    const and: Prisma.LicenseRenewalWhereInput[] = [];
    if (licenseId) and.push({ licenseId });
    if (f.licenseId) and.push({ licenseId: { in: f.licenseId } });
    if (f.status) and.push({ status: { in: f.status as never[] } });
    if (f.needsReview?.[0] === 'true') and.push({ autoRenewed: true, reviewedAt: null });
    const where = { AND: and };
    const [total, rows] = await Promise.all([
      this.db.licenseRenewal.count({ where }),
      this.db.licenseRenewal.findMany({ where, include: RENEWAL_INCLUDE, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], skip: paging.skip, take: paging.take }),
    ]);
    const cost = canSeeLicenseCost(principal);
    return toPage(
      rows.map((r) => toRenewalView(r, cost)),
      total,
      paging,
    );
  }

  private async view(id: string, principal: Principal) {
    return toRenewalView(await this.db.licenseRenewal.findUniqueOrThrow({ where: { id }, include: RENEWAL_INCLUDE }), canSeeLicenseCost(principal));
  }

  // ---- renew -------------------------------------------------------------------------------------------------------------

  /**
   * POST /licenses/{id}/renew. Under the limit the new term is written at once (APPLIED); at or above it the renewal is
   * saved PENDING_APPROVAL, the LICENSE_RENEWAL chain is built, and the license stays as it is until the Finance head approves.
   */
  async renew(licenseId: string, body: RenewBody, principal: Principal): Promise<{ pending: boolean; renewal: ReturnType<typeof toRenewalView> }> {
    const { id, pending } = await this.prisma.runInTx(async () => {
      const lic = await this.licenses.lock(licenseId);
      if (lic.archivedAt) throw ApiError.conflict('An archived license cannot be renewed');
      if (lic.billingCycle === 'ONE_TIME') throw ApiError.businessRule('FR-LIC-015', 'A one-time license has no renewal');
      const open = await this.db.licenseRenewal.findFirst({ where: { licenseId, status: 'PENDING_APPROVAL' }, select: { id: true } });
      if (open) throw ApiError.conflict('A renewal of this license is already waiting for approval', { renewalId: open.id });
      const errs: { field: string; message: string }[] = [];
      const current = dateOnly(lic.renewalDate);
      if (current && body.newRenewalDate <= current) errs.push({ field: 'newRenewalDate', message: `the new renewal date must be after ${current}` });
      else if (body.newRenewalDate <= this.licenses.today()) errs.push({ field: 'newRenewalDate', message: 'the new renewal date must be in the future' });
      const seats = body.seatsBought ?? lic.seatsBought;
      if (seats < lic.seatsAssigned) errs.push({ field: 'seatsBought', message: `seats cannot go below the ${lic.seatsAssigned} seats assigned; revoke unused seats first (FR-LIC-012)` });
      if (lic.currency === 'PKR' && body.exchangeRateToPkr !== undefined && Number(body.exchangeRateToPkr) !== 1) errs.push({ field: 'exchangeRateToPkr', message: 'a PKR license has rate 1' });
      if (errs.length) throw ApiError.validation(errs);
      const rate = lic.currency === 'PKR' ? '1' : (body.exchangeRateToPkr ?? (await this.licenses.defaultRate()));
      const cost = body.costPerSeat ?? lic.costPerSeat.toFixed(2);
      const annual = annualCostPkr({ licenseType: lic.licenseType, billingCycle: lic.billingCycle, seatsBought: seats, costPerSeat: cost, currency: lic.currency, exchangeRateToPkr: rate });
      const limit = Number(await this.settings.get<number>('license.renewalApprovalAmount'));
      const requires = needsApproval(annual, limit);
      const now = this.clock.now();
      const row = await this.db.licenseRenewal.create({
        data: {
          licenseId,
          status: requires ? 'PENDING_APPROVAL' : 'APPROVED',
          previousRenewalDate: lic.renewalDate,
          newRenewalDate: toDate(body.newRenewalDate) as Date,
          seatsBought: seats,
          costPerSeat: cost,
          currency: lic.currency,
          exchangeRateToPkr: rate,
          exchangeRateDate: toDate(this.licenses.today()) as Date,
          annualCostPkr: annual,
          requiresApproval: requires,
          requestedById: principal.userId,
          note: body.note ?? null,
        },
        select: { id: true },
      });
      if (requires) {
        await this.engine.submit('LICENSE_RENEWAL', row.id);
        await this.audit.record({
          action: AuditAction.LICENSE_RENEW,
          entityType: 'license_renewal',
          entityId: row.id,
          reason: body.note && body.note.trim().length >= 10 ? body.note : `Renewal of ${lic.name} at PKR ${annual} a year is at or above the approval amount of PKR ${limit}`,
          after: {
            licenseId,
            status: 'PENDING_APPROVAL',
            newRenewalDate: body.newRenewalDate,
            seatsBought: seats,
            costPerSeat: cost,
            exchangeRateToPkr: rate,
            annualCostPkr: annual,
            approvalAmount: limit,
          },
        });
      } else {
        await this.apply(row.id, lic, { action: AuditAction.LICENSE_RENEW, now, source: 'renew' });
      }
      return { id: row.id, pending: requires };
    });
    return { pending, renewal: await this.view(id, principal) };
  }

  /** Writes the term of a renewal to its license and marks the renewal APPLIED, in the caller's transaction (4.5.15). */
  private async apply(
    renewalId: string,
    lic: LicenseRow,
    o: { action: typeof AuditAction.LICENSE_RENEW | typeof AuditAction.LICENSE_RENEW_APPROVE | typeof AuditAction.LICENSE_RENEW_AUTO; now: Date; source: string; reason?: string | null },
  ): Promise<void> {
    const r = await this.db.licenseRenewal.findUniqueOrThrow({ where: { id: renewalId } });
    if (r.seatsBought < lic.seatsAssigned) {
      throw ApiError.conflict(`${lic.name} now has ${lic.seatsAssigned} seats assigned, more than the ${r.seatsBought} of this renewal; revoke seats or record a new renewal`, {
        seatsAssigned: lic.seatsAssigned,
        seatsBought: r.seatsBought,
      });
    }
    await this.db.softwareLicense.update({
      where: { id: lic.id },
      data: {
        renewalDate: r.newRenewalDate,
        seatsBought: r.seatsBought,
        costPerSeat: r.costPerSeat,
        exchangeRateToPkr: r.exchangeRateToPkr,
        exchangeRateDate: r.exchangeRateDate,
        status: 'ACTIVE',
        version: { increment: 1 },
      },
    });
    await this.db.licenseRenewal.update({ where: { id: renewalId }, data: { status: 'APPLIED', appliedAt: o.now } });
    await this.audit.record({
      action: o.action,
      entityType: 'software_license',
      entityId: lic.id,
      ...(o.reason ? { reason: o.reason } : {}),
      before: {
        renewalDate: dateOnly(lic.renewalDate),
        seatsBought: lic.seatsBought,
        costPerSeat: lic.costPerSeat.toFixed(2),
        exchangeRateToPkr: lic.exchangeRateToPkr.toString(),
        status: lic.status,
      },
      after: {
        renewalId,
        renewalDate: dateOnly(r.newRenewalDate),
        seatsBought: r.seatsBought,
        costPerSeat: r.costPerSeat.toFixed(2),
        exchangeRateToPkr: r.exchangeRateToPkr.toString(),
        exchangeRateDate: dateOnly(r.exchangeRateDate),
        annualCostPkr: r.annualCostPkr.toFixed(2),
        status: 'ACTIVE',
        source: o.source,
      },
    });
  }

  /** POST /license-renewals/{id}/cancel: the requester withdraws a pending renewal (4.5.15). */
  async cancel(renewalId: string, reason: string, principal: Principal) {
    await this.prisma.runInTx(async () => {
      const r0 = await this.db.licenseRenewal.findUnique({ where: { id: renewalId }, select: { licenseId: true } });
      if (!r0) throw ApiError.notFound('License renewal');
      await this.lock(renewalId);
      const r = await this.db.licenseRenewal.findUniqueOrThrow({ where: { id: renewalId } });
      if (r.requestedById !== principal.userId && !principal.permissions.has(LicPerm.MANAGE)) throw ApiError.forbidden('Only the person who requested the renewal can cancel it');
      if (r.status !== 'PENDING_APPROVAL') throw new ApiError('INVALID_TRANSITION', `The renewal is ${r.status}`, { from: r.status, to: 'CANCELLED', allowed: ['PENDING_APPROVAL'] });
      await this.db.licenseRenewal.update({ where: { id: renewalId }, data: { status: 'CANCELLED', decidedAt: this.clock.now(), decidedById: principal.userId, rejectionReason: reason } });
      await this.engine.cancelOpen('LICENSE_RENEWAL', renewalId);
      await this.audit.record({
        action: AuditAction.LICENSE_RENEW,
        entityType: 'license_renewal',
        entityId: renewalId,
        reason,
        before: { status: 'PENDING_APPROVAL' },
        after: { status: 'CANCELLED', licenseId: r.licenseId },
      });
    });
    return this.view(renewalId, principal);
  }

  /** POST /license-renewals/{id}/review: Finance or IT confirms an automatic renewal ("auto-renewed, review"). */
  async review(renewalId: string, principal: Principal) {
    await this.prisma.runInTx(async () => {
      const r = await this.db.licenseRenewal.findUnique({ where: { id: renewalId } });
      if (!r) throw ApiError.notFound('License renewal');
      if (!r.autoRenewed) throw ApiError.conflict('Only an automatic renewal is reviewed');
      if (r.reviewedAt) return;
      const now = this.clock.now();
      await this.db.licenseRenewal.update({ where: { id: renewalId }, data: { reviewedAt: now, reviewedById: principal.userId } });
      await this.audit.record({
        action: AuditAction.LICENSE_RENEW_AUTO,
        entityType: 'license_renewal',
        entityId: renewalId,
        before: { reviewedAt: null },
        after: { reviewedAt: now.toISOString(), reviewedById: principal.userId, licenseId: r.licenseId },
      });
    });
    return this.view(renewalId, principal);
  }

  // ---- automatic renewal (job license-renewals) ----------------------------------------------------------------------------

  /** Who is recorded as the requester of an automatic renewal: the owner, else an IT person, else a System Admin. */
  private async autoRequester(lic: LicenseRow): Promise<string | null> {
    if (lic.ownerId && lic.owner) return lic.ownerId;
    return (await this.licenses.holdersOf(['IT_ASSET_MANAGER', 'SYSTEM_ADMIN']))[0] ?? null;
  }

  /**
   * FR-LIC-026: a license with auto-renew on, no pending renewal and a renewal date that has arrived is rolled forward one
   * billing cycle (further, if the job missed days, until the date is in the future) and an APPLIED renewal flagged
   * "auto-renewed, review" is recorded. The rate is copied from Setting fx.usdToPkr again, like at every renewal (FR-LIC-002).
   */
  async autoRenew(licenseId: string, today: string): Promise<'RENEWED' | 'SKIPPED'> {
    return this.prisma.runInTx(async () => {
      const lic = await this.licenses.lock(licenseId);
      const day = dateOnly(lic.renewalDate);
      if (lic.archivedAt || !lic.autoRenew || !day || day > today || lic.billingCycle === 'ONE_TIME') return 'SKIPPED';
      if (await this.db.licenseRenewal.findFirst({ where: { licenseId, status: 'PENDING_APPROVAL' }, select: { id: true } })) return 'SKIPPED';
      const requester = await this.autoRequester(lic);
      if (!requester) return 'SKIPPED';
      let next = day;
      let cycles = 0;
      do {
        next = rollForward(next, lic.billingCycle);
        cycles += 1;
      } while (next <= today && cycles < 120);
      const rate = lic.currency === 'PKR' ? '1' : await this.licenses.defaultRate();
      const annual = annualCostPkr({
        licenseType: lic.licenseType,
        billingCycle: lic.billingCycle,
        seatsBought: lic.seatsBought,
        costPerSeat: lic.costPerSeat.toString(),
        currency: lic.currency,
        exchangeRateToPkr: rate,
      });
      const now = this.clock.now();
      const row = await this.db.licenseRenewal.create({
        data: {
          licenseId,
          status: 'APPROVED',
          previousRenewalDate: lic.renewalDate,
          newRenewalDate: toDate(next) as Date,
          seatsBought: lic.seatsBought,
          costPerSeat: lic.costPerSeat,
          currency: lic.currency,
          exchangeRateToPkr: rate,
          exchangeRateDate: toDate(today) as Date,
          annualCostPkr: annual,
          requiresApproval: false,
          requestedById: requester,
          autoRenewed: true,
          note: `auto-renewed, review${cycles > 1 ? ` (${cycles} cycles rolled)` : ''}`,
        },
        select: { id: true },
      });
      await this.apply(row.id, lic, { action: AuditAction.LICENSE_RENEW_AUTO, now, source: 'job:license-renewals' });
      const recipients = new Set([...(await this.licenses.holdersOf(['IT_ASSET_MANAGER', 'FINANCE'])), ...(lic.ownerId ? [lic.ownerId] : [])]);
      await this.notifier.send(
        [...recipients].map((userId) => ({
          userId,
          type: 'LICENSE_RENEWAL' as const,
          title: `${lic.name} auto-renewed`,
          message: `${lic.name} renewed automatically until ${next}. Please review the cost (PKR ${annual} a year).`,
          dedupeKey: `LICENSE_RENEWAL:auto:${lic.id}:${day}`,
          link: `/licenses/${lic.id}`,
          entityType: 'software_license',
          entityId: lic.id,
        })),
      );
      return 'RENEWED';
    });
  }

  /** FR-LIC-017, FR-LIC-026: no auto-renew and the renewal date passed: EXPIRED, and new seats are refused. */
  async expire(licenseId: string, today: string): Promise<'EXPIRED' | 'SKIPPED'> {
    return this.prisma.runInTx(async () => {
      const lic = await this.licenses.lock(licenseId);
      const day = dateOnly(lic.renewalDate);
      if (lic.archivedAt || lic.autoRenew || lic.status === 'EXPIRED' || !day || day >= today) return 'SKIPPED';
      if (await this.db.licenseRenewal.findFirst({ where: { licenseId, status: 'PENDING_APPROVAL' }, select: { id: true } })) return 'SKIPPED';
      await this.db.softwareLicense.update({ where: { id: licenseId }, data: { status: 'EXPIRED', version: { increment: 1 } } });
      await this.audit.record({
        action: AuditAction.LICENSE_UPDATE,
        entityType: 'software_license',
        entityId: licenseId,
        before: { status: 'ACTIVE' },
        after: { status: 'EXPIRED', renewalDate: day, source: 'job:license-renewals' },
      });
      const recipients = await this.licenses.renewalRecipients(licenseId);
      await this.notifier.send(
        recipients.map((userId) => ({
          userId,
          type: 'LICENSE_RENEWAL' as const,
          title: `${lic.name} expired`,
          message: `${lic.name} was due on ${day} and has no renewal. New seats cannot be assigned until a renewal is recorded.`,
          dedupeKey: `LICENSE_RENEWAL:expired:${lic.id}:${day}`,
          link: `/licenses/${lic.id}`,
          entityType: 'software_license',
          entityId: lic.id,
        })),
      );
      return 'EXPIRED';
    });
  }

  // ---- approval subject ----------------------------------------------------------------------------------------------------

  async lock(id: string): Promise<void> {
    await this.db.$queryRaw`SELECT id FROM license_renewals WHERE id = ${id}::uuid FOR UPDATE`;
  }

  async load(id: string): Promise<ApprovalSubjectInfo | null> {
    const r = await this.db.licenseRenewal.findUnique({
      where: { id },
      include: { license: { select: { id: true, name: true, categoryId: true, costDepartmentId: true } }, requestedBy: { select: { departmentId: true } } },
    });
    if (!r) return null;
    return {
      subject: 'LICENSE_RENEWAL',
      id,
      number: r.license.name,
      status: r.status,
      pending: r.status === 'PENDING_APPROVAL',
      requesterId: r.requestedById,
      departmentId: r.license.costDepartmentId ?? r.requestedBy.departmentId ?? null,
      categoryId: r.license.categoryId,
      requestTypeId: null,
      amount: Number(r.annualCostPkr),
      summary: `Renew ${r.license.name} until ${dateOnly(r.newRenewalDate)}: ${r.seatsBought} seats, PKR ${r.annualCostPkr.toFixed(2)} a year`,
      link: `/licenses/${r.license.id}`,
    };
  }

  async onSubmitted(): Promise<void> {
    // The renewal is created PENDING_APPROVAL; the chain only adds the approvers.
  }

  async onApproved(info: ApprovalSubjectInfo, ctx: DecisionContext): Promise<void> {
    const r = await this.db.licenseRenewal.findUniqueOrThrow({ where: { id: info.id } });
    const lic = await this.licenses.lock(r.licenseId);
    await this.db.licenseRenewal.update({ where: { id: info.id }, data: { status: 'APPROVED', decidedById: ctx.decidedById, decidedAt: ctx.now } });
    await this.apply(info.id, lic, { action: AuditAction.LICENSE_RENEW_APPROVE, now: ctx.now, source: ctx.override ? 'approval-override' : 'approval' });
    await this.notifyDecision(
      lic,
      r.requestedById,
      `${lic.name} renewal approved`,
      `The renewal of ${lic.name} was approved and applied: next renewal ${dateOnly(r.newRenewalDate)}.`,
      `approved:${info.id}`,
    );
  }

  async onRejected(info: ApprovalSubjectInfo, ctx: DecisionContext): Promise<void> {
    const r = await this.db.licenseRenewal.findUniqueOrThrow({ where: { id: info.id } });
    const lic = await this.licenses.load(r.licenseId);
    const reason = ctx.comment && ctx.comment.trim().length >= 10 ? ctx.comment.trim() : 'Rejected by the approver';
    await this.db.licenseRenewal.update({ where: { id: info.id }, data: { status: 'REJECTED', decidedById: ctx.decidedById, decidedAt: ctx.now, rejectionReason: reason } });
    await this.audit.record({
      action: AuditAction.LICENSE_RENEW_REJECT,
      entityType: 'license_renewal',
      entityId: info.id,
      reason,
      before: { status: 'PENDING_APPROVAL' },
      after: { status: 'REJECTED', licenseId: r.licenseId, decidedById: ctx.decidedById, renewalDate: dateOnly(lic.renewalDate) },
    });
    await this.notifyDecision(lic, r.requestedById, `${lic.name} renewal rejected`, `The renewal of ${lic.name} was rejected; the current term stays. Reason: ${reason}`, `rejected:${info.id}`);
  }

  private async notifyDecision(lic: LicenseRow, requesterId: string, title: string, message: string, key: string): Promise<void> {
    const to = new Set([requesterId, ...(lic.ownerId ? [lic.ownerId] : [])]);
    await this.notifier.send(
      [...to].map((userId) => ({
        userId,
        type: 'LICENSE_RENEWAL' as const,
        title,
        message,
        dedupeKey: `LICENSE_RENEWAL:${key}`,
        link: `/licenses/${lic.id}`,
        entityType: 'software_license',
        entityId: lic.id,
      })),
    );
  }
}
