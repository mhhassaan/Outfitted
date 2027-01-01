import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { Prisma, type PurchaseRequestLine } from '@prisma/client';
import { AuditAction } from '../audit/audit-actions';
import { AuditService } from '../audit/audit.service';
import { ApiError } from '../common/api-error';
import { ClockService } from '../common/clock.service';
import type { Principal } from '../common/permissions';
import { AttachmentOwnerRegistry } from '../master/attachments/attachment-owner.registry';
import { AttachmentStorage } from '../master/attachments/attachment-storage.service';
import { AttachmentsService } from '../master/attachments/attachments.service';
import { PrismaService } from '../prisma/prisma.service';
import { PURCHASE_CREATE, PURCHASE_READ, PurchaseAccess } from './purchase-access.service';
import { companyDate, draftOnly, money, parseDate, pricesFor, reason, totals } from './purchase-math';
import { PURCHASE_INCLUDE, PurchaseViews, quoteView } from './purchase-view';
import type { AddQuoteBody, SelectQuoteBody } from './purchases.dto';

@Injectable()
export class PurchaseQuotesService implements OnModuleInit {
  private readonly logger = new Logger(PurchaseQuotesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly clock: ClockService,
    private readonly access: PurchaseAccess,
    private readonly views: PurchaseViews,
    private readonly owners: AttachmentOwnerRegistry,
    private readonly attachments: AttachmentsService,
    private readonly storage: AttachmentStorage,
  ) {}

  onModuleInit(): void {
    for (const ownerType of ['PURCHASE_REQUEST', 'PURCHASE_ORDER', 'PURCHASE_QUOTE'] as const) {
      this.owners.register({
        ownerType,
        canRead: async (principal, id) => {
          if (ownerType === 'PURCHASE_ORDER') return !!(await this.db.purchaseOrder.findFirst({ where: { AND: [{ id }, await this.access.orderWhere(principal)] }, select: { id: true } }));
          const scope = await this.access.requestWhere(principal);
          if (ownerType === 'PURCHASE_REQUEST') return !!(await this.db.purchaseRequest.findFirst({ where: { AND: [{ id }, scope] }, select: { id: true } }));
          return !!(await this.db.purchaseQuote.findFirst({
            where: { id, purchaseRequest: { OR: [scope, { requesterId: principal.userId, AND: [await this.access.requestWhere(principal, PURCHASE_CREATE)] }] } },
            select: { id: true },
          }));
        },
        canWrite: async (principal, id) => {
          if (ownerType === 'PURCHASE_ORDER')
            return !!(await this.db.purchaseOrder.findFirst({
              where: { AND: [{ id, status: 'DRAFT' }, await this.access.orderWhere(principal, PURCHASE_CREATE)] },
              select: { id: true },
            }));
          const scope = await this.access.requestWhere(principal, PURCHASE_CREATE);
          if (ownerType === 'PURCHASE_REQUEST') return !!(await this.db.purchaseRequest.findFirst({ where: { AND: [{ id, status: 'DRAFT' }, scope] }, select: { id: true } }));
          return !!(await this.db.purchaseQuote.findFirst({
            where: { id, purchaseRequest: { AND: [{ status: 'DRAFT', requesterId: principal.userId }, scope] } },
            select: { id: true },
          }));
        },
      });
    }
  }

  private get db() {
    return this.prisma.client;
  }

