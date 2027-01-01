import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { AuditAction } from '../audit/audit-actions';
import { AuditService } from '../audit/audit.service';
import { ApiError } from '../common/api-error';
import type { Principal } from '../common/permissions';
import { PrismaService } from '../prisma/prisma.service';
import { BulkIssueBody, IssueBody, QuantityLineBody, ReceiveBody, TransferBody } from './stock.dto';
import { IssueForRequestLineInput, IssuedStock, REQUEST_LINE_REFERENCE_PREFIX, StockIssuePort } from './stock-issue.port';
import { StockLedgerService } from './stock-ledger.service';
import { toPieces } from './stock-math';
import { MOVEMENT_INCLUDE, toMovementView } from './stock-view';

const D = (v: Prisma.Decimal | string | number) => new Prisma.Decimal(v);

/** Receive, issue, bulk issue and transfer (SRS FR-STK-004 to FR-STK-010, 4.5, BR-083 to BR-091). */
@Injectable()
export class StockIssueService implements StockIssuePort {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly ledger: StockLedgerService,
  ) {}

  private get db() {
    return this.prisma.client;
  }

  private async view(ids: string[]) {
    const rows = await this.db.stockMovement.findMany({ where: { id: { in: ids } }, include: MOVEMENT_INCLUDE });
    const byId = new Map(rows.map((r) => [r.id, r]));
    return ids.map((id) => toMovementView(byId.get(id)!));
  }

  /** One item, one quantity per line; the same item twice is merged so the level is locked and checked once. */
  private mergeLines(lines: QuantityLineBody[]): { itemModelId: string; quantity: Prisma.Decimal }[] {
    const m = new Map<string, Prisma.Decimal>();
    for (const l of lines) m.set(l.itemModelId, (m.get(l.itemModelId) ?? D(0)).plus(l.quantity));
    return [...m.entries()].map(([itemModelId, quantity]) => ({ itemModelId, quantity })).sort((a, b) => a.itemModelId.localeCompare(b.itemModelId));
  }

  /** POST /stock/receive: RECEIVE movements, packs converted to pieces, weighted average cost (FR-STK-006, 022, 023). */
  async receive(body: ReceiveBody, principal: Pick<Principal, 'userId'>) {
    return this.prisma.runInTx(async () => {
      const loc = await this.ledger.activeLocation(body.stockLocationId);
      if (body.vendorId && !(await this.db.vendor.findUnique({ where: { id: body.vendorId }, select: { id: true } }))) throw ApiError.validation([{ field: 'vendorId', message: 'vendor not found' }]);
      const ids: string[] = [];
      const summary: Record<string, unknown>[] = [];
      const lines = [...body.lines].sort((a, b) => a.itemModelId.localeCompare(b.itemModelId));
      await this.ledger.lockLevels(lines.map((l) => ({ itemModelId: l.itemModelId, stockLocationId: loc.id })));
      for (const [i, line] of lines.entries()) {
        const item = await this.ledger.stockableItem(line.itemModelId);
        const field = `lines.${i}.quantity`;
        this.ledger.assertQuantity({ unit: line.unit === 'PACK' ? 'pack' : item.unit }, line.quantity, field);
        const { pieces, unitCost } = toPieces({ quantity: line.quantity, unit: line.unit, unitCost: line.unitCost, packSize: item.packSize });
        this.ledger.assertQuantity(item, pieces, field);
        const m = await this.ledger.move({
          itemModelId: item.id,
          stockLocationId: loc.id,
          type: 'RECEIVE',
          quantity: pieces,
          unitCost,
          reference: body.reference,
          performedById: principal.userId,
          vendorId: body.vendorId ?? null,
          note: body.note ?? null,
        });
        ids.push(m.id);
        summary.push({
          itemModelId: item.id,
          movementId: m.id,
          entered: `${line.quantity} ${line.unit}`,
          pieces: pieces.toString(),
          unitCost: unitCost.toString(),
          balanceAfter: m.balanceAfter.toString(),
        });
      }
      await this.audit.record({
        action: AuditAction.STOCK_RECEIVE,
        entityType: 'stock_location',
        entityId: loc.id,
        after: { reference: body.reference, vendorId: body.vendorId ?? null, lines: summary },
      });
      return this.view(ids);
    });
  }

  /** POST /stock/issue: one ISSUE movement, race safe (FR-STK-004, FR-STK-005). */
  async issue(body: IssueBody, principal: Pick<Principal, 'userId'>) {
    return this.prisma.runInTx(async () => {
      const item = await this.ledger.stockableItem(body.itemModelId);
      const loc = await this.ledger.activeLocation(body.stockLocationId);
      this.ledger.assertQuantity(item, body.quantity);
      if (loc.kind !== 'STORE' && loc.kind !== 'PANTRY') throw ApiError.validation([{ field: 'stockLocationId', message: 'not a stock location' }]);
      let recipientName = body.recipientName?.trim() || null;
      if (body.recipientStockLocationId) {
        // A floor has no account: its pantry (a stock location) is the recipient and its name is what the audit row shows.
        const floor = await this.db.stockLocation.findUnique({ where: { id: body.recipientStockLocationId }, select: { name: true, kind: true, archivedAt: true } });
        if (!floor || floor.archivedAt || floor.kind !== 'PANTRY') throw ApiError.validation([{ field: 'recipientStockLocationId', message: 'choose an active floor pantry' }]);
        if (!recipientName) recipientName = floor.name;
      }
      if (body.recipientUserId) {
        const u = await this.db.user.findUnique({ where: { id: body.recipientUserId }, select: { name: true } });
        if (!u) throw ApiError.validation([{ field: 'recipientUserId', message: 'user not found' }]);
        recipientName = u.name;
      }
      let recipientUserId = body.recipientUserId ?? null;
      if (body.requestId) {
        // FR-STK-007: stock is issued against an approved request that asks for this item; the requester is the recipient.
        const req = await this.db.request.findUnique({
          where: { id: body.requestId },
          select: { id: true, status: true, requesterId: true, requester: { select: { name: true } }, requestLinesByRequest: { where: { itemModelId: item.id }, select: { id: true } } },
        });
        if (!req) throw ApiError.validation([{ field: 'requestId', message: 'request not found' }]);
        if (req.status !== 'APPROVED' && req.status !== 'IN_FULFILMENT') throw ApiError.validation([{ field: 'requestId', message: 'request is not approved or in fulfilment' }]);
        if (!req.requestLinesByRequest.length) throw ApiError.validation([{ field: 'requestId', message: 'request has no line for this item' }]);
        if (!recipientUserId && !recipientName) {
          recipientUserId = req.requesterId;
          recipientName = req.requester.name;
        }
      }
      if (!recipientUserId && !recipientName) {
        throw ApiError.validation([{ field: 'recipientUserId', message: 'choose who receives the stock: a person, a floor or a name' }]);
      }
      const m = await this.ledger.move({
        itemModelId: item.id,
        stockLocationId: loc.id,
        type: 'ISSUE',
        quantity: D(body.quantity).neg(),
        reference: body.reference ?? null,
        requestId: body.requestId ?? null,
        recipientUserId,
        recipientName,
        performedById: principal.userId,
        note: body.note ?? null,
        deniedAction: AuditAction.STOCK_ISSUE,
      });
      await this.audit.record({
        action: AuditAction.STOCK_ISSUE,
        entityType: 'stock_movement',
        entityId: m.id,
        after: {
          itemModelId: item.id,
          stockLocationId: loc.id,
          quantity: body.quantity,
          balanceAfter: m.balanceAfter.toString(),
          recipient: recipientName,
          recipientUserId,
          recipientStockLocationId: body.recipientStockLocationId ?? null,
          requestId: body.requestId ?? null,
          reference: body.reference ?? null,
        },
      });
      return (await this.view([m.id]))[0];
    });
  }

  /**
   * Issue for an approved CONSUMABLE request line (FR-STK-007). Joins the transaction of the caller. See the port
   * for the contract.
   */
  async issueForRequestLine(input: IssueForRequestLineInput): Promise<IssuedStock> {
    return this.prisma.runInTx(async () => {
      const item = await this.ledger.stockableItem(input.itemModelId);
      this.ledger.assertQuantity(item, input.quantity);
      const stockLocationId = input.stockLocationId ?? (await this.defaultStore());
      const loc = await this.ledger.activeLocation(stockLocationId);
      const recipient = await this.db.user.findUnique({ where: { id: input.recipientUserId }, select: { id: true, name: true } });
      if (!recipient) throw ApiError.validation([{ field: 'recipientUserId', message: 'user not found' }]);
      const m = await this.ledger.move({
        itemModelId: item.id,
        stockLocationId: loc.id,
        type: 'ISSUE',
        quantity: D(input.quantity).neg(),
        reference: `${REQUEST_LINE_REFERENCE_PREFIX}${input.requestLineId}`,
        requestId: input.requestId,
        recipientUserId: recipient.id,
        recipientName: recipient.name,
        performedById: input.performedById,
        deniedAction: AuditAction.STOCK_ISSUE,
      });
      await this.audit.record({
        action: AuditAction.STOCK_ISSUE,
        entityType: 'stock_movement',
        entityId: m.id,
        after: {
          itemModelId: item.id,
          stockLocationId: loc.id,
          quantity: String(input.quantity),
          balanceAfter: m.balanceAfter.toString(),
          recipient: recipient.name,
          requestId: input.requestId,
          requestLineId: input.requestLineId,
        },
      });
      return { movementId: m.id, stockLocationId: loc.id, quantity: m.quantity.abs().toString(), balanceAfter: m.balanceAfter.toString(), unitCost: m.unitCost?.toString() ?? null };
    });
  }

  /** The Central Store: the only active STORE, or the first active STORE by name. */
  async defaultStore(): Promise<string> {
    const s = await this.db.stockLocation.findFirst({ where: { kind: 'STORE', archivedAt: null }, orderBy: { name: 'asc' }, select: { id: true } });
    if (!s) throw ApiError.businessRule('NO_STORE', 'There is no active store to issue from');
    return s.id;
  }

  /**
   * POST /stock/bulk-issue: store to floor pantry. Per line a BULK_ISSUE at the store and a TRANSFER_IN at the pantry
   * that points back at it through counterpartId, all in one transaction (FR-STK-008, BR-089).
   */
  async bulkIssue(body: BulkIssueBody, principal: Pick<Principal, 'userId'>) {
    return this.prisma.runInTx(async () => {
      const from = await this.ledger.activeLocation(body.fromStockLocationId, 'fromStockLocationId');
      const to = await this.ledger.activeLocation(body.toPantryId, 'toPantryId');
      if (from.kind !== 'STORE') throw ApiError.validation([{ field: 'fromStockLocationId', message: 'a bulk issue leaves a store' }]);
      if (to.kind !== 'PANTRY') throw ApiError.validation([{ field: 'toPantryId', message: 'a bulk issue goes to a floor pantry' }]);
      if (body.recipientUserId && !(await this.db.user.findUnique({ where: { id: body.recipientUserId }, select: { id: true } }))) {
        throw ApiError.validation([{ field: 'recipientUserId', message: 'user not found' }]);
      }
      const lines = this.mergeLines(body.lines);
      await this.ledger.lockLevels(lines.flatMap((l) => [from.id, to.id].map((stockLocationId) => ({ itemModelId: l.itemModelId, stockLocationId }))));
      const reference = `BULK-${randomUUID().slice(0, 8)}`;
      const ids: string[] = [];
      const summary: Record<string, unknown>[] = [];
      for (const l of lines) {
        const item = await this.ledger.stockableItem(l.itemModelId);
        this.ledger.assertQuantity(item, l.quantity);
        const out = await this.ledger.move({
          itemModelId: item.id,
          stockLocationId: from.id,
          type: 'BULK_ISSUE',
          quantity: l.quantity.neg(),
          reference,
          recipientUserId: body.recipientUserId ?? null,
          recipientName: body.recipientName,
          performedById: principal.userId,
          note: body.note ?? null,
          deniedAction: AuditAction.STOCK_BULK_ISSUE,
        });
        const inn = await this.ledger.move({
          itemModelId: item.id,
          stockLocationId: to.id,
          type: 'TRANSFER_IN',
          quantity: l.quantity,
          unitCost: out.unitCost ?? D(0),
          reference,
          counterpartId: out.id,
          recipientUserId: body.recipientUserId ?? null,
          recipientName: body.recipientName,
          performedById: principal.userId,
          note: body.note ?? null,
        });
        ids.push(out.id, inn.id);
        summary.push({ itemModelId: item.id, quantity: l.quantity.toString(), bulkIssueId: out.id, transferInId: inn.id });
      }
      await this.audit.record({
        action: AuditAction.STOCK_BULK_ISSUE,
        entityType: 'stock_movement',
        entityId: ids[0],
        after: { from: from.name, to: to.name, floorPantryId: to.id, recipientName: body.recipientName, reference, lines: summary },
      });
      return this.view(ids);
    });
  }

  /**
   * POST /stock/transfer: TRANSFER_OUT paired with TRANSFER_IN, sharing one reference. A transfer from a pantry to a
   * store is a return: TRANSFER_OUT paired with RETURN (FR-STK-009, FR-STK-010, BR-091).
   */
  async transfer(body: TransferBody, principal: Pick<Principal, 'userId'>) {
    return this.prisma.runInTx(async () => {
      if (body.fromStockLocationId === body.toStockLocationId) throw ApiError.validation([{ field: 'toStockLocationId', message: 'choose two different locations' }]);
      const from = await this.ledger.activeLocation(body.fromStockLocationId, 'fromStockLocationId');
      const to = await this.ledger.activeLocation(body.toStockLocationId, 'toStockLocationId');
      const isReturn = from.kind === 'PANTRY' && to.kind === 'STORE';
      const lines = this.mergeLines(body.lines);
      await this.ledger.lockLevels(lines.flatMap((l) => [from.id, to.id].map((stockLocationId) => ({ itemModelId: l.itemModelId, stockLocationId }))));
      const reference = `${isReturn ? 'RET' : 'TRF'}-${randomUUID().slice(0, 8)}`;
      const ids: string[] = [];
      const summary: Record<string, unknown>[] = [];
      for (const l of lines) {
        const item = await this.ledger.stockableItem(l.itemModelId);
        this.ledger.assertQuantity(item, l.quantity);
        const out = await this.ledger.move({
          itemModelId: item.id,
          stockLocationId: from.id,
          type: 'TRANSFER_OUT',
          quantity: l.quantity.neg(),
          reference,
          performedById: principal.userId,
          note: body.reason,
          deniedAction: AuditAction.STOCK_TRANSFER,
        });
        const inn = await this.ledger.move({
          itemModelId: item.id,
          stockLocationId: to.id,
          type: isReturn ? 'RETURN' : 'TRANSFER_IN',
          quantity: l.quantity,
          unitCost: out.unitCost ?? D(0),
          reference,
          counterpartId: out.id,
          performedById: principal.userId,
          note: body.reason,
        });
        ids.push(out.id, inn.id);
        summary.push({ itemModelId: item.id, quantity: l.quantity.toString(), outId: out.id, inId: inn.id });
      }
      await this.audit.record({
        action: AuditAction.STOCK_TRANSFER,
        entityType: 'stock_movement',
        entityId: ids[0],
        after: { from: from.name, to: to.name, isReturn, reference, reason: body.reason, lines: summary },
      });
      return this.view(ids);
    });
  }
}
