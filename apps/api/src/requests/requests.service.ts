import { assertFormComplete, cleanFormData } from './request-form';
import { Inject, Injectable } from '@nestjs/common';
import type { Prisma, RequestKind, RequestStatus } from '@prisma/client';
import { AssetLifecycle } from '../assets/asset-lifecycle.service';
import { canManageCategory } from '../assets/asset-scope';
import { ApprovalEngine } from '../approvals/approval-engine.service';
import { ApprovalNotifier } from '../approvals/approval-notifier';
import { ApprovalQueries } from '../approvals/approval-queries.service';
import { APPROVAL_INCLUDE, toApprovalView } from '../approvals/approval-view';
import { bool, isoDate, oneOf, parseListQuery } from '../approvals/list-query';
import { AuditAction } from '../audit/audit-actions';
import { AuditService } from '../audit/audit.service';
import { scopeFor } from '../auth/scope';
import { ApiError } from '../common/api-error';
import { ClockService } from '../common/clock.service';
import { Page, parseSort, toPage } from '../common/pagination';
import type { Principal } from '../common/permissions';
import { AuditActor, RequestContext } from '../common/request-context.service';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { RequestCosts } from './request-costs.service';
import { FINAL_STATUSES, SYSTEM_ONLY_REQUEST_TYPES, cancelDecision, lineProblems, requestValue } from './request-rules';
import { STOCK_ISSUE_PORT, StockIssuePort } from './request-ports';
import { REQUEST_DETAIL_INCLUDE, REQUEST_LIST_INCLUDE, RequestDetailView, toRequestDetailView, toRequestListView } from './request-view';
import type { CancelRequestBody, CreateRequestBody, LineCostBody, RequestLineBody, UpdateRequestBody } from './requests.dto';

export const REQ_READ = 'requests.read';
export const REQ_CREATE = 'requests.create';
export const REQ_ONBEHALF = 'requests.create.onbehalf';
export const REQ_FULFIL = 'requests.fulfil';
export const REPORTS_FINANCE = 'reports.finance';

const SORTS = ['createdAt', 'number', 'estimatedValue', 'status', 'submittedAt'] as const;
const KINDS = ['NEW_ITEM', 'REPLACEMENT', 'RETURN', 'FAULT', 'CONSUMABLE', 'LICENSE', 'LOAN', 'TRANSFER'] as const;
const STATUSES = ['DRAFT', 'SUBMITTED', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'IN_FULFILMENT', 'COMPLETED', 'CANCELLED'] as const;

