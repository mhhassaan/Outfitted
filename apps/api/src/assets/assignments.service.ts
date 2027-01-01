import { Injectable } from '@nestjs/common';
import { AssetCondition, AssetStatus, NotificationType, Prisma } from '@prisma/client';
import { AuditAction } from '../audit/audit-actions';
import { scopeFor } from '../auth/scope';
import { ApiError } from '../common/api-error';
import { ClockService } from '../common/clock.service';
import { Page, parsePagination, toPage } from '../common/pagination';
import type { Principal } from '../common/permissions';
import { PrismaService } from '../prisma/prisma.service';
import { DisposalsService } from '../disposals/disposals.service';
import { SettingsService } from '../settings/settings.service';
import { noticeStatus } from '../licenses/license-math';
import { AssetLifecycle } from './asset-lifecycle.service';
import { AssetPerm } from './asset-permissions';
import { assetScopeWhere } from './asset-scope';
import { assertTransition } from './asset-transitions';
import { AssetRow, dateOnly, toDate, today } from './asset-view';
import type { AcknowledgeBody, AssignBody, RecordWipeBody, ReturnBody, TransferBody } from './assets.dto';

const ASSIGNMENT_INCLUDE = {
  user: { select: { id: true, name: true, employeeCode: true, status: true } },
  location: { select: { id: true, name: true, path: true } },
  asset: { select: { id: true, tag: true } },
} satisfies Prisma.AssignmentInclude;
type AssignmentRow = Prisma.AssignmentGetPayload<{ include: typeof ASSIGNMENT_INCLUDE }>;

const DAMAGED: readonly AssetCondition[] = ['DAMAGED', 'MISSING_PARTS'];
const NOT_RETURNED = ['MISSING', 'WAIVED', 'ESCALATED_HR'] as const;

export function assignmentState(a: { returnedAt: Date | null; closeReason: string | null }): 'OPEN' | 'RETURNED' | 'TRANSFERRED' | 'VOIDED' | 'LOST' {
  return a.returnedAt ? (a.closeReason as 'RETURNED' | 'TRANSFERRED' | 'VOIDED' | 'LOST') : 'OPEN';
}

export function toAssignmentView(a: AssignmentRow, warnings?: string[]) {
  return {
    id: a.id,
    assetId: a.assetId,
    assetTag: a.asset.tag,
    user: a.user ? { id: a.user.id, name: a.user.name, employeeCode: a.user.employeeCode } : null,
    location: a.location ? { id: a.location.id, name: a.location.name } : null,
    assignedById: a.assignedById,
    assignedAt: a.assignedAt.toISOString(),
    expectedReturnAt: dateOnly(a.expectedReturnAt),
    returnedAt: a.returnedAt?.toISOString() ?? null,
    closeReason: a.closeReason,
    state: assignmentState(a),
    conditionOut: a.conditionOut,
    conditionIn: a.conditionIn,
    dataWipeMethod: a.dataWipeMethod,
    acknowledgedAt: a.acknowledgedAt?.toISOString() ?? null,
    voidedAt: a.voidedAt?.toISOString() ?? null,
    note: a.note,
    ...(warnings?.length ? { warnings } : {}),
  };
}

