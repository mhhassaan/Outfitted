import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditAction } from '../audit/audit-actions';
import { AuditService } from '../audit/audit.service';
import { requireScope, scopeFor } from '../auth/scope';
import { ApiError } from '../common/api-error';
import { ClockService } from '../common/clock.service';
import { Page, parseFilters, parsePagination, parseSort, toPage } from '../common/pagination';
import type { Principal, Scope } from '../common/permissions';
import { FlatQuery } from '../assets/flat-query';
import { CustomFieldValidatorService } from '../master/custom-fields/custom-field-validator.service';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { dayKey } from '../stock/stock-math';
import { CreateLicenseBody, UpdateLicenseBody } from './licenses.dto';
import { LicPerm, canSeeLicenseCost } from './license-permissions';
import { LICENSE_INCLUDE, LicenseRow, dateOnly, licenseSnapshot, toDate, toLicenseView } from './license-view';
import { addDays } from './license-math';

const LIST_FILTERS = ['vendorId', 'licenseType', 'categoryId', 'ownerId', 'status', 'renewalBefore', 'hasFreeSeats', 'hasReclaimCandidates', 'autoRenew', 'archived'] as const;
const SORT_FIELDS = ['name', 'licenseType', 'seatsBought', 'seatsAssigned', 'renewalDate', 'billingCycle', 'createdAt'] as const;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SECRET_RE = /(pass(word|wd)?|pwd|api[\s_-]?key|secret|token)\s*[:=]/i;

/** Seats that count as reclaim candidates at `cutoff`: open, and the holder is INACTIVE or the usage date is older (FR-LIC-024). */
export function reclaimSeatWhere(cutoff: Date): Prisma.LicenseSeatWhereInput {
  return {
    revokedAt: null,
    license: { archivedAt: null },
    OR: [{ user: { is: { status: 'INACTIVE' } } }, { lastUsedAt: { lt: cutoff } }, { lastUsedAt: null, assignedAt: { lt: cutoff } }],
  };
}

/** Prisma filter of the seats the caller may see for a licenses.read scope (OWN: own seats, TEAM: own and direct reports, ALL: every seat). */
export function seatScopeWhere(scope: Scope, userId: string): Prisma.LicenseSeatWhereInput {
  if (scope === 'ALL') return {};
  if (scope === 'OWN') return { userId };
  return { OR: [{ userId }, { user: { is: { managerId: userId } } }] };
}