/** Request CRUD, submit, cancel, line costs and comments (SRS 3.7). Approval is the ApprovalEngine's; fulfilment is RequestFulfilment's. */
@Injectable()
export class RequestsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly clock: ClockService,
    private readonly ctx: RequestContext,
    private readonly settings: SettingsService,
    private readonly engine: ApprovalEngine,
    private readonly queries: ApprovalQueries,
    private readonly notifier: ApprovalNotifier,
    private readonly costs: RequestCosts,
    private readonly life: AssetLifecycle,
    @Inject(STOCK_ISSUE_PORT) private readonly stock: StockIssuePort,
  ) {}

  private get db() {
    return this.prisma.client;
  }

  // ---------------------------------------------------------------------------------------------------- access

  /** The Prisma where of what the caller may read: scope OWN, TEAM or ALL, plus every request they approve or may approve for (FR-REQ-046). */
  private async readWhere(principal: Principal): Promise<Prisma.RequestWhereInput> {
    const me = principal.userId;
    const scope = scopeFor(principal, REQ_READ);
    const approverIds = await this.queries.visibleSubjectIds('REQUEST', me);
    const ors: Prisma.RequestWhereInput[] = [];
    if (scope === 'ALL') return {};
    if (scope === 'TEAM') ors.push({ OR: [{ requesterId: me }, { beneficiaryId: me }, { createdById: me }, { requester: { managerId: me } }] });
    else if (scope === 'OWN') ors.push({ OR: [{ requesterId: me }, { beneficiaryId: me }, { createdById: me }] });
    if (approverIds.length) ors.push({ id: { in: approverIds } });
    return ors.length ? { OR: ors } : { id: { in: [] } };
  }

  /** Reads one request inside the caller's reach or throws 404, never 403 (FR-AUTH-013). */
  private async readable(id: string, principal: Principal) {
    const row = await this.db.request.findFirst({ where: { AND: [{ id }, await this.readWhere(principal)] }, include: REQUEST_DETAIL_INCLUDE });
    if (!row) throw ApiError.notFound('Request');
    return row;
  }

  private isOwner(r: { requesterId: string; createdById: string }, principal: Principal): boolean {
    return r.requesterId === principal.userId || r.createdById === principal.userId;
  }

  private actorFor(principal: Principal, onBehalfOfId: string | null): AuditActor {
    const base = this.ctx.actor ?? { type: 'USER' as const, id: principal.userId, name: principal.name, sessionId: principal.sessionId };
    return { ...base, onBehalfOfId };
  }

  // ---------------------------------------------------------------------------------------------------- read

  /** GET /request-types: the types a request can be raised from (filters: kind, active). Open to every signed-in user. */
  async listTypes(raw: Record<string, unknown>): Promise<
    Page<{
      id: string;
      code: string;
      name: string;
      kind: RequestKind;
      approvalSubject: string;
      formSchema: unknown;
      requiresApproval: boolean;
      allowUrgent: boolean;
      description: string | null;
      active: boolean;
    }>
  > {
    const q = parseListQuery(raw, ['kind', 'active']);
    const kind = oneOf('kind', q.filter.kind, KINDS);
    const active = bool('active', q.filter.active) ?? true;
    const where: Prisma.RequestTypeWhereInput = {
      approvalSubject: 'REQUEST',
      ...(kind ? { kind: { in: kind as RequestKind[] } } : {}),
      ...(active ? { archivedAt: null } : { archivedAt: { not: null } }),
    };
    const [rows, total] = await Promise.all([
      this.db.requestType.findMany({ where, orderBy: [{ name: 'asc' }, { id: 'asc' }], skip: q.page.skip, take: q.page.take }),
      this.db.requestType.count({ where }),
    ]);
    return toPage(
      rows.map((t) => ({
        id: t.id,
        code: t.code,
        name: t.name,
        kind: t.kind,
        approvalSubject: t.approvalSubject,
        formSchema: t.formSchema,
        requiresApproval: t.requiresApproval,
        allowUrgent: t.allowUrgent,
        description: t.description,
        active: t.archivedAt === null,
      })),
      total,
      q.page,
    );
  }

  async list(raw: Record<string, unknown>, principal: Principal): Promise<Page<ReturnType<typeof toRequestListView>>> {
    const q = parseListQuery(raw, ['kind', 'status', 'requesterId', 'urgent', 'createdFrom', 'createdTo']);
    const kind = oneOf('kind', q.filter.kind, KINDS);
    const status = oneOf('status', q.filter.status, STATUSES);
    const urgent = bool('urgent', q.filter.urgent);
    const from = isoDate('createdFrom', q.filter.createdFrom);
    const to = isoDate('createdTo', q.filter.createdTo, true);
    for (const id of q.filter.requesterId ?? []) if (!/^[0-9a-f-]{36}$/i.test(id)) throw new ApiError('INVALID_FILTER', 'requesterId must be a user id', { field: 'requesterId' });
    const sort = parseSort(q.sort, SORTS, [{ field: 'createdAt', direction: 'desc' }]);
    const and: Prisma.RequestWhereInput[] = [await this.readWhere(principal)];
    if (kind) and.push({ kind: { in: kind as RequestKind[] } });
    if (status) and.push({ status: { in: status as RequestStatus[] } });
    if (q.filter.requesterId) and.push({ requesterId: { in: q.filter.requesterId } });
    if (urgent !== undefined) and.push({ urgent });
    if (from || to) and.push({ createdAt: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } });
    if (q.q) {
      const n = /^\d+$/.test(q.q) ? Number(q.q) : null;
      and.push({
        OR: [...(n !== null && n < 2_000_000_000 ? [{ number: n }] : []), { reason: { contains: q.q, mode: 'insensitive' } }, { requester: { name: { contains: q.q, mode: 'insensitive' } } }],
      });
    }
    const where: Prisma.RequestWhereInput = { AND: and };
    const [rows, total] = await Promise.all([
      this.db.request.findMany({ where, include: REQUEST_LIST_INCLUDE, orderBy: [...sort.map((s) => ({ [s.field]: s.direction })), { id: 'asc' as const }], skip: q.page.skip, take: q.page.take }),
      this.db.request.count({ where }),
    ]);
    // Who the request waits on: the current live step of each pending request, in one query.
    const waiting = await this.db.approval.findMany({
      where: { subjectType: 'REQUEST', subjectId: { in: rows.filter((r) => r.status === 'PENDING_APPROVAL').map((r) => r.id) }, status: { in: ['PENDING', 'ESCALATED'] }, activatedAt: { not: null } },
      select: { subjectId: true, stepOrder: true, approver: { select: { id: true, name: true } } },
      orderBy: [{ stepOrder: 'asc' }, { attempt: 'desc' }],
    });
    const current = new Map<string, { id: string; name: string }>();
    for (const w of waiting) if (!current.has(w.subjectId)) current.set(w.subjectId, w.approver);
    return toPage(
      rows.map((r) => ({ ...toRequestListView(r), currentApprover: current.get(r.id) ?? null })),
      total,
      q.page,
    );
  }

  async get(id: string, principal: Principal): Promise<RequestDetailView> {
    const row = await this.readable(id, principal);
    const view = await this.detailOf(row);
    // Per line: can this person hand the item over? A category can be limited to one role (FR-AST-004). The screen hides the
    // buttons the API would refuse.
    const byId = new Map(row.requestLinesByRequest.map((l) => [l.id, l]));
    const roleNames = new Map((await this.db.role.findMany({ select: { code: true, name: true } })).map((r) => [r.code, r.name]));
    const lines = await Promise.all(
      view.lines.map(async (l) => {
        const src = byId.get(l.id);
        const model = src?.asset?.itemModel ?? src?.itemModel ?? null;
        const consumable = !src?.asset && !!src?.itemModel && !src.itemModel.isSerialised && src.itemModel.category.kind === 'CONSUMABLE';
        if (!model || consumable) return { ...l, canHandle: true, managedBy: null as string | null, managedByName: null as string | null, consumable };
        const role = await this.life.managingRole(model.categoryId);
        return { ...l, canHandle: canManageCategory(principal, role), managedBy: role, managedByName: role ? (roleNames.get(role) ?? role) : null, consumable: false };
      }),
    );
    return { ...view, lines };
  }

  private async detailOf(row: Awaited<ReturnType<RequestsService['readable']>>): Promise<RequestDetailView> {
    const steps = await this.db.approval.findMany({ where: { subjectType: 'REQUEST', subjectId: row.id }, include: APPROVAL_INCLUDE, orderBy: [{ stepOrder: 'asc' }, { attempt: 'asc' }] });
    return toRequestDetailView(row, steps.map(toApprovalView));
  }

  /** Re-reads a request for the response after a write, without the scope filter (the caller just acted on it). */
  async detailById(id: string): Promise<RequestDetailView> {
    const row = await this.db.request.findUniqueOrThrow({ where: { id }, include: REQUEST_DETAIL_INCLUDE });
    return this.detailOf(row);
  }

  // ---------------------------------------------------------------------------------------------------- lines

  /** Checks every line against the kind and the catalogue; returns rows with the server-set cost (FR-REQ-045). */
  private async prepareLines(
    kind: RequestKind,
    lines: RequestLineBody[],
    requesterId: string,
  ): Promise<{ itemModelId: string | null; softwareLicenseId: string | null; assetId: string | null; quantity: number; estimatedUnitCost: string; note: string | null }[]> {
    const errors: { field: string; message: string }[] = [];
    lines.forEach((l, i) => lineProblems(kind, l).forEach((message) => errors.push({ field: `lines[${i}]`, message })));
    if (errors.length) throw ApiError.validation(errors);
    const itemIds = [...new Set(lines.map((l) => l.itemModelId).filter((x): x is string => !!x))];
    const licenseIds = [...new Set(lines.map((l) => l.softwareLicenseId).filter((x): x is string => !!x))];
    const assetIds = [...new Set(lines.map((l) => l.assetId).filter((x): x is string => !!x))];
    const [models, licenses, assets] = await Promise.all([
      this.db.itemModel.findMany({ where: { id: { in: itemIds } }, select: { id: true, isRequestable: true, archivedAt: true, name: true } }),
      this.db.softwareLicense.findMany({ where: { id: { in: licenseIds } }, select: { id: true, archivedAt: true, name: true, status: true } }),
      this.db.asset.findMany({ where: { id: { in: assetIds } }, select: { id: true, tag: true, currentHolderId: true } }),
    ]);
    // A RETURN line may name a license: the requester must hold an open seat of it (the seat is what comes back).
    const heldSeats =
      kind === 'RETURN' && licenseIds.length ? await this.db.licenseSeat.findMany({ where: { userId: requesterId, revokedAt: null, licenseId: { in: licenseIds } }, select: { licenseId: true } }) : [];
    const heldSeatLicenseIds = new Set(heldSeats.map((x) => x.licenseId));
    // The same asset or license twice in one request is a mistake, not two things to hand over.
    const seenTargets = new Set<string>();
    lines.forEach((l, i) => {
      const target = l.assetId ?? l.softwareLicenseId;
      if (!target) return;
      if (seenTargets.has(target)) errors.push({ field: `lines[${i}]`, message: 'the same asset or license is already on another line' });
      seenTargets.add(target);
    });
    lines.forEach((l, i) => {
      if (l.itemModelId) {
        const m = models.find((x) => x.id === l.itemModelId);
        if (!m || m.archivedAt) errors.push({ field: `lines[${i}].itemModelId`, message: 'item model not found' });
        else if (!m.isRequestable && kind !== 'RETURN') errors.push({ field: `lines[${i}].itemModelId`, message: `${m.name} cannot be requested` });
      }
      if (l.softwareLicenseId) {
        const s = licenses.find((x) => x.id === l.softwareLicenseId);
        if (!s || s.archivedAt) errors.push({ field: `lines[${i}].softwareLicenseId`, message: 'license not found' });
        else if (kind === 'LICENSE' && s.status !== 'ACTIVE') errors.push({ field: `lines[${i}].softwareLicenseId`, message: `${s.name} is ${s.status.toLowerCase()} and cannot be requested` });
        else if (kind === 'RETURN' && !heldSeatLicenseIds.has(s.id)) errors.push({ field: `lines[${i}].softwareLicenseId`, message: `the requester holds no seat of ${s.name}` });
      }
      if (l.assetId) {
        const a = assets.find((x) => x.id === l.assetId);
        // One message for an unknown item and for an item that someone else holds: it must not confirm that a tag exists.
        const unavailable = `Line ${i + 1}: this item is not available for the request`;
        if (!a) errors.push({ field: `lines[${i}].assetId`, message: unavailable });
        else if ((kind === 'RETURN' || kind === 'TRANSFER') && a.currentHolderId !== requesterId) errors.push({ field: `lines[${i}].assetId`, message: unavailable });
      }
    });
    if (errors.length) throw ApiError.validation(errors);
    const out = [];
    for (const l of lines) {
      out.push({
        itemModelId: l.itemModelId ?? null,
        softwareLicenseId: l.softwareLicenseId ?? null,
        assetId: l.assetId ?? null,
        quantity: l.quantity,
        // The client value, if any, is dropped on purpose: the server sets the cost.
        estimatedUnitCost: await this.costs.unitCost(kind, l),
        note: l.note ?? null,
      });
    }
    return out;
  }

  private async resolveRequester(body: { requesterId?: string; beneficiaryId?: string | null }, principal: Principal): Promise<{ requesterId: string; beneficiaryId: string }> {
    const requesterId = body.requesterId ?? principal.userId;
    if (requesterId === principal.userId && !principal.permissions.has(REQ_CREATE)) {
      throw ApiError.forbidden('Raising a request for yourself needs requests.create', { required: [REQ_CREATE] }).withDenied({
        action: 'request.create',
        entityType: 'request',
        input: { requesterId },
      });
    }
    if (requesterId !== principal.userId && !principal.permissions.has(REQ_ONBEHALF)) {
      throw ApiError.forbidden('Raising a request for another user needs requests.create.onbehalf', { required: [REQ_ONBEHALF] }).withDenied({
        action: 'request.create',
        entityType: 'request',
        input: { requesterId },
      });
    }
    const ids = [...new Set([requesterId, body.beneficiaryId ?? requesterId])];
    const users = await this.db.user.findMany({ where: { id: { in: ids } }, select: { id: true, status: true } });
    for (const id of ids) {
      const u = users.find((x) => x.id === id);
      if (!u) throw ApiError.validation([{ field: id === requesterId ? 'requesterId' : 'beneficiaryId', message: 'user not found' }]);
      if (u.status === 'INACTIVE') throw ApiError.validation([{ field: id === requesterId ? 'requesterId' : 'beneficiaryId', message: 'the user is inactive' }]);
    }
    return { requesterId, beneficiaryId: body.beneficiaryId ?? requesterId };
  }

  /**
   * FR-ASG-043: a TRANSFER request names a receiving person or a receiving location, not both. Other kinds name no location.
   * A person target is `beneficiaryId` (it defaults to the requester, which is no real target).
   */
  private async assertTransferTarget(kind: string, requesterId: string, o: { beneficiaryId?: string | null; toLocationId?: string | null }): Promise<void> {
    if (!o.toLocationId) return;
    if (kind !== 'TRANSFER') throw ApiError.validation([{ field: 'toLocationId', message: 'only a transfer request names a receiving location' }]);
    if (o.beneficiaryId && o.beneficiaryId !== requesterId) throw ApiError.validation([{ field: 'toLocationId', message: 'name a receiving person or a receiving location, not both' }]);
    const loc = await this.db.location.findUnique({ where: { id: o.toLocationId }, select: { archivedAt: true } });
    if (!loc || loc.archivedAt) throw ApiError.validation([{ field: 'toLocationId', message: 'location not found or archived' }]);
  }

  private async assertUrgent(urgent: boolean | undefined, urgentReason: string | null | undefined, allowUrgent: boolean): Promise<void> {
    if (!urgent) return;
    if (!allowUrgent) throw ApiError.businessRule('URGENT_NOT_ALLOWED', 'This request type cannot be raised as urgent');
    if (!urgentReason || urgentReason.trim().length < 10) throw ApiError.validation([{ field: 'urgentReason', message: 'A reason is required for an urgent request. Use 10 to 500 characters.' }]);
  }

  // ---------------------------------------------------------------------------------------------------- create, patch

  /** POST /requests: a DRAFT, or with `submit` true a request already PENDING_APPROVAL with its chain saved, in one transaction. */
  async create(body: CreateRequestBody, principal: Principal): Promise<RequestDetailView> {
    const type = await this.db.requestType.findFirst({ where: { id: body.requestTypeId, archivedAt: null } });
    if (!type) throw ApiError.validation([{ field: 'requestTypeId', message: 'request type not found' }]);
    if (type.approvalSubject !== 'REQUEST') throw ApiError.validation([{ field: 'requestTypeId', message: 'this type is not a request type' }]);
    if (SYSTEM_ONLY_REQUEST_TYPES.includes(type.code)) throw ApiError.validation([{ field: 'requestTypeId', message: 'only the system makes a request of this type (start a joiner event instead)' }]);
    await this.assertUrgent(body.urgent, body.urgentReason, type.allowUrgent);
    const who = await this.resolveRequester(body, principal);
    await this.assertTransferTarget(type.kind, who.requesterId, { beneficiaryId: body.beneficiaryId, toLocationId: body.toLocationId });
    const lines = await this.prepareLines(type.kind, body.lines, who.requesterId);
    const id = await this.prisma.runInTx(async () => {
      const created = await this.db.request.create({
        data: {
          requestTypeId: type.id,
          kind: type.kind,
          status: 'DRAFT',
          requesterId: who.requesterId,
          beneficiaryId: who.beneficiaryId,
          toLocationId: body.toLocationId ?? null,
          createdById: principal.userId,
          reason: body.reason.trim(),
          urgent: body.urgent ?? false,
          urgentReason: body.urgent ? body.urgentReason!.trim() : null,
          formData: cleanFormData(type.formSchema, body.formData, false) as Prisma.InputJsonValue,
          estimatedValue: requestValue(lines.map((l) => ({ quantity: l.quantity, unitCost: l.estimatedUnitCost }))),
          requestLinesByRequest: { create: lines },
        },
        select: { id: true, number: true },
      });
      await this.audit.record({
        action: AuditAction.REQUEST_CREATE,
        entityType: 'request',
        entityId: created.id,
        after: { number: created.number, kind: type.kind, requestType: type.code, requesterId: who.requesterId, createdById: principal.userId, urgent: body.urgent ?? false, lines: lines.length },
        actor: this.actorFor(principal, who.requesterId !== principal.userId ? who.requesterId : null),
      });
      if (body.submit) await this.submitIn(created.id, principal);
      return created.id;
    });
    return this.detailById(id);
  }

  /** PATCH /requests/{id}: a DRAFT only (409 INVALID_TRANSITION otherwise), by its requester or creator. */
  async update(id: string, body: UpdateRequestBody, principal: Principal, ifMatch?: number): Promise<RequestDetailView> {
    await this.prisma.runInTx(async () => {
      await this.db.$queryRaw`SELECT id FROM requests WHERE id = ${id}::uuid FOR UPDATE`;
      const row = await this.readable(id, principal);
      if (!this.isOwner(row, principal)) throw ApiError.forbidden('Only the requester can change this request');
      if (row.status !== 'DRAFT') throw new ApiError('INVALID_TRANSITION', `Only a DRAFT request can be changed (it is ${row.status})`, { from: row.status, allowed: ['DRAFT'] });
      if (ifMatch !== undefined && ifMatch !== row.version) throw ApiError.conflict('The request was changed by someone else', { version: row.version });
      const data: Prisma.RequestUncheckedUpdateInput = { version: { increment: 1 } };
      const urgent = body.urgent ?? row.urgent;
      const urgentReason = body.urgentReason === undefined ? row.urgentReason : body.urgentReason;
      await this.assertUrgent(urgent, urgentReason, row.requestType.allowUrgent);
      if (body.reason !== undefined) data.reason = body.reason.trim();
      if (body.urgent !== undefined || body.urgentReason !== undefined) {
        data.urgent = urgent;
        data.urgentReason = urgent ? (urgentReason ?? null) : null;
      }
      if (body.formData !== undefined) data.formData = cleanFormData(row.requestType.formSchema, body.formData, false) as Prisma.InputJsonValue;
      if (body.beneficiaryId !== undefined) {
        const b = body.beneficiaryId ?? row.requesterId;
        const u = await this.db.user.findUnique({ where: { id: b }, select: { status: true } });
        if (!u || u.status === 'INACTIVE') throw ApiError.validation([{ field: 'beneficiaryId', message: 'the user was not found or is inactive' }]);
        data.beneficiaryId = b;
      }
      if (body.toLocationId !== undefined || body.beneficiaryId !== undefined) {
        const toLocationId = body.toLocationId === undefined ? row.toLocationId : body.toLocationId;
        const beneficiaryId = body.beneficiaryId === undefined ? row.beneficiaryId : body.beneficiaryId;
        await this.assertTransferTarget(row.kind, row.requesterId, { beneficiaryId, toLocationId });
        if (body.toLocationId !== undefined) data.toLocationId = body.toLocationId;
      }
      if (body.lines) {
        const lines = await this.prepareLines(row.kind, body.lines, row.requesterId);
        await this.db.requestLine.deleteMany({ where: { requestId: id } });
        await this.db.requestLine.createMany({ data: lines.map((l) => ({ ...l, requestId: id })) });
        data.estimatedValue = requestValue(lines.map((l) => ({ quantity: l.quantity, unitCost: l.estimatedUnitCost })));
      }
      const changed = Object.keys(body).filter((k) => (body as Record<string, unknown>)[k] !== undefined);
      await this.db.request.update({ where: { id }, data });
      await this.audit.record({
        action: AuditAction.REQUEST_UPDATE,
        entityType: 'request',
        entityId: id,
        before: { reason: row.reason, urgent: row.urgent, lines: row.requestLinesByRequest.length, estimatedValue: row.estimatedValue.toFixed(2) },
        after: { changed, ...(body.reason !== undefined ? { reason: body.reason } : {}), ...(body.lines ? { lines: body.lines.length } : {}) },
      });
    });
    return this.detailById(id);
  }

  // ---------------------------------------------------------------------------------------------------- submit

  async submit(id: string, principal: Principal): Promise<RequestDetailView> {
    await this.prisma.runInTx(() => this.submitIn(id, principal));
    return this.detailById(id);
  }

  /** Submit inside the caller's transaction: DRAFT, SUBMITTED, then the saved chain (PENDING_APPROVAL) or APPROVED when the type needs no approval. */
  private async submitIn(id: string, principal: Principal): Promise<void> {
    const now = this.clock.now();
    await this.db.$queryRaw`SELECT id FROM requests WHERE id = ${id}::uuid FOR UPDATE`;
    const row = await this.readable(id, principal);
    if (!this.isOwner(row, principal)) {
      throw ApiError.forbidden('Only the requester can submit this request').withDenied({ action: 'request.submit', entityType: 'request', entityId: id, input: {} });
    }
    if (row.status !== 'DRAFT') throw new ApiError('INVALID_TRANSITION', `Only a DRAFT request can be submitted (it is ${row.status})`, { from: row.status, to: 'SUBMITTED', allowed: ['DRAFT'] });
    if (row.requestLinesByRequest.length === 0) throw ApiError.validation([{ field: 'lines', message: 'a request needs at least one line' }]);
    assertFormComplete(row.requestType.formSchema, row.formData);
    if (row.kind === 'TRANSFER' && !row.toLocationId && (!row.beneficiaryId || row.beneficiaryId === row.requesterId)) {
      throw ApiError.validation([{ field: 'beneficiaryId', message: 'a transfer request needs a receiving person or a receiving location' }]);
    }
    const value = requestValue(row.requestLinesByRequest.map((l) => ({ quantity: Number(l.quantity), unitCost: l.estimatedUnitCost.toFixed(2) })));
    const moved = await this.db.request.updateMany({ where: { id, status: 'DRAFT' }, data: { status: 'SUBMITTED', submittedAt: now, estimatedValue: value, version: { increment: 1 } } });
    if (moved.count !== 1) throw ApiError.conflict('The request changed while it was being submitted');

    let chain: ReturnType<ApprovalEngine['chainAuditShape']> | null = null;
    let firstApproverId: string | null = null;
    if (row.requestType.requiresApproval) {
      const res = await this.engine.submit('REQUEST', id);
      chain = this.engine.chainAuditShape(res.plan);
      firstApproverId = res.plan.steps.find((s) => s.status === 'PENDING')?.approverId ?? null;
    } else {
      await this.db.request.update({ where: { id }, data: { status: 'APPROVED', decidedAt: now, version: { increment: 1 } } });
    }
    if (row.urgent) {
      const holders = await this.notifier.holdersOf(['IT_ASSET_MANAGER', 'ADMIN_STORE']);
      const recipients = [...new Set([...holders, ...(firstApproverId ? [firstApproverId] : [])])].filter((u) => u !== row.requesterId);
      await this.notifier.notify(
        recipients.map((userId) => ({
          userId,
          type: 'URGENT_REQUEST' as const,
          title: 'Urgent request',
          message: `Urgent: ${row.number} from ${row.requester.name}. Reason: ${row.urgentReason ?? ''}`,
          key: id,
          link: `/requests/${id}`,
          entityType: 'request',
          entityId: id,
        })),
      );
    }
    const onBehalf = row.createdById !== row.requesterId;
    await this.audit.record({
      action: AuditAction.REQUEST_SUBMIT,
      entityType: 'request',
      entityId: id,
      before: { status: 'DRAFT' },
      after: {
        number: row.number,
        status: row.requestType.requiresApproval ? 'PENDING_APPROVAL' : 'APPROVED',
        preApproved: !row.requestType.requiresApproval,
        urgent: row.urgent,
        estimatedValue: value,
        requesterId: row.requesterId,
        createdById: row.createdById,
        onBehalf,
        chain,
      },
      actor: this.actorFor(principal, onBehalf ? row.requesterId : null),
    });
  }

  // ---------------------------------------------------------------------------------------------------- cancel

  /** POST /requests/{id}/cancel (FR-REQ-005, FR-REQ-006). */
  async cancel(id: string, body: CancelRequestBody, principal: Principal): Promise<RequestDetailView & { toReturn: { assetId: string; assetTag: string; assignmentId: string }[] }> {
    const reason = body.reason?.trim() || null;
    const toReturn = await this.prisma.runInTx(async () => {
      const now = this.clock.now();
      await this.db.$queryRaw`SELECT id FROM requests WHERE id = ${id}::uuid FOR UPDATE`;
      const row = await this.readable(id, principal);
      const decision = cancelDecision(row.status, { isRequester: this.isOwner(row, principal), holdsFulfil: principal.permissions.has(REQ_FULFIL) });
      if (!decision.ok) {
        throw new ApiError(decision.code, decision.message, { status: row.status }).withDenied({ action: 'request.cancel', entityType: 'request', entityId: id, input: { status: row.status } });
      }
      if (decision.reasonRequired && (!reason || reason.length < 10 || reason.length > 1000)) {
        throw ApiError.validation([{ field: 'reason', message: 'A reason is required to cancel. Use 10 to 1,000 characters.' }]);
      }
      if (reason && reason.length > 1000) throw ApiError.validation([{ field: 'reason', message: 'reason is at most 1,000 characters' }]);
      // Whichever update wins `WHERE status = <what we read>` stands; the other gets 409 (alternative flow 3).
      const won = await this.db.request.updateMany({
        where: { id, status: row.status },
        data: { status: 'CANCELLED', cancelledAt: now, cancelledById: principal.userId, cancelReason: reason ?? 'Cancelled by the requester', version: { increment: 1 } },
      });
      if (won.count !== 1) throw ApiError.conflict('The request changed at the same moment; reload it and try again', { status: row.status });
      const cancelledSteps = await this.engine.cancelOpen('REQUEST', id);
      await this.db.loanReservation.updateMany({ where: { requestId: id, status: { in: ['WAITING', 'OFFERED'] } }, data: { status: 'CANCELLED' } });

      // FR-REQ-005: a cancel releases every asset the lines hold.
      const held = await this.db.requestLine.findMany({ where: { requestId: id, assetId: { not: null }, fulfilledQuantity: 0 }, select: { id: true, asset: { select: { tag: true } } } });
      if (held.length && (row.kind === 'NEW_ITEM' || row.kind === 'REPLACEMENT')) {
        await this.db.requestLine.updateMany({ where: { id: { in: held.map((l) => l.id) } }, data: { assetId: null } });
      }
      const released = row.kind === 'NEW_ITEM' || row.kind === 'REPLACEMENT' ? held.map((l) => l.asset?.tag).filter(Boolean) : [];
      let reversed: string[] = [];
      let items: { assetId: string; assetTag: string; assignmentId: string }[] = [];
      if (row.status === 'IN_FULFILMENT') {
        const issued = await this.db.stockMovement.count({ where: { requestId: id, type: 'ISSUE' } });
        if (issued > 0) reversed = (await this.stock.reverseIssues({ requestId: id, performedById: principal.userId, reason: reason ?? 'Request cancelled' })).movementIds;
        const open = await this.db.assignment.findMany({ where: { requestId: id, returnedAt: null }, select: { id: true, assetId: true, asset: { select: { tag: true } } } });
        items = open.map((a) => ({ assignmentId: a.id, assetId: a.assetId, assetTag: a.asset.tag }));
      }
      if (row.requesterId !== principal.userId) {
        await this.notifier.notify({
          userId: row.requesterId,
          type: 'REQUEST_DECIDED',
          title: `Request ${row.number} cancelled`,
          message: `Your request ${row.number} was cancelled by ${principal.name}.${reason ? ` ${reason}` : ''}`,
          key: `${id}:CANCELLED`,
          link: `/requests/${id}`,
          entityType: 'request',
          entityId: id,
        });
      }
      await this.audit.record({
        action: AuditAction.REQUEST_CANCEL,
        entityType: 'request',
        entityId: id,
        reason: decision.byFulfiller ? reason : (reason ?? undefined),
        before: { status: row.status },
        after: {
          status: 'CANCELLED',
          byFulfiller: decision.byFulfiller,
          cancelledApprovals: cancelledSteps,
          stockMovementsReversed: reversed,
          heldAssetsReleased: released,
          itemsToReturn: items.map((i) => i.assetTag),
        },
      });
      return items;
    });
    return { ...(await this.detailById(id)), toReturn };
  }

  // ---------------------------------------------------------------------------------------------------- line cost

  /** PATCH /requests/{id}/lines/{lineId}/cost (FR-REQ-045): requests.fulfil or reports.finance, with a reason, audited before and after. */
  async updateLineCost(id: string, lineId: string, body: LineCostBody, principal: Principal) {
    return this.prisma.runInTx(async () => {
      const req = await this.db.request.findUnique({ where: { id }, select: { id: true, status: true, number: true, estimatedValue: true } });
      const line = await this.db.requestLine.findFirst({ where: { id: lineId, requestId: id } });
      if (!req || !line) throw ApiError.notFound('Request line');
      if ((FINAL_STATUSES as readonly string[]).includes(req.status)) {
        throw new ApiError('INVALID_TRANSITION', `The request is ${req.status}; its costs can no longer change`, { status: req.status });
      }
      const reason = body.reason.trim();
      const updated = await this.db.requestLine.update({ where: { id: lineId }, data: { estimatedUnitCost: body.estimatedUnitCost } });
      const all = await this.db.requestLine.findMany({ where: { requestId: id }, select: { quantity: true, estimatedUnitCost: true } });
      const value = requestValue(all.map((l) => ({ quantity: Number(l.quantity), unitCost: l.estimatedUnitCost.toFixed(2) })));
      await this.db.request.update({ where: { id }, data: { estimatedValue: value, version: { increment: 1 } } });
      await this.audit.record({
        action: AuditAction.REQUEST_ESTIMATE_UPDATE,
        entityType: 'request',
        entityId: id,
        reason,
        before: { lineId, estimatedUnitCost: line.estimatedUnitCost.toFixed(2), estimatedValue: req.estimatedValue.toFixed(2) },
        after: { lineId, estimatedUnitCost: updated.estimatedUnitCost.toFixed(2), estimatedValue: value, byId: principal.userId },
      });
      return {
        id: updated.id,
        requestId: id,
        quantity: Number(updated.quantity),
        estimatedUnitCost: updated.estimatedUnitCost.toFixed(2),
        estimatedValue: (Number(updated.estimatedUnitCost) * Number(updated.quantity)).toFixed(2),
        requestEstimatedValue: value,
        currency: 'PKR',
      };
    });
  }

  // ---------------------------------------------------------------------------------------------------- comments

  async comments(id: string, principal: Principal) {
    await this.readable(id, principal);
    const rows = await this.db.comment.findMany({ where: { requestId: id }, orderBy: { createdAt: 'asc' }, include: { author: { select: { id: true, name: true } } } });
    return rows.map((c) => ({ id: c.id, requestId: id, author: c.author, body: c.body, createdAt: c.createdAt.toISOString() }));
  }

  async addComment(id: string, body: string, principal: Principal) {
    const text = body.trim();
    if (!text) throw ApiError.validation([{ field: 'body', message: 'a comment cannot be empty' }]);
    return this.prisma.runInTx(async () => {
      const row = await this.readable(id, principal);
      const c = await this.db.comment.create({ data: { requestId: id, authorId: principal.userId, body: text }, include: { author: { select: { id: true, name: true } } } });
      // Requester and participants except the author: the creator, the approvers of the chain, earlier commenters.
      const steps = await this.db.approval.findMany({ where: { subjectType: 'REQUEST', subjectId: id }, select: { approverId: true } });
      const earlier = await this.db.comment.findMany({ where: { requestId: id }, select: { authorId: true } });
      const recipients = new Set<string>([row.requesterId, row.createdById, ...steps.map((s) => s.approverId), ...earlier.map((e) => e.authorId)]);
      recipients.delete(principal.userId);
      await this.notifier.notify(
        [...recipients].map((userId) => ({
          userId,
          type: 'REQUEST_COMMENT' as const,
          title: `New comment on request ${row.number}`,
          message: `${c.author.name} commented on ${row.number}`,
          key: c.id,
          link: `/requests/${id}`,
          entityType: 'request',
          entityId: id,
        })),
      );
      await this.audit.record({ action: AuditAction.REQUEST_COMMENT, entityType: 'comment', entityId: c.id, after: { requestId: id, number: row.number, length: text.length } });
      return { id: c.id, requestId: id, author: c.author, body: c.body, createdAt: c.createdAt.toISOString() };
    });
  }
}