/** Assignment, transfer, return, void, acknowledgement and "my items" (SRS 3.5, 4.5.13). */
@Injectable()
export class AssignmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly life: AssetLifecycle,
    private readonly clock: ClockService,
    private readonly settings: SettingsService,
    private readonly disposals: DisposalsService,
  ) {}

  private get db() {
    return this.prisma.client;
  }

  private async getAssignment(id: string): Promise<AssignmentRow> {
    const a = await this.db.assignment.findUnique({ where: { id }, include: ASSIGNMENT_INCLUDE });
    if (!a) throw ApiError.notFound('Assignment');
    return a;
  }

  private async notify(userId: string, type: NotificationType, title: string, message: string, dedupe: string, entityId: string, link = '/my/items'): Promise<void> {
    await this.db.notification.createMany({
      data: [{ userId, type, title: title.slice(0, 150), message: message.slice(0, 500), dedupeKey: `${type}:${dedupe}`.slice(0, 160), link, entityType: 'assignment', entityId }],
      skipDuplicates: true,
    });
  }

  /** Recipient check shared by assign and transfer (FR-ASG-004). Returns warnings. */
  private async checkRecipient(userId: string | undefined, locationId: string | undefined): Promise<{ warnings: string[]; userName: string | null }> {
    if ((userId ? 1 : 0) + (locationId ? 1 : 0) !== 1) throw ApiError.validation([{ field: 'userId', message: 'give exactly one of userId and locationId' }]);
    const warnings: string[] = [];
    if (locationId) {
      await this.life.activeLocation(locationId);
      return { warnings, userName: null };
    }
    const u = await this.db.user.findUnique({ where: { id: userId }, select: { id: true, name: true, status: true } });
    if (!u) throw ApiError.validation([{ field: 'userId', message: 'user not found' }]);
    if (u.status === 'INACTIVE') throw ApiError.conflict(`${u.name} is inactive and cannot receive assets`, { userId: u.id, status: u.status });
    if (u.status === 'NOTICE') warnings.push('RECIPIENT_ON_NOTICE');
    return { warnings, userName: u.name };
  }

  private async checkRequest(requestId: string | undefined): Promise<void> {
    if (requestId && !(await this.db.request.findUnique({ where: { id: requestId }, select: { id: true } }))) throw ApiError.validation([{ field: 'requestId', message: 'request not found' }]);
  }

  /** Wipe gate of FR-ASG-023: the last return of a wipe category needs a recorded method before the asset is handed out again. */
  private async assertWiped(row: AssetRow): Promise<void> {
    if (!row.itemModel.category.requiresDataWipe) return;
    const last = await this.db.assignment.findFirst({ where: { assetId: row.id, closeReason: 'RETURNED' }, orderBy: { returnedAt: 'desc' }, select: { id: true, dataWipeMethod: true } });
    if (last && !last.dataWipeMethod) {
      throw ApiError.businessRule('BR-216', 'The returned device needs a data wipe record before it can be assigned again', { assignmentId: last.id, needsWipe: true });
    }
  }

  private deniedAssign(e: ApiError, assetId: string, input: Record<string, unknown>): ApiError {
    return e.withDenied({ action: 'assignment.create', entityType: 'asset', entityId: assetId, input });
  }

  /** INSERT ... ON CONFLICT DO NOTHING RETURNING on the open-assignment index; no row means someone holds it (FR-ASG-002). */
  private async insertAssignment(a: {
    assetId: string;
    userId: string | null;
    locationId: string | null;
    assignedById: string;
    expectedReturnAt: Date | null;
    conditionOut: AssetCondition;
    requestId?: string | null;
    note?: string | null;
    openedByTransferId?: string | null;
  }): Promise<string | null> {
    const now = this.clock.now();
    const rows = await this.db.$queryRaw<{ id: string }[]>`
      INSERT INTO assignments (asset_id, user_id, location_id, assigned_by_id, assigned_at, expected_return_at, condition_out, request_id, note, opened_by_transfer_id, created_at, updated_at)
      VALUES (${a.assetId}::uuid, ${a.userId}::uuid, ${a.locationId}::uuid, ${a.assignedById}::uuid, ${now}, ${a.expectedReturnAt}::date, ${a.conditionOut}::asset_condition,
              ${a.requestId ?? null}::uuid, ${a.note ?? null}, ${a.openedByTransferId ?? null}::uuid, ${now}, ${now})
      ON CONFLICT (asset_id) WHERE returned_at IS NULL DO NOTHING
      RETURNING id::text AS id`;
    return rows[0]?.id ?? null;
  }

  private async currentHolderConflict(assetId: string): Promise<ApiError> {
    const cur = await this.db.assignment.findFirst({ where: { assetId, returnedAt: null }, include: { user: { select: { id: true, name: true } }, location: { select: { id: true, name: true } } } });
    const name = cur?.user?.name ?? cur?.location?.name ?? 'someone';
    return ApiError.conflict(`The asset is already assigned to ${name}`, { holder: name, holderId: cur?.user?.id ?? null, locationId: cur?.location?.id ?? null, assignmentId: cur?.id ?? null });
  }

  // ---- assign ----------------------------------------------------------------------------------------------------

  async assign(assetId: string, dto: AssignBody, principal: Principal): Promise<ReturnType<typeof toAssignmentView>> {
    const input = { userId: dto.userId, locationId: dto.locationId };
    const now = this.clock.now();
    const out = await this.prisma.runInTx(async () => {
      const asset = await this.life.load(assetId);
      await this.life.assertCategoryAllowed(principal, asset);
      const { warnings } = await this.checkRecipient(dto.userId, dto.locationId);
      await this.checkRequest(dto.requestId);
      const expected = toDate(dto.expectedReturnAt);
      if (expected && expected < today(now)) throw ApiError.validation([{ field: 'expectedReturnAt', message: 'expected return cannot be before today' }]);
      // 1. one open assignment: the holder is named (BR-045). 2. disposal pending (BR-161). 3. status (FR-ASG-003).
      const open = await this.db.assignment.findFirst({ where: { assetId, returnedAt: null }, select: { id: true } });
      if (open) throw this.deniedAssign(await this.currentHolderConflict(assetId), assetId, input);
      if (asset.disposalPending)
        throw this.deniedAssign(new ApiError('DISPOSAL_PENDING', 'The asset has a pending disposal and cannot be assigned', { disposalId: asset.pendingDisposalId }), assetId, input);
      try {
        assertTransition(asset.status, 'ASSIGNED', false, assetId);
      } catch (e) {
        throw this.deniedAssign(e as ApiError, assetId, input);
      }
      if (asset.status !== 'IN_STOCK') {
        throw this.deniedAssign(
          new ApiError('INVALID_TRANSITION', `Only an IN_STOCK asset can be assigned (it is ${asset.status})`, { from: asset.status, to: 'ASSIGNED', allowed: ['IN_STOCK'] }),
          assetId,
          input,
        );
      }
      // FR-REQ-028: an asset held for another request line is not given to anyone else.
      const held = await this.db.requestLine.findFirst({
        where: {
          assetId,
          fulfilledQuantity: 0,
          request: { status: { in: ['APPROVED', 'IN_FULFILMENT'] }, kind: { in: ['NEW_ITEM', 'REPLACEMENT'] }, ...(dto.requestId ? { id: { not: dto.requestId } } : {}) },
        },
        select: { request: { select: { id: true, number: true } } },
      });
      if (held) {
        throw this.deniedAssign(ApiError.conflict(`The asset is held for request ${held.request.number}`, { requestId: held.request.id, requestNumber: held.request.number }), assetId, input);
      }
      if (asset.isLoanPool) throw this.deniedAssign(ApiError.businessRule('BR-029', 'A shared pool asset is loaned, not assigned'), assetId, input);
      await this.assertWiped(asset);

      const id = await this.insertAssignment({
        assetId,
        userId: dto.userId ?? null,
        locationId: dto.locationId ?? null,
        assignedById: principal.userId,
        expectedReturnAt: expected,
        conditionOut: dto.conditionOut,
        requestId: dto.requestId,
        note: dto.note,
      });
      if (!id) throw this.deniedAssign(await this.currentHolderConflict(assetId), assetId, input);

      // The insert holds the unique slot; lock the asset and re-check the status that the insert did not look at.
      const locked = await this.life.lock(assetId);
      if (locked.status !== 'IN_STOCK')
        throw new ApiError('INVALID_TRANSITION', `The asset changed to ${locked.status} while it was being assigned`, { from: locked.status, to: 'ASSIGNED', allowed: ['IN_STOCK'] });
      const data: Prisma.AssetUncheckedUpdateInput = { currentHolderId: dto.userId ?? null, condition: dto.conditionOut };
      if (dto.locationId) data.locationId = dto.locationId;
      if (!locked.inServiceDate) data.inServiceDate = today(now);
      await this.life.setStatus(locked, 'ASSIGNED', { reason: dto.note ?? 'Assigned', actorId: principal.userId, data, refType: 'assignment', refId: id });
      if (dto.userId) {
        await this.life.history(
          { assetId, eventType: 'HOLDER_CHANGE', fromHolderId: null, toHolderId: dto.userId, reason: dto.note ?? 'Assigned', refType: 'assignment', refId: id },
          principal.userId,
        );
      }
      if (dto.locationId && dto.locationId !== locked.locationId) {
        await this.life.history(
          { assetId, eventType: 'LOCATION_CHANGE', fromLocationId: locked.locationId, toLocationId: dto.locationId, reason: dto.note ?? 'Assigned', refType: 'assignment', refId: id },
          principal.userId,
        );
      }
      if (dto.conditionOut !== locked.condition) {
        await this.life.history(
          { assetId, eventType: 'CONDITION_CHANGE', fromCondition: locked.condition, toCondition: dto.conditionOut, reason: 'Condition out', refType: 'assignment', refId: id },
          principal.userId,
        );
      }
      if (dto.userId)
        await this.notify(
          dto.userId,
          'ASSET_ASSIGNED',
          'Please confirm you received an asset',
          `${locked.tag} (${locked.itemModel.name}) was assigned to you. Confirm receipt in My items.`,
          `assign:${id}`,
          id,
        );
      await this.life.audit.record({
        action: AuditAction.ASSIGNMENT_CREATE,
        entityType: 'assignment',
        entityId: id,
        reason: dto.note,
        after: {
          assetId,
          tag: locked.tag,
          userId: dto.userId ?? null,
          locationId: dto.locationId ?? null,
          conditionOut: dto.conditionOut,
          expectedReturnAt: dto.expectedReturnAt ?? null,
          requestId: dto.requestId ?? null,
        },
      });
      return { id, warnings };
    });
    return toAssignmentView(await this.getAssignment(out.id), out.warnings);
  }

  // ---- transfer --------------------------------------------------------------------------------------------------

  async transfer(assetId: string, dto: TransferBody, principal: Principal): Promise<ReturnType<typeof toAssignmentView>> {
    const input = { toUserId: dto.toUserId, toLocationId: dto.toLocationId };
    const denied = (e: ApiError) => e.withDenied({ action: 'assignment.transfer', entityType: 'asset', entityId: assetId, input });
    const now = this.clock.now();
    const out = await this.prisma.runInTx(async () => {
      const asset = await this.life.lock(assetId);
      await this.life.assertCategoryAllowed(principal, asset);
      if (asset.disposalPending) throw denied(new ApiError('DISPOSAL_PENDING', 'The asset has a pending disposal and cannot be transferred', { disposalId: asset.pendingDisposalId }));
      if (asset.status !== 'ASSIGNED')
        throw denied(new ApiError('INVALID_TRANSITION', `Only an ASSIGNED asset can be transferred (it is ${asset.status})`, { from: asset.status, to: 'ASSIGNED', allowed: ['ASSIGNED'] }));
      if (asset.isLoanPool) throw denied(ApiError.businessRule('BR-029', 'A shared pool asset is loaned, not transferred'));
      const old = await this.db.assignment.findFirst({ where: { assetId, returnedAt: null }, include: ASSIGNMENT_INCLUDE });
      if (!old) throw denied(ApiError.conflict('The asset has no open assignment to transfer'));
      let recipient: { warnings: string[]; userName: string | null };
      try {
        recipient = await this.checkRecipient(dto.toUserId, dto.toLocationId);
      } catch (e) {
        throw e instanceof ApiError && e.code === 'CONFLICT' ? denied(e) : e;
      }
      await this.checkRequest(dto.requestId);
      if ((dto.toUserId && dto.toUserId === old.userId) || (dto.toLocationId && dto.toLocationId === old.locationId))
        throw denied(ApiError.conflict('The asset is already with that holder', { holderId: old.userId, locationId: old.locationId }));
      const expected = toDate(dto.expectedReturnAt);
      if (expected && expected < today(now)) throw ApiError.validation([{ field: 'expectedReturnAt', message: 'expected return cannot be before today' }]);

      const transfer = await this.db.assetTransfer.create({
        data: {
          assetId,
          kind: 'HOLDER_TRANSFER',
          fromUserId: old.userId,
          toUserId: dto.toUserId ?? null,
          fromLocationId: old.locationId,
          toLocationId: dto.toLocationId ?? null,
          reason: dto.reason,
          performedById: principal.userId,
          requestId: dto.requestId ?? null,
          occurredAt: now,
        },
      });
      const closed = await this.db.assignment.updateMany({
        where: { id: old.id, returnedAt: null },
        data: { returnedAt: now, closeReason: 'TRANSFERRED', conditionIn: dto.conditionOut ?? old.conditionOut, receivedById: principal.userId, closedByTransferId: transfer.id },
      });
      if (closed.count !== 1) throw ApiError.conflict('The assignment was closed by someone else');
      const condition = dto.conditionOut ?? old.conditionOut;
      const id = await this.insertAssignment({
        assetId,
        userId: dto.toUserId ?? null,
        locationId: dto.toLocationId ?? null,
        assignedById: principal.userId,
        expectedReturnAt: expected,
        conditionOut: condition,
        requestId: dto.requestId,
        note: dto.reason,
        openedByTransferId: transfer.id,
      });
      if (!id) throw denied(await this.currentHolderConflict(assetId));
      const data: Prisma.AssetUncheckedUpdateInput = { currentHolderId: dto.toUserId ?? null, version: { increment: 1 } };
      if (dto.toLocationId) data.locationId = dto.toLocationId;
      if (condition !== asset.condition) data.condition = condition;
      await this.db.asset.update({ where: { id: assetId }, data });
      await this.life.history(
        { assetId, eventType: 'HOLDER_CHANGE', fromHolderId: old.userId, toHolderId: dto.toUserId ?? null, reason: dto.reason, refType: 'asset_transfer', refId: transfer.id },
        principal.userId,
      );
      if (dto.toLocationId && dto.toLocationId !== asset.locationId) {
        await this.life.history(
          { assetId, eventType: 'LOCATION_CHANGE', fromLocationId: asset.locationId, toLocationId: dto.toLocationId, reason: dto.reason, refType: 'asset_transfer', refId: transfer.id },
          principal.userId,
        );
      }
      if (condition !== asset.condition)
        await this.life.history({ assetId, eventType: 'CONDITION_CHANGE', fromCondition: asset.condition, toCondition: condition, reason: dto.reason }, principal.userId);
      if (dto.toUserId)
        await this.notify(
          dto.toUserId,
          'TRANSFER_RECEIVED',
          'An asset was transferred to you',
          `${asset.tag} (${asset.itemModel.name}) was transferred to you. Confirm receipt in My items.`,
          `transfer:${transfer.id}`,
          id,
        );
      if (old.userId)
        await this.notify(old.userId, 'ASSET_RETURNED', 'An asset left your list', `${asset.tag} (${asset.itemModel.name}) was transferred away from you.`, `transfer-out:${transfer.id}`, old.id);
      await this.life.audit.record({
        action: AuditAction.ASSIGNMENT_TRANSFER,
        entityType: 'assignment',
        entityId: id,
        reason: dto.reason,
        before: { assignmentId: old.id, userId: old.userId, locationId: old.locationId },
        after: { assignmentId: id, userId: dto.toUserId ?? null, locationId: dto.toLocationId ?? null, transferId: transfer.id, tag: asset.tag },
      });
      return { id, warnings: recipient.warnings };
    });
    return toAssignmentView(await this.getAssignment(out.id), out.warnings);
  }

  // ---- void ------------------------------------------------------------------------------------------------------

  async void(assignmentId: string, reason: string, principal: Principal): Promise<ReturnType<typeof toAssignmentView>> {
    const hours = await this.settings.get<number>('assignment.voidWindowHours');
    const now = this.clock.now();
    await this.prisma.runInTx(async () => {
      const found = await this.getAssignment(assignmentId);
      const denied = (e: ApiError) => e.withDenied({ action: 'assignment.void', entityType: 'assignment', entityId: assignmentId, input: {} });
      const asset = await this.life.lock(found.assetId);
      await this.life.assertCategoryAllowed(principal, asset);
      const a = await this.getAssignment(assignmentId);
      if (a.returnedAt) throw denied(new ApiError('VOID_NOT_ALLOWED', 'The assignment is already closed', { state: assignmentState(a) }));
      const inWindow = now.getTime() - a.assignedAt.getTime() < hours * 3_600_000;
      if (a.acknowledgedAt && !inWindow)
        throw denied(
          new ApiError('VOID_NOT_ALLOWED', `The holder acknowledged it and the ${hours} hour window has passed; use a return`, { acknowledgedAt: a.acknowledgedAt.toISOString(), windowHours: hours }),
        );
      await this.db.assignment.update({ where: { id: a.id }, data: { returnedAt: now, closeReason: 'VOIDED', voidedAt: now, voidedById: principal.userId, voidReason: reason.slice(0, 500) } });
      const data: Prisma.AssetUncheckedUpdateInput = { currentHolderId: null };
      const others = await this.db.assignment.count({ where: { assetId: a.assetId, NOT: { id: a.id } } });
      if (others === 0 && dateOnly(asset.inServiceDate) === dateOnly(a.assignedAt)) data.inServiceDate = null;
      await this.life.setStatus(asset, 'IN_STOCK', { reason: `Assignment voided: ${reason}`, actorId: principal.userId, data, refType: 'assignment', refId: a.id });
      if (a.userId) {
        await this.life.history(
          { assetId: a.assetId, eventType: 'HOLDER_CHANGE', fromHolderId: a.userId, toHolderId: null, reason: `Assignment voided: ${reason}`, refType: 'assignment', refId: a.id },
          principal.userId,
        );
        await this.notify(a.userId, 'ASSIGNMENT_VOIDED', 'An assignment was cancelled', `The assignment of ${asset.tag} (${asset.itemModel.name}) to you was voided.`, `void:${a.id}`, a.id);
      }
      // The pending acknowledgement task is cancelled with it.
      await this.db.notification.updateMany({ where: { type: 'ASSET_ASSIGNED', entityId: a.id, dismissedAt: null }, data: { dismissedAt: now } });
      await this.life.audit.record({
        action: AuditAction.ASSIGNMENT_VOID,
        entityType: 'assignment',
        entityId: a.id,
        reason,
        before: { state: 'OPEN', userId: a.userId, locationId: a.locationId },
        after: { state: 'VOIDED', assetId: a.assetId, tag: asset.tag },
      });
    });
    return toAssignmentView(await this.getAssignment(assignmentId));
  }

  // ---- return ----------------------------------------------------------------------------------------------------

  async returnAsset(assetId: string, dto: ReturnBody, principal: Principal) {
    const lineStatus = dto.lineStatus ?? 'RETURNED';
    const note = dto.note?.trim() ?? '';
    const errs: { field: string; message: string }[] = [];
    if ((NOT_RETURNED as readonly string[]).includes(lineStatus) && note.length < 10) errs.push({ field: 'note', message: `a note of 10 to 1,000 characters is required for ${lineStatus}` });
    if (dto.conditionIn === 'MISSING_PARTS' && note.length < 10) errs.push({ field: 'note', message: 'a note is required when parts are missing (BR-050)' });
    if (lineStatus === 'RETURNED_DAMAGED' && !DAMAGED.includes(dto.conditionIn)) errs.push({ field: 'conditionIn', message: 'RETURNED_DAMAGED needs the condition DAMAGED or MISSING_PARTS' });
    if (errs.length) throw ApiError.validation(errs);
    const now = this.clock.now();
    const result = await this.prisma.runInTx(async () => {
      const asset = await this.life.lock(assetId);
      await this.life.assertCategoryAllowed(principal, asset);
      const a = await this.db.assignment.findFirst({ where: { assetId, returnedAt: null }, include: ASSIGNMENT_INCLUDE });
      if (!a) throw ApiError.conflict('The asset has no open assignment to return');
      const damaged = lineStatus === 'RETURNED_DAMAGED' || (lineStatus === 'RETURNED' && DAMAGED.includes(dto.conditionIn));
      const notBack = (NOT_RETURNED as readonly string[]).includes(lineStatus);
      const category = asset.itemModel.category;
      if (!notBack && asset.disposalPending) {
        if (!(await this.disposals.cancelFound(asset, note || 'Asset physically returned', principal.userId))) {
          throw new ApiError('DISPOSAL_PENDING', 'The asset has a pending disposal', { disposalId: asset.pendingDisposalId });
        }
      }
      if (notBack) {
        const disposal = await this.disposals.openLoss(asset, principal, { reason: note });
        await this.life.audit.record({
          action: AuditAction.ASSIGNMENT_RETURN,
          entityType: 'assignment',
          entityId: a.id,
          reason: note,
          before: { state: 'OPEN', userId: a.userId, locationId: a.locationId },
          after: { state: 'LOST', assetId, tag: asset.tag, lineStatus, assetStatus: 'LOST', disposalId: disposal.id },
        });
        return { id: a.id, asset, lineStatus, target: 'LOST' as const, ticket: null };
      }

      // Wipe gate (BR-216, FR-ASG-023): the method is checked before the asset can be IN_STOCK again.
      let wipe: { method: Prisma.AssignmentUncheckedUpdateInput['dataWipeMethod']; by: string | null; at: Date | null } = { method: null, by: null, at: null };
      if (dto.dataWipeMethod) {
        if (dto.dataWipeMethod === 'NOT_APPLICABLE' && category.requiresDataWipe) {
          throw ApiError.businessRule('BR-216', 'NOT_APPLICABLE is allowed only for categories that hold no data', { category: category.name });
        }
        const wipedAt = dto.wipedAt ? new Date(dto.wipedAt) : now;
        if (Number.isNaN(wipedAt.getTime())) throw ApiError.validation([{ field: 'wipedAt', message: 'not a valid date' }]);
        wipe = { method: dto.dataWipeMethod, by: dto.wipedById ?? principal.userId, at: wipedAt };
        if (dto.wipedById && !(await this.db.user.findUnique({ where: { id: dto.wipedById }, select: { id: true } }))) throw ApiError.validation([{ field: 'wipedById', message: 'user not found' }]);
      } else if (category.requiresDataWipe && lineStatus === 'RETURNED' && !damaged) {
        throw ApiError.businessRule('BR-216', 'A data wipe record (method, who and when) is required before this device can go back to stock', { category: category.name, needsWipe: true });
      }

      const closeReason = 'RETURNED';
      await this.db.assignment.update({
        where: { id: a.id },
        data: {
          returnedAt: now,
          closeReason,
          conditionIn: dto.conditionIn,
          receivedById: principal.userId,
          dataWipeMethod: wipe.method,
          wipedById: wipe.by,
          wipedAt: wipe.at,
          note: note ? [a.note, `Return (${lineStatus}): ${note}`].filter(Boolean).join('\n').slice(0, 2000) : a.note,
        },
      });

      const target: AssetStatus = damaged ? 'IN_REPAIR' : 'IN_STOCK';
      const data: Prisma.AssetUncheckedUpdateInput = {
        currentHolderId: null,
        condition: dto.conditionIn,
        lossReviewPending: false,
        disposalPending: false,
        pendingDisposalId: null,
      };
      const label = `Return ${lineStatus}${note ? `: ${note}` : ''}`;
      await this.life.setStatus(asset, target, { reason: label, actorId: principal.userId, data, refType: 'assignment', refId: a.id });
      if (a.userId) await this.life.history({ assetId, eventType: 'HOLDER_CHANGE', fromHolderId: a.userId, toHolderId: null, reason: label, refType: 'assignment', refId: a.id }, principal.userId);
      if (dto.conditionIn !== asset.condition) {
        await this.life.history(
          { assetId, eventType: 'CONDITION_CHANGE', fromCondition: asset.condition, toCondition: dto.conditionIn, reason: label, refType: 'assignment', refId: a.id },
          principal.userId,
        );
      }

      let ticket: { id: string; number: number } | null = null;
      if (damaged) {
        ticket = await this.db.maintenanceTicket.create({
          data: {
            assetId,
            type: 'CORRECTIVE',
            status: 'OPEN',
            priority: 'MEDIUM',
            title: `Damaged on return: ${asset.tag}`.slice(0, 150),
            issue: note || `Returned in condition ${dto.conditionIn}`,
            reportedById: principal.userId,
            assetStatusBefore: 'IN_STOCK',
            currency: asset.currency,
            openedAt: now,
          },
          select: { id: true, number: true },
        });
        await this.life.audit.record({
          action: AuditAction.TICKET_CREATE,
          entityType: 'ticket',
          entityId: ticket.id,
          after: { number: ticket.number, assetId, tag: asset.tag, source: 'return', assignmentId: a.id, condition: dto.conditionIn },
        });
      }
      if (a.userId) {
        await this.notify(
          a.userId,
          'ASSET_RETURNED',
          'Return receipt',
          `${asset.tag} (${asset.itemModel.name}) was returned as ${lineStatus} on ${now.toISOString().slice(0, 10)}.`,
          `return:${a.id}`,
          a.id,
        );
      }
      await this.life.audit.record({
        action: AuditAction.ASSIGNMENT_RETURN,
        entityType: 'assignment',
        entityId: a.id,
        reason: note || undefined,
        before: { state: 'OPEN', userId: a.userId, locationId: a.locationId },
        after: { state: closeReason, assetId, tag: asset.tag, lineStatus, conditionIn: dto.conditionIn, assetStatus: target, dataWipeMethod: wipe.method, ticketNumber: ticket?.number ?? null },
      });
      return { id: a.id, asset, lineStatus, target, ticket };
    });
    const closed = await this.getAssignment(result.id);
    const receiver = await this.db.user.findUnique({ where: { id: principal.userId }, select: { name: true } });
    return {
      ...toAssignmentView(closed),
      lineStatus: result.lineStatus,
      assetStatus: result.target,
      needsWipe: result.asset.itemModel.category.requiresDataWipe && !closed.dataWipeMethod,
      maintenanceTicket: result.ticket,
      receipt: {
        number: `RET-${closed.id.slice(0, 8).toUpperCase()}`,
        tag: result.asset.tag,
        model: result.asset.itemModel.name,
        returnedBy: closed.user?.name ?? closed.location?.name ?? null,
        receivedBy: receiver?.name ?? null,
        returnedAt: closed.returnedAt?.toISOString() ?? null,
        conditionOut: closed.conditionOut,
        conditionIn: closed.conditionIn,
        lineStatus: result.lineStatus,
        dataWipeMethod: closed.dataWipeMethod,
      },
    };
  }

  /** Records the wipe afterwards for a return that closed without it (a damaged return, a missing record). */
  async recordWipe(assignmentId: string, dto: RecordWipeBody, principal: Principal): Promise<ReturnType<typeof toAssignmentView>> {
    await this.prisma.runInTx(async () => {
      const a = await this.getAssignment(assignmentId);
      const asset = await this.life.lock(a.assetId);
      await this.life.assertCategoryAllowed(principal, asset);
      if (!a.returnedAt || a.closeReason !== 'RETURNED') throw ApiError.conflict('A wipe is recorded on a returned assignment only');
      if (a.dataWipeMethod) throw ApiError.conflict('A wipe is already recorded', { dataWipeMethod: a.dataWipeMethod });
      if (dto.dataWipeMethod === 'NOT_APPLICABLE' && asset.itemModel.category.requiresDataWipe)
        throw ApiError.businessRule('BR-216', 'NOT_APPLICABLE is allowed only for categories that hold no data');
      const wipedAt = dto.wipedAt ? new Date(dto.wipedAt) : this.clock.now();
      if (Number.isNaN(wipedAt.getTime())) throw ApiError.validation([{ field: 'wipedAt', message: 'not a valid date' }]);
      await this.db.assignment.update({ where: { id: a.id }, data: { dataWipeMethod: dto.dataWipeMethod, wipedById: dto.wipedById ?? principal.userId, wipedAt } });
      await this.life.audit.record({
        action: AuditAction.ASSET_UPDATE,
        entityType: 'assignment',
        entityId: a.id,
        before: { dataWipeMethod: null },
        after: { dataWipeMethod: dto.dataWipeMethod, wipedAt: wipedAt.toISOString(), tag: asset.tag },
      });
    });
    return toAssignmentView(await this.getAssignment(assignmentId));
  }

  // ---- acknowledge and read --------------------------------------------------------------------------------------

  /** The holder confirms receipt and the condition seen (FR-ASG-006). Repeating it returns the same answer. */
  async acknowledge(assetId: string, dto: AcknowledgeBody, principal: Principal): Promise<ReturnType<typeof toAssignmentView>> {
    const now = this.clock.now();
    const id = await this.prisma.runInTx(async () => {
      const a = await this.db.assignment.findFirst({ where: { assetId, returnedAt: null }, include: ASSIGNMENT_INCLUDE });
      if (!a) throw ApiError.conflict('The asset has no open assignment');
      if (a.userId !== principal.userId) {
        // A holder acknowledges their own item only (OWN); other people get the same answer as a missing asset.
        throw ApiError.forbidden('Only the holder can acknowledge this assignment');
      }
      if (a.acknowledgedAt) return a.id;
      const seen = dto.condition ? `Condition seen: ${dto.condition}.` : '';
      const text = [seen, dto.note].filter(Boolean).join(' ');
      await this.db.assignment.update({ where: { id: a.id }, data: { acknowledgedAt: now, note: text ? [a.note, `Acknowledged. ${text}`].filter(Boolean).join('\n').slice(0, 2000) : a.note } });
      await this.db.notification.updateMany({
        where: { type: { in: ['ASSET_ASSIGNED', 'TRANSFER_RECEIVED'] }, entityId: a.id, userId: principal.userId, dismissedAt: null },
        data: { readAt: now, dismissedAt: now },
      });
      // FR-ASG-006: a holder who receives the item damaged or incomplete raises a notice for IT.
      if (dto.condition === 'DAMAGED' || dto.condition === 'MISSING_PARTS') {
        const it = await this.db.user.findMany({ where: { status: { not: 'INACTIVE' }, userRolesByUser: { some: { role: { code: 'IT', archivedAt: null } } } }, select: { id: true } });
        const what = dto.condition === 'DAMAGED' ? 'damaged' : 'missing parts';
        for (const u of it) {
          await this.notify(
            u.id,
            'TICKET_ASSIGNED',
            'Asset received in poor condition',
            `${a.user?.name ?? 'The holder'} reports ${a.asset.tag} as ${what}${dto.note ? `: ${dto.note}` : ''}. Open a ticket if it needs a repair.`,
            `ack-condition:${a.id}`,
            a.id,
            `/assets/${a.assetId}`,
          );
        }
      }
      await this.life.audit.record({
        action: AuditAction.ASSET_ACKNOWLEDGE,
        entityType: 'assignment',
        entityId: a.id,
        after: { acknowledgedAt: now.toISOString(), conditionSeen: dto.condition ?? null, conditionOut: a.conditionOut, tag: a.asset.tag },
      });
      return a.id;
    });
    return toAssignmentView(await this.getAssignment(id));
  }

  async listForAsset(assetId: string, q: { page?: string; pageSize?: string }, principal: Principal): Promise<Page<ReturnType<typeof toAssignmentView>>> {
    const scope = scopeFor(principal, AssetPerm.READ);
    if (scope === null) throw ApiError.forbidden('Missing permission', { required: [AssetPerm.READ] });
    const visible = await this.db.asset.findFirst({ where: { AND: [{ id: assetId }, assetScopeWhere(scope, principal.userId)] }, select: { id: true } });
    if (!visible) throw ApiError.notFound('Asset');
    const paging = parsePagination(q);
    const where = { assetId };
    const [total, rows] = await Promise.all([
      this.db.assignment.count({ where }),
      this.db.assignment.findMany({ where, include: ASSIGNMENT_INCLUDE, orderBy: [{ assignedAt: 'desc' }, { id: 'asc' }], skip: paging.skip, take: paging.take }),
    ]);
    return toPage(
      rows.map((r) => toAssignmentView(r)),
      total,
      paging,
    );
  }

  /** The caller's pool loans in hand or on hold (SCR-09 Loans tab). */
  private async myLoans(userId: string) {
    const rows = await this.db.loan.findMany({
      where: {
        borrowerId: userId,
        OR: [{ status: { in: ['RESERVED', 'ACTIVE', 'EXTENDED', 'OVERDUE'] } }, { status: 'LOST', asset: { OR: [{ lossReviewPending: true }, { disposalPending: true }] } }],
      },
      include: {
        asset: { select: { id: true, tag: true, disposalPending: true, pendingDisposalId: true, lossReviewPending: true, itemModel: { select: { name: true, manufacturer: true } } } },
        reservation: { select: { expiresAt: true } },
      },
      orderBy: { loanedAt: 'desc' },
    });
    const todayYmd = this.clock.now().toISOString().slice(0, 10);
    return rows.map((l) => ({
      loanId: l.id,
      assetId: l.assetId,
      tag: l.asset.tag,
      model: l.asset.itemModel.name,
      manufacturer: l.asset.itemModel.manufacturer,
      status: l.status,
      lossReviewPending: l.asset.lossReviewPending,
      disposalPending: l.asset.disposalPending,
      pendingDisposalId: l.asset.pendingDisposalId,
      loanedAt: l.loanedAt.toISOString(),
      dueAt: dateOnly(l.dueAt),
      acknowledgedAt: l.acknowledgedAt?.toISOString() ?? null,
      needsAcknowledgement: ['ACTIVE', 'EXTENDED', 'OVERDUE'].includes(l.status) && !l.acknowledgedAt,
      extensionCount: l.extensionCount,
      overdue: l.status === 'OVERDUE' || (!!l.dueAt && ['ACTIVE', 'EXTENDED'].includes(l.status) && dateOnly(l.dueAt)! < todayYmd),
      holdExpiresAt: l.status === 'RESERVED' ? (l.reservation?.expiresAt?.toISOString() ?? null) : null,
    }));
  }

  /** My items: hardware, license seats and pool loans the caller holds now (SCR-09). */
  async myItems(principal: Principal) {
    const rows = await this.db.assignment.findMany({
      where: { userId: principal.userId, returnedAt: null },
      include: {
        ...ASSIGNMENT_INCLUDE,
        asset: {
          select: {
            id: true,
            tag: true,
            status: true,
            condition: true,
            disposalPending: true,
            pendingDisposalId: true,
            lossReviewPending: true,
            itemModel: { select: { name: true, manufacturer: true, modelNumber: true, category: { select: { name: true } } } },
            warrantyEnd: true,
          },
        },
      },
      orderBy: { assignedAt: 'desc' },
    });
    const seats = await this.db.licenseSeat.findMany({
      where: { userId: principal.userId, revokedAt: null },
      include: { license: { select: { id: true, name: true, licenseType: true, vendor: { select: { name: true } } } } },
      orderBy: { assignedAt: 'desc' },
    });
    return {
      hardware: rows.map((r) => ({
        assignmentId: r.id,
        assetId: r.assetId,
        tag: r.asset.tag,
        status: r.asset.status,
        disposalPending: r.asset.disposalPending,
        pendingDisposalId: r.asset.pendingDisposalId,
        lossReviewPending: r.asset.lossReviewPending,
        condition: r.asset.condition,
        model: r.asset.itemModel.name,
        manufacturer: r.asset.itemModel.manufacturer,
        category: r.asset.itemModel.category.name,
        assignedAt: r.assignedAt.toISOString(),
        expectedReturnAt: dateOnly(r.expectedReturnAt),
        warrantyEnd: dateOnly(r.asset.warrantyEnd),
        acknowledgedAt: r.acknowledgedAt?.toISOString() ?? null,
        needsAcknowledgement: r.acknowledgedAt === null,
      })),
      loans: await this.myLoans(principal.userId),
      licenseSeats: seats.map((s) => ({
        seatId: s.id,
        licenseId: s.licenseId,
        product: s.license.name,
        licenseType: s.license.licenseType,
        vendor: s.license.vendor?.name ?? null,
        assignedAt: s.assignedAt.toISOString(),
        accessGrantedAt: s.accessGrantedAt?.toISOString() ?? null,
        lastUsedAt: s.lastUsedAt?.toISOString() ?? null,
        reclaim: noticeStatus(s),
        reclaimNoticeAt: s.reclaimNoticeAt?.toISOString() ?? null,
        reclaimReply: s.reclaimReply,
      })),
    };
  }
}