  async list(id: string, principal: Principal) {
    const parent = await this.db.purchaseRequest.findFirst({
      where: { AND: [{ id }, await this.access.requestWhere(principal, PURCHASE_READ)] },
      include: { purchaseQuotesByPurchaseRequest: { include: { vendor: { select: { id: true, name: true } } }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] } },
    });
    if (!parent) throw ApiError.notFound('Purchase request');
    return parent.purchaseQuotesByPurchaseRequest.map(quoteView);
  }

  async add(id: string, body: AddQuoteBody, file: Express.Multer.File | undefined, principal: Principal) {
    let storageKey: string | undefined;
    try {
      return await this.prisma.runInTx(async () => {
        const purchase = await this.access.writableRequest(id, principal, true);
        draftOnly(purchase.status);
        const quotes = await this.db.purchaseQuote.findMany({ where: { purchaseRequestId: id }, select: { vendorId: true, quoteRef: true } });
        if (quotes.length >= 3) throw ApiError.conflict('At most three quotes may be attached to a purchase request');
        const quoteRef = body.quoteRef.trim();
        if (!quoteRef || quoteRef.length > 60) throw ApiError.validation([{ field: 'quoteRef', message: 'must be 1 to 60 characters' }]);
        if (quotes.some((quote) => quote.vendorId === body.vendorId && quote.quoteRef === quoteRef)) throw ApiError.conflict('This vendor quote reference is already attached');
        const vendor = await this.db.vendor.findFirst({ where: { id: body.vendorId, archivedAt: null }, select: { id: true, name: true } });
        if (!vendor) throw ApiError.validation([{ field: 'vendorId', message: 'vendor is missing or archived' }]);
        const quoteDate = companyDate(this.clock.now());
        const validUntil = body.validUntil ? parseDate(body.validUntil, 'validUntil') : null;
        if (validUntil && validUntil < quoteDate) throw ApiError.validation([{ field: 'validUntil', message: 'must be on or after today' }]);
        const quote = await this.db.purchaseQuote.create({
          data: { purchaseRequestId: id, vendorId: vendor.id, quoteRef, amount: money(body.amount, 'amount'), currency: purchase.currency, quoteDate, validUntil },
        });
        const uploaded = await this.attachments.upload(file, { ownerId: quote.id, ownerType: 'PURCHASE_QUOTE', kind: 'QUOTE' }, principal);
        const attachment = await this.db.attachment.findUniqueOrThrow({ where: { id: uploaded.id }, select: { storageKey: true } });
        storageKey = attachment.storageKey;
        const saved = await this.db.purchaseQuote.update({ where: { id: quote.id }, data: { attachmentId: uploaded.id } });
        await this.db.purchaseRequest.update({ where: { id }, data: { version: { increment: 1 } } });
        await this.audit.record({ action: AuditAction.PURCHASE_QUOTE_ADD, entityType: 'purchase_quote', entityId: quote.id, after: saved });
        return quoteView({ ...saved, vendor });
      });
    } catch (error) {
      if (storageKey) await this.storage.discard(storageKey);
      throw error;
    }
  }

  async select(id: string, quoteId: string, body: SelectQuoteBody, principal: Principal) {
    return this.prisma.runInTx(async () => {
      const purchase = await this.access.writableRequest(id, principal, true);
      draftOnly(purchase.status);
      const today = companyDate(this.clock.now());
      const candidates = await this.db.purchaseQuote.findMany({
        where: { purchaseRequestId: id, attachmentId: { not: null }, OR: [{ validUntil: null }, { validUntil: { gte: today } }], vendor: { archivedAt: null } },
        orderBy: [{ amount: 'asc' }, { id: 'asc' }],
      });
      const quote = candidates.find((candidate) => candidate.id === quoteId);
      if (!quote) throw ApiError.notFound('Current purchase quote');
      const note = body.reason?.trim();
      if (quote.amount.gt(candidates[0].amount) && (note?.length ?? 0) < 10) {
        throw ApiError.businessRule('FR-PUR-026', 'A reason is required to choose a quote that is not the lowest. Use at least 10 characters.');
      }

      const lines = await this.db.purchaseRequestLine.findMany({ where: { purchaseRequestId: id }, orderBy: [{ quantity: 'asc' }, { id: 'asc' }] });
      const priced = body.lines
        ? pricesFor(lines, body.lines).map(({ line, price, rate }) => ({ id: line.id, quantity: line.quantity, unitPrice: price ?? line.estimatedUnitCost, taxRate: rate }))
        : pricesFromQuote(lines, quote.amount, purchase.totalEstimate);
      const value = totals(priced);
      if (!value.gross.eq(quote.amount)) throw ApiError.validation([{ field: 'lines', message: 'agreed line prices and sales tax must add up to the quote amount' }]);
      for (const line of priced) {
        await this.db.purchaseRequestLine.update({
          where: { id: line.id },
          data: { estimatedUnitCost: line.unitPrice, taxRate: line.taxRate },
        });
      }
      await this.db.purchaseQuote.updateMany({ where: { purchaseRequestId: id, isSelected: true, id: { not: quoteId } }, data: { isSelected: false } });
      await this.db.purchaseQuote.update({ where: { id: quoteId }, data: { isSelected: true, note: note ?? null } });
      const updated = await this.db.purchaseRequest.update({
        where: { id },
        data: { selectedQuoteId: quoteId, vendorId: quote.vendorId, subtotalEstimate: value.net, taxEstimate: value.salesTax, totalEstimate: value.gross, version: { increment: 1 } },
        include: PURCHASE_INCLUDE,
      });
      await this.audit.record({
        action: AuditAction.PURCHASE_QUOTE_SELECT,
        entityType: 'purchase_quote',
        entityId: quoteId,
        before: { selectedQuoteId: purchase.selectedQuoteId, vendorId: purchase.vendorId, gross: purchase.totalEstimate },
        after: { purchaseRequestId: id, vendorId: quote.vendorId, gross: value.gross, lowestQuote: quote.amount.eq(candidates[0].amount) },
        reason: note,
      });
      return this.views.request(updated, principal);
    });
  }

  async remove(id: string, quoteId: string, principal: Principal, comment = 'Withdrawn from draft purchase request') {
    const note = reason(comment);
    const keys = await this.prisma.runInTx(async () => {
      const purchase = await this.access.writableRequest(id, principal, true);
      draftOnly(purchase.status);
      const quote = await this.db.purchaseQuote.findFirst({ where: { id: quoteId, purchaseRequestId: id } });
      if (!quote) throw ApiError.notFound('Purchase quote');
      await this.db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'attachments:' + quoteId}))`;
      const attachments = await this.db.attachment.findMany({ where: { ownerType: 'PURCHASE_QUOTE', ownerId: quoteId } });
      await this.db.purchaseRequest.update({
        where: { id },
        data: { ...(purchase.selectedQuoteId === quoteId ? { selectedQuoteId: null } : {}), version: { increment: 1 } },
      });
      await this.db.purchaseQuote.delete({ where: { id: quoteId } });
      await this.db.attachment.deleteMany({ where: { id: { in: attachments.map((attachment) => attachment.id) } } });
      for (const attachment of attachments) {
        await this.audit.record({
          action: AuditAction.ATTACHMENT_REMOVE,
          entityType: 'attachment',
          entityId: attachment.id,
          before: { ownerType: attachment.ownerType, ownerId: quoteId, kind: attachment.kind, fileName: attachment.fileName },
          reason: note,
        });
      }
      await this.audit.record({ action: AuditAction.PURCHASE_QUOTE_REMOVE, entityType: 'purchase_quote', entityId: quote.id, before: quote, reason: note });
      return attachments.map((attachment) => attachment.storageKey);
    });
    await Promise.all(keys.map((key) => this.storage.retire(key).catch(() => this.logger.warn('Could not retire a removed quote file'))));
  }
}

function pricesFromQuote(lines: PurchaseRequestLine[], amount: Prisma.Decimal, estimate: Prisma.Decimal) {
  const factor = amount.div(estimate);
  const prices = lines.map((line) => ({
    id: line.id,
    quantity: line.quantity,
    taxRate: line.taxRate,
    unitPrice: Prisma.Decimal.max('0.01', line.estimatedUnitCost.mul(factor).toDecimalPlaces(2)),
  }));
  if (totals(prices).gross.eq(amount)) return prices;

  // Try assigning the rounding difference to any single line, preferring smaller quantities.
  for (const line of prices) {
    const remaining = amount.minus(totals(prices.filter((price) => price.id !== line.id)).gross);
    if (remaining.lte(0)) continue;
    const suggested = remaining.div(line.quantity).div(line.taxRate.div(100).add(1)).toDecimalPlaces(2);
    if (suggested.lte(0) || !totals([{ ...line, unitPrice: suggested }]).gross.eq(remaining)) continue;
    line.unitPrice = suggested;
    return prices;
  }
  throw ApiError.validation([{ field: 'lines', message: 'enter agreed unit prices and sales tax that add up to the quote amount' }]);
}