/** Software licenses: catalogue, read scope, create, edit, archive and list queries (SRS 3.6, FR-LIC-001 to 003, 011, 012, 022). */
@Injectable()
export class LicensesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly clock: ClockService,
    private readonly settings: SettingsService,
    private readonly customFields: CustomFieldValidatorService,
  ) {}

  private get db() {
    return this.prisma.client;
  }

  /**
   * The licenses a person can ask for on the new request form (FR-REQ-003, SCR-11): active, not archived, no cost.
   * Open to every requester, not only to holders of licenses.read (an employee cannot list licenses they have no seat on).
   */
  async catalogue(q: { q?: string; page?: unknown; pageSize?: unknown }) {
    const paging = parsePagination(q);
    const where: Prisma.SoftwareLicenseWhereInput = {
      archivedAt: null,
      status: 'ACTIVE',
      ...(q.q?.trim() ? { name: { contains: q.q.trim(), mode: 'insensitive' as const } } : {}),
    };
    const [total, rows] = await Promise.all([
      this.db.softwareLicense.count({ where }),
      this.db.softwareLicense.findMany({
        where,
        select: { id: true, name: true, licenseType: true, seatsBought: true, seatsAssigned: true, vendor: { select: { name: true } } },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        skip: paging.skip,
        take: paging.take,
      }),
    ]);
    return toPage(
      rows.map((r) => ({ id: r.id, name: r.name, vendor: r.vendor?.name ?? null, licenseType: r.licenseType, hasFreeSeats: r.seatsAssigned < r.seatsBought })),
      total,
      paging,
    );
  }

  today(): string {
    return dayKey(this.clock.now());
  }

  /** Licenses the scope may see: ALL everything, OWN and TEAM the ones that hold a seat of the caller (or their team) or that they own. */
  scopeWhere(scope: Scope, userId: string): Prisma.SoftwareLicenseWhereInput {
    if (scope === 'ALL') return {};
    return { OR: [{ ownerId: userId }, { licenseSeatsByLicense: { some: { revokedAt: null, ...seatScopeWhere(scope, userId) } } }] };
  }

  // ---- read ----------------------------------------------------------------------------------------------------------

  async list(q: FlatQuery, principal: Principal): Promise<Page<Record<string, unknown>>> {
    const { where, orderBy, paging } = await this.listQuery(q, principal);
    const [total, rows] = await Promise.all([
      this.db.softwareLicense.count({ where }),
      this.db.softwareLicense.findMany({ where, include: LICENSE_INCLUDE, orderBy, skip: paging.skip, take: paging.take }),
    ]);
    const o = await this.viewOptions(principal);
    return toPage(
      rows.map((r) => toLicenseView(r, o)),
      total,
      paging,
    );
  }

  async exportRows(q: FlatQuery, principal: Principal, limit: number): Promise<{ rows: Record<string, unknown>[]; cost: boolean }> {
    const { where, orderBy } = await this.listQuery(q, principal);
    const rows = await this.db.softwareLicense.findMany({ where, include: LICENSE_INCLUDE, orderBy, take: limit + 1 });
    const o = await this.viewOptions(principal);
    return { rows: rows.map((r) => toLicenseView(r, o)), cost: o.cost };
  }

  private async viewOptions(principal: Principal) {
    return {
      today: this.today(),
      cost: canSeeLicenseCost(principal) && scopeFor(principal, LicPerm.READ) !== 'OWN',
      own: scopeFor(principal, LicPerm.READ) === 'OWN',
      defaultRate: Number(await this.settings.get<number>('fx.usdToPkr')),
    };
  }

  private async listQuery(q: FlatQuery, principal: Principal) {
    const scope = requireScope(principal, LicPerm.READ);
    const paging = parsePagination(q);
    const sort = parseSort(q.sort, SORT_FIELDS, [{ field: 'name', direction: 'asc' }]);
    const f = parseFilters(q as unknown as Record<string, unknown>, LIST_FILTERS);
    const today = this.today();
    const and: Prisma.SoftwareLicenseWhereInput[] = [this.scopeWhere(scope, principal.userId)];
    const uuids = (key: string) => {
      const v = f[key] ?? [];
      if (v.some((x) => !UUID_RE.test(x))) throw new ApiError('INVALID_FILTER', `filter[${key}] needs ids`, { field: `filter[${key}]` });
      return v;
    };
    const bool = (key: string): boolean | undefined => {
      const v = f[key]?.[0];
      if (v === undefined) return undefined;
      if (v !== 'true' && v !== 'false') throw new ApiError('INVALID_FILTER', `filter[${key}] must be true or false`, { field: `filter[${key}]` });
      return v === 'true';
    };
    if (q.q) {
      const t = q.q.trim();
      and.push({
        OR: [{ name: { contains: t, mode: 'insensitive' } }, { vendor: { is: { name: { contains: t, mode: 'insensitive' } } } }, { owner: { is: { name: { contains: t, mode: 'insensitive' } } } }],
      });
    }
    if (f.vendorId) and.push({ vendorId: { in: uuids('vendorId') } });
    if (f.categoryId) and.push({ categoryId: { in: uuids('categoryId') } });
    if (f.ownerId) and.push({ ownerId: { in: uuids('ownerId') } });
    if (f.licenseType) {
      const bad = f.licenseType.filter((v) => !['PER_SEAT', 'PER_ACCOUNT', 'USAGE_BASED', 'SERVER'].includes(v));
      if (bad.length) throw new ApiError('INVALID_FILTER', 'Bad value for filter[licenseType]', { field: 'filter[licenseType]' });
      and.push({ licenseType: { in: f.licenseType as never[] } });
    }
    if (f.status) {
      const bad = f.status.filter((v) => !['ACTIVE', 'EXPIRED'].includes(v));
      if (bad.length) throw new ApiError('INVALID_FILTER', 'Bad value for filter[status]', { field: 'filter[status]' });
      const todayDate = toDate(today) as Date;
      const expired: Prisma.SoftwareLicenseWhereInput = { OR: [{ status: 'EXPIRED' }, { autoRenew: false, renewalDate: { lt: todayDate } }] };
      const active: Prisma.SoftwareLicenseWhereInput = { status: 'ACTIVE', NOT: { autoRenew: false, renewalDate: { lt: todayDate } } };
      const wants = new Set(f.status);
      and.push(wants.has('ACTIVE') && wants.has('EXPIRED') ? {} : wants.has('EXPIRED') ? expired : active);
    }
    if (f.renewalBefore) {
      const d = f.renewalBefore[0];
      if (!DATE_RE.test(d) || Number.isNaN(Date.parse(d))) throw new ApiError('INVALID_FILTER', 'filter[renewalBefore] must be YYYY-MM-DD', { field: 'filter[renewalBefore]' });
      and.push({ renewalDate: { lte: toDate(d) as Date } });
    }
    const free = bool('hasFreeSeats');
    if (free !== undefined) {
      const ids = (await this.db.$queryRaw<{ id: string }[]>`SELECT id::text AS id FROM software_licenses WHERE seats_assigned < seats_bought`).map((r) => r.id);
      and.push(free ? { id: { in: ids } } : { id: { notIn: ids } });
    }
    const auto = bool('autoRenew');
    if (auto !== undefined) and.push({ autoRenew: auto });
    const archived = bool('archived');
    and.push(archived ? { archivedAt: { not: null } } : { archivedAt: null });
    const rec = bool('hasReclaimCandidates');
    if (rec !== undefined) {
      const days = await this.settings.get<number>('license.reclaimDays');
      const cutoff = new Date(this.clock.now().getTime() - days * 86_400_000);
      and.push(rec ? { licenseSeatsByLicense: { some: reclaimSeatWhere(cutoff) } } : { licenseSeatsByLicense: { none: reclaimSeatWhere(cutoff) } });
    }
    const orderBy = sort.map((s) => ({ [s.field]: s.direction })) as Prisma.SoftwareLicenseOrderByWithRelationInput[];
    orderBy.push({ id: 'asc' });
    return { where: { AND: and } as Prisma.SoftwareLicenseWhereInput, orderBy, paging };
  }

  /** The row if inside the caller's scope, else 404 (NFR-SEC-11). */
  async scoped(id: string, principal: Principal): Promise<LicenseRow> {
    const scope = requireScope(principal, LicPerm.READ);
    const row = await this.db.softwareLicense.findFirst({ where: { AND: [{ id }, this.scopeWhere(scope, principal.userId)] }, include: LICENSE_INCLUDE });
    if (!row) throw ApiError.notFound('License');
    return row;
  }

  /**
   * Audit rows of the license, its seats and its renewals, newest first (the History tab, FR-LIC-020). Needs audit.read or
   * licenses.manage on top of licenses.read: the managing role may read the history of the licenses it manages.
   */
  async history(id: string, q: FlatQuery, principal: Principal) {
    await this.scoped(id, principal);
    if (!principal.permissions.has('audit.read') && !principal.permissions.has(LicPerm.MANAGE)) throw ApiError.forbidden('Missing permission', { required: ['audit.read'] });
    const paging = parsePagination(q);
    const [seats, renewals] = await Promise.all([
      this.db.licenseSeat.findMany({ where: { licenseId: id }, select: { id: true } }),
      this.db.licenseRenewal.findMany({ where: { licenseId: id }, select: { id: true } }),
    ]);
    const ids = [id, ...seats.map((s) => s.id), ...renewals.map((r) => r.id)];
    const rows = await this.db.$queryRaw<Record<string, unknown>[]>`
      SELECT id::text AS id, sequence::text AS sequence,
             to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "createdAt",
             actor_type::text AS "actorType", actor_id::text AS "actorId", actor_name AS "actorName",
             job_name AS "jobName", on_behalf_of_id::text AS "onBehalfOfId", session_id AS "sessionId",
             correlation_id::text AS "correlationId", action, outcome::text AS outcome,
             entity_type AS "entityType", entity_id::text AS "entityId", reason, "before", "after",
             abbrev(ip) AS ip, user_agent AS "userAgent", request_id AS "requestId",
             prev_hash AS "prevHash", row_hash AS "rowHash"
      FROM audit_logs WHERE entity_id = ANY(${ids}::uuid[]) ORDER BY sequence DESC LIMIT ${paging.take} OFFSET ${paging.skip}`;
    const count = await this.db.$queryRaw<{ n: bigint }[]>`SELECT count(*)::bigint AS n FROM audit_logs WHERE entity_id = ANY(${ids}::uuid[])`;
    return toPage(rows, Number(count[0].n), paging);
  }

  async get(id: string, principal: Principal): Promise<Record<string, unknown>> {
    const row = await this.scoped(id, principal);
    const o = await this.viewOptions(principal);
    const pending = await this.db.licenseRenewal.findFirst({ where: { licenseId: id, status: 'PENDING_APPROVAL' }, orderBy: { createdAt: 'desc' } });
    const days = await this.settings.get<number>('license.reclaimDays');
    const cutoff = new Date(this.clock.now().getTime() - days * 86_400_000);
    const reclaim = await this.db.licenseSeat.count({ where: { licenseId: id, ...reclaimSeatWhere(cutoff) } });
    return toLicenseView(row, {
      ...o,
      pendingRenewal: pending ? { id: pending.id, newRenewalDate: dateOnly(pending.newRenewalDate) as string, status: pending.status, annualCostPkr: pending.annualCostPkr.toFixed(2) } : null,
      reclaimCandidates: reclaim,
    });
  }

  async load(id: string): Promise<LicenseRow> {
    const row = await this.db.softwareLicense.findUnique({ where: { id }, include: LICENSE_INCLUDE });
    if (!row) throw ApiError.notFound('License');
    return row;
  }

  /** Takes the row lock of the license (FR-LIC-004). */
  async lock(id: string): Promise<LicenseRow> {
    const rows = await this.db.$queryRaw<{ id: string }[]>`SELECT id::text AS id FROM software_licenses WHERE id = ${id}::uuid FOR UPDATE`;
    if (rows.length === 0) throw ApiError.notFound('License');
    return this.load(id);
  }

  // ---- create ----------------------------------------------------------------------------------------------------------

  private assertAdminAccount(v: string | null | undefined): void {
    if (v && SECRET_RE.test(v)) throw ApiError.validation([{ field: 'adminAccount', message: 'store the account name only, never a password or key (FR-LIC-022)' }]);
  }

  private async refs(d: { categoryId?: string; vendorId?: string | null; ownerId?: string | null; costDepartmentId?: string | null }): Promise<{ ownerDepartmentId: string | null }> {
    const errs: { field: string; message: string }[] = [];
    if (d.categoryId) {
      const c = await this.db.category.findUnique({ where: { id: d.categoryId }, select: { archivedAt: true } });
      if (!c || c.archivedAt) errs.push({ field: 'categoryId', message: 'category not found or archived' });
    }
    if (d.vendorId) {
      const v = await this.db.vendor.findUnique({ where: { id: d.vendorId }, select: { archivedAt: true } });
      if (!v || v.archivedAt) errs.push({ field: 'vendorId', message: 'vendor not found or archived' });
    }
    let ownerDepartmentId: string | null = null;
    if (d.ownerId) {
      const u = await this.db.user.findUnique({ where: { id: d.ownerId }, select: { status: true, departmentId: true } });
      if (!u || u.status === 'INACTIVE') errs.push({ field: 'ownerId', message: 'owner not found or inactive' });
      else ownerDepartmentId = u.departmentId;
    }
    if (d.costDepartmentId && !(await this.db.department.findUnique({ where: { id: d.costDepartmentId }, select: { id: true } })))
      errs.push({ field: 'costDepartmentId', message: 'department not found' });
    if (errs.length) throw ApiError.validation(errs);
    return { ownerDepartmentId };
  }

  /** The company default rate, copied onto a USD license (FR-LIC-002). */
  async defaultRate(): Promise<string> {
    return String(await this.settings.get<number>('fx.usdToPkr'));
  }

  async create(dto: CreateLicenseBody, principal: Principal): Promise<Record<string, unknown>> {
    this.assertAdminAccount(dto.adminAccount);
    const errs: { field: string; message: string }[] = [];
    if (dto.billingCycle !== 'ONE_TIME' && !dto.renewalDate) errs.push({ field: 'renewalDate', message: 'renewal date is required' });
    if (dto.renewalDate && dto.renewalDate < dto.startDate) errs.push({ field: 'renewalDate', message: 'renewal date must be on or after the start date' });
    if (dto.currency === 'PKR' && dto.exchangeRateToPkr !== undefined && Number(dto.exchangeRateToPkr) !== 1) errs.push({ field: 'exchangeRateToPkr', message: 'a PKR license has rate 1' });
    if (dto.licenseType === 'SERVER' && dto.seatsBought < 1) errs.push({ field: 'seatsBought', message: 'a server license has at least one seat (the owner)' });
    if (errs.length) throw ApiError.validation(errs);
    const { ownerDepartmentId } = await this.refs(dto);
    const customFields = await this.customFields.validate(dto.categoryId, 'LICENSE', dto.customFields);
    const rate = dto.currency === 'PKR' ? '1' : (dto.exchangeRateToPkr ?? (await this.defaultRate()));
    const today = this.today();
    const row = await this.prisma.runInTx(async () => {
      const created = await this.db.softwareLicense.create({
        data: {
          name: dto.name.trim(),
          vendorId: dto.vendorId ?? null,
          categoryId: dto.categoryId,
          licenseType: dto.licenseType,
          seatsBought: dto.seatsBought,
          costPerSeat: dto.costPerSeat,
          currency: dto.currency,
          exchangeRateToPkr: rate,
          exchangeRateDate: toDate(dto.exchangeRateDate ?? today),
          billingCycle: dto.billingCycle,
          startDate: toDate(dto.startDate) as Date,
          renewalDate: toDate(dto.renewalDate),
          autoRenew: dto.autoRenew ?? true,
          ownerId: dto.ownerId ?? null,
          costDepartmentId: dto.costDepartmentId ?? ownerDepartmentId,
          adminAccount: dto.adminAccount?.trim() || null,
          notes: dto.notes ?? null,
          customFields: customFields as Prisma.InputJsonValue,
        },
        include: LICENSE_INCLUDE,
      });
      await this.audit.record({ action: AuditAction.LICENSE_CREATE, entityType: 'software_license', entityId: created.id, after: licenseSnapshot(created) });
      return created;
    });
    return this.get(row.id, principal);
  }

  // ---- update ----------------------------------------------------------------------------------------------------------

  async update(id: string, dto: UpdateLicenseBody, principal: Principal, ifMatch?: number): Promise<Record<string, unknown>> {
    this.assertAdminAccount(dto.adminAccount);
    const row = await this.prisma.runInTx(async () => {
      const cur = await this.lock(id);
      if (ifMatch !== undefined && ifMatch !== cur.version) throw ApiError.conflict('The license was changed by someone else; reload and retry', { currentVersion: cur.version, ifMatch });
      if (cur.archivedAt) throw ApiError.businessRule('BR-LIC-ARCHIVED', 'An archived license is read-only');
      const errs: { field: string; message: string }[] = [];
      const data: Prisma.SoftwareLicenseUncheckedUpdateInput = {};
      const d = dto;
      if (d.seatsBought !== undefined && d.seatsBought < cur.seatsAssigned) {
        throw ApiError.conflict(`Seats bought cannot go below the ${cur.seatsAssigned} seats assigned (FR-LIC-012)`, { seatsAssigned: cur.seatsAssigned, seatsBought: d.seatsBought });
      }
      const type = d.licenseType ?? cur.licenseType;
      const cycle = d.billingCycle ?? cur.billingCycle;
      const currency = d.currency ?? cur.currency;
      if (d.licenseType && d.licenseType !== cur.licenseType) {
        // Switching to a single-holder type with a holder holding two seats would break BR-097.
        if (d.licenseType === 'PER_SEAT') {
          const dup = await this.db.$queryRaw<
            { n: bigint }[]
          >`SELECT count(*)::bigint AS n FROM (SELECT user_id FROM license_seats WHERE license_id = ${id}::uuid AND revoked_at IS NULL AND user_id IS NOT NULL GROUP BY user_id HAVING count(*) > 1) x`;
          if (Number(dup[0].n) > 0) errs.push({ field: 'licenseType', message: 'a person holds more than one open seat; revoke the extra seats first (BR-097)' });
        }
      }
      if (d.categoryId && d.categoryId !== cur.categoryId) data.categoryId = d.categoryId;
      const { ownerDepartmentId } = await this.refs(d);
      if (d.name !== undefined) data.name = d.name.trim();
      if (d.vendorId !== undefined) data.vendorId = d.vendorId;
      if (d.licenseType !== undefined) data.licenseType = d.licenseType;
      if (d.seatsBought !== undefined) data.seatsBought = d.seatsBought;
      if (d.costPerSeat !== undefined) data.costPerSeat = d.costPerSeat;
      if (d.currency !== undefined) data.currency = d.currency;
      if (currency === 'PKR') {
        if (cur.currency !== 'PKR' || d.currency) data.exchangeRateToPkr = '1';
        if (d.exchangeRateToPkr !== undefined && Number(d.exchangeRateToPkr) !== 1) errs.push({ field: 'exchangeRateToPkr', message: 'a PKR license has rate 1' });
      } else if (d.exchangeRateToPkr !== undefined) {
        data.exchangeRateToPkr = d.exchangeRateToPkr;
        data.exchangeRateDate = toDate(d.exchangeRateDate ?? this.today());
      } else if (cur.currency === 'PKR') {
        data.exchangeRateToPkr = await this.defaultRate();
        data.exchangeRateDate = toDate(this.today());
      }
      if (d.billingCycle !== undefined) data.billingCycle = d.billingCycle;
      if (d.startDate !== undefined) data.startDate = toDate(d.startDate) as Date;
      if (d.renewalDate !== undefined) data.renewalDate = toDate(d.renewalDate);
      const renewal = d.renewalDate !== undefined ? d.renewalDate : dateOnly(cur.renewalDate);
      if (cycle !== 'ONE_TIME' && !renewal) errs.push({ field: 'renewalDate', message: 'renewal date is required' });
      const start = d.startDate ?? dateOnly(cur.startDate);
      if (renewal && start && renewal < start) errs.push({ field: 'renewalDate', message: 'renewal date must be on or after the start date' });
      if (type === 'SERVER' && (d.seatsBought ?? cur.seatsBought) < 1) errs.push({ field: 'seatsBought', message: 'a server license has at least one seat' });
      if (d.autoRenew !== undefined) data.autoRenew = d.autoRenew;
      if (d.ownerId !== undefined) {
        data.ownerId = d.ownerId;
        if (d.costDepartmentId === undefined && !cur.costDepartmentId && ownerDepartmentId) data.costDepartmentId = ownerDepartmentId;
      }
      if (d.costDepartmentId !== undefined) data.costDepartmentId = d.costDepartmentId;
      if (d.adminAccount !== undefined) data.adminAccount = d.adminAccount?.trim() || null;
      if (d.notes !== undefined) data.notes = d.notes;
      if (d.customFields !== undefined || (d.categoryId && d.categoryId !== cur.categoryId)) {
        data.customFields = (await this.customFields.validate(d.categoryId ?? cur.categoryId, 'LICENSE', d.customFields ?? (cur.customFields as Record<string, unknown>), {
          existing: cur.customFields as Record<string, unknown>,
        })) as Prisma.InputJsonValue;
      }
      if (errs.length) throw ApiError.validation(errs);
      if (cur.status === 'EXPIRED' && renewal && renewal >= this.today() && d.renewalDate !== undefined) data.status = 'ACTIVE';
      if (Object.keys(data).length === 0) return cur;
      const updated = await this.db.softwareLicense.update({ where: { id }, data: { ...data, version: { increment: 1 } }, include: LICENSE_INCLUDE });
      const before = licenseSnapshot(cur);
      const after = licenseSnapshot(updated);
      const keys = Object.keys(after).filter((k) => JSON.stringify(before[k]) !== JSON.stringify(after[k]));
      await this.audit.record({
        action: AuditAction.LICENSE_UPDATE,
        entityType: 'software_license',
        entityId: id,
        reason: dto.reason ?? null,
        before: Object.fromEntries(keys.map((k) => [k, before[k]])),
        after: { ...Object.fromEntries(keys.map((k) => [k, after[k]])), version: updated.version },
      });
      return updated;
    });
    return this.get(row.id, principal);
  }

  async archive(id: string, reason: string, principal: Principal): Promise<Record<string, unknown>> {
    await this.prisma.runInTx(async () => {
      const cur = await this.lock(id);
      if (cur.archivedAt) return;
      const open = await this.db.licenseSeat.count({ where: { licenseId: id, revokedAt: null } });
      if (open > 0) throw new ApiError('IN_USE', `${cur.name} still has ${open} open seat${open === 1 ? '' : 's'}; revoke them first`, { openSeats: open });
      const pending = await this.db.licenseRenewal.count({ where: { licenseId: id, status: 'PENDING_APPROVAL' } });
      if (pending > 0) throw new ApiError('IN_USE', 'A renewal is waiting for approval; cancel or decide it first', { pendingRenewals: pending });
      const now = this.clock.now();
      await this.db.softwareLicense.update({ where: { id }, data: { archivedAt: now, version: { increment: 1 } } });
      await this.audit.record({
        action: AuditAction.LICENSE_ARCHIVE,
        entityType: 'software_license',
        entityId: id,
        reason,
        before: { archivedAt: null },
        after: { archivedAt: now.toISOString() },
      });
    });
    return this.get(id, principal);
  }

  /** The owner and the people with IT or Finance duty to tell about a license (renewal alerts, FR-LIC-014). */
  async renewalRecipients(licenseId: string): Promise<string[]> {
    const lic = await this.db.softwareLicense.findUnique({ where: { id: licenseId }, select: { ownerId: true, owner: { select: { status: true } } } });
    const ids = new Set<string>();
    if (lic?.ownerId && lic.owner?.status !== 'INACTIVE') ids.add(lic.ownerId);
    if (ids.size === 0) for (const id of await this.holdersOf(['IT_ASSET_MANAGER'])) ids.add(id);
    return [...ids];
  }

  async holdersOf(roleCodes: string[]): Promise<string[]> {
    const rows = await this.db.$queryRaw<{ id: string }[]>`
      SELECT DISTINCT u.id::text AS id FROM users u
      JOIN user_roles ur ON ur.user_id = u.id JOIN roles r ON r.id = ur.role_id
      WHERE r.code = ANY(${roleCodes}) AND r.archived_at IS NULL AND u.status <> 'INACTIVE'`;
    return rows.map((r) => r.id);
  }

  /** Date `n` days after today, `YYYY-MM-DD`, for lead windows. */
  inDays(n: number): string {
    return addDays(this.today(), n);
  }
}
