import { Injectable } from '@nestjs/common';
import { Prisma, PurchaseRequestStatus } from '@prisma/client';
import { isUUID } from 'class-validator';
import { ApprovalEngine } from '../approvals/approval-engine.service';
import { oneOf, parseListQuery } from '../approvals/list-query';
import { AuditAction } from '../audit/audit-actions';
import { AuditService } from '../audit/audit.service';
import { scopeFor } from '../auth/scope';
import { ApiError } from '../common/api-error';
import { ClockService } from '../common/clock.service';
import { parseSort, toPage } from '../common/pagination';
import type { Principal } from '../common/permissions';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { PURCHASE_CREATE, PurchaseAccess } from './purchase-access.service';
import { companyDate, draftOnly, money, purchaseSearch, reason, taxRate, totals } from './purchase-math';
import { PurchaseQuotesService } from './purchase-quotes.service';
import { PurchaseSources } from './purchase-sources.service';
import { ORDER_INCLUDE, PURCHASE_INCLUDE, PURCHASE_LIST_INCLUDE, PurchaseViews, purchaseHeader } from './purchase-view';
import type { CreatePurchaseBody, PurchaseLineBody, PurchaseReasonBody, UpdatePurchaseBody } from './purchases.dto';

@Injectable()
export class PurchasesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly clock: ClockService,
    private readonly settings: SettingsService,
    private readonly engine: ApprovalEngine,
    private readonly access: PurchaseAccess,
    private readonly sources: PurchaseSources,
    private readonly views: PurchaseViews,
    private readonly quotes: PurchaseQuotesService,
  ) {}

  private get db() {
    return this.prisma.client;
  }

  async list(raw: Record<string, unknown>, principal: Principal) {
    const query = parseListQuery(raw, ['status', 'vendorId']);
    const status = oneOf('status', query.filter.status, Object.values(PurchaseRequestStatus));
    const vendorId = query.filter.vendorId;
    if (vendorId?.some((id) => !isUUID(id))) throw new ApiError('INVALID_FILTER', 'vendorId must be a UUID');
    const sort = parseSort(query.sort, ['createdAt', 'number', 'status', 'totalEstimate'], [{ field: 'createdAt', direction: 'desc' }]);
    const search = query.q ? purchaseSearch(query.q, 'PR') : undefined;
    const where: Prisma.PurchaseRequestWhereInput = {
      AND: [
        await this.access.requestWhere(principal),
        { status: status && { in: status }, vendorId: vendorId && { in: vendorId } },
        ...(query.q
          ? [
              {
                OR: [
                  ...(search === undefined ? [] : [{ number: search }]),
                  { justification: { contains: query.q, mode: 'insensitive' as const } },
                  { vendor: { name: { contains: query.q, mode: 'insensitive' as const } } },
                ],
              },
            ]
          : []),
      ],
    };
    const [rows, count] = await Promise.all([
      this.db.purchaseRequest.findMany({
        where,
        include: PURCHASE_LIST_INCLUDE,
        orderBy: [...sort.map((entry) => ({ [entry.field]: entry.direction })), { id: 'asc' }],
        skip: query.page.skip,
        take: query.page.take,
      }),
      this.db.purchaseRequest.count({ where }),
    ]);
    return toPage(rows.map(purchaseHeader), count, query.page);
  }

  async get(id: string, principal: Principal) {
    const row = await this.db.purchaseRequest.findFirst({ where: { AND: [{ id }, await this.access.requestWhere(principal)] }, include: PURCHASE_INCLUDE });
    if (!row) throw ApiError.notFound('Purchase request');
    return this.views.request(row, principal);
  }

  private async detail(id: string, principal: Principal) {
    return this.views.request(await this.db.purchaseRequest.findUniqueOrThrow({ where: { id }, include: PURCHASE_INCLUDE }), principal);
  }

  async create(body: CreatePurchaseBody, principal: Principal) {
    if (!principal.permissions.has(PURCHASE_CREATE)) throw ApiError.forbidden('Missing purchasing permission');
    return this.prisma.runInTx(async () => {
      const [department, source] = await Promise.all([
        this.db.department.findFirst({ where: { id: body.departmentId, archivedAt: null }, select: { id: true } }),
        this.sources.resolve(body, principal),
      ]);
      if (!department) throw ApiError.validation([{ field: 'departmentId', message: 'department is missing or archived' }]);
      if (scopeFor(principal, PURCHASE_CREATE) === 'OWN') {
        const user = await this.db.user.findUnique({ where: { id: principal.userId }, select: { departmentId: true } });
        if (user?.departmentId !== department.id) throw ApiError.notFound('Department');
      }
      await this.vendor(source.vendorId);
      if (body.sourceRequestLineId) {
        // One open purchase request per request line: a second one would buy the same thing twice.
        const open = await this.db.purchaseRequest.findFirst({
          where: { sourceRequestLineId: body.sourceRequestLineId, status: { notIn: ['REJECTED', 'CANCELLED', 'SHORT_CLOSED'] } },
          select: { id: true, number: true, status: true },
        });
        if (open)
          throw ApiError.conflict(`Purchase request PR-${String(open.number).padStart(6, '0')} already covers this request line (${open.status.toLowerCase().replace(/_/g, ' ')})`, {
            purchaseRequestId: open.id,
          });
      }
      const justification = body.justification.trim();
      if (!justification || justification.length > 2000) throw ApiError.validation([{ field: 'justification', message: 'must be 1 to 2,000 characters' }]);
      const { lines, categories, net, salesTax, gross } = await this.prepareLines(source.lines);
      const purchase = await this.db.purchaseRequest.create({
        data: {
          departmentId: department.id,
          requesterId: principal.userId,
          vendorId: source.vendorId,
          requestId: source.requestId,
          sourceRequestLineId: body.sourceRequestLineId,
          sourceStockLevelId: body.sourceStockLevelId,
          sourceSoftwareLicenseId: body.sourceSoftwareLicenseId,
          justification,
          currency: 'PKR',
          quoteExceptionReason: body.quoteExceptionReason?.trim(),
          subtotalEstimate: net,
          taxEstimate: salesTax,
          totalEstimate: gross,
          isItOrSoftware: categories,
          purchaseRequestLinesByPurchaseRequest: { createMany: { data: lines } },
        },
      });
      await this.audit.record({ action: AuditAction.PURCHASE_REQUEST_CREATE, entityType: 'purchase_request', entityId: purchase.id, after: { ...purchase, lines } });
      if (body.submit) await this.submitDraft(purchase.id);
      return this.detail(purchase.id, principal);
    });
  }

  async update(id: string, body: UpdatePurchaseBody, principal: Principal, version?: number) {
    return this.prisma.runInTx(async () => {
      const purchase = await this.access.writableRequest(id, principal);
      draftOnly(purchase.status);
      if (version !== undefined && purchase.version !== version) throw ApiError.conflict('The purchase request changed', { version: purchase.version });
      await this.vendor(body.vendorId);
      const calculated = body.lines ? await this.prepareLines(body.lines) : undefined;
      const clearSelection = Boolean(purchase.selectedQuoteId && (calculated || (body.vendorId !== undefined && body.vendorId !== purchase.vendorId)));
      if (clearSelection) await this.db.purchaseQuote.update({ where: { id: purchase.selectedQuoteId! }, data: { isSelected: false } });
      if (calculated) await this.db.purchaseRequestLine.deleteMany({ where: { purchaseRequestId: id } });
      const updated = await this.db.purchaseRequest.update({
        where: { id },
        data: {
          vendorId: body.vendorId,
          justification: body.justification?.trim(),
          quoteExceptionReason: body.quoteExceptionReason?.trim() ?? body.quoteExceptionReason,
          ...(clearSelection ? { selectedQuoteId: null } : {}),
          ...(calculated
            ? {
                subtotalEstimate: calculated.net,
                taxEstimate: calculated.salesTax,
                totalEstimate: calculated.gross,
                isItOrSoftware: calculated.categories,
                purchaseRequestLinesByPurchaseRequest: { createMany: { data: calculated.lines } },
              }
            : {}),
          version: { increment: 1 },
        },
      });
      await this.audit.record({ action: AuditAction.PURCHASE_REQUEST_UPDATE, entityType: 'purchase_request', entityId: id, before: purchase, after: updated });
      if (body.selectedQuoteId !== undefined) await this.quotes.select(id, body.selectedQuoteId, {}, principal);
      return this.detail(id, principal);
    });
  }

  async submit(id: string, principal: Principal) {
    return this.prisma.runInTx(async () => {
      const purchase = await this.access.writableRequest(id, principal);
      draftOnly(purchase.status);
      await this.submitDraft(id);
      return this.detail(id, principal);
    });
  }

  private async submitDraft(id: string) {
    const row = await this.db.purchaseRequest.findUniqueOrThrow({ where: { id }, include: PURCHASE_INCLUDE });
    const quoteThreshold = await this.settings.get<number>('purchase.quotesRequiredAbove');
    const today = companyDate(this.clock.now());
    const quotes = row.purchaseQuotesByPurchaseRequest.filter((quote) => quote.attachmentId && (!quote.validUntil || quote.validUntil >= today));
    const selected = quotes.find((quote) => quote.id === row.selectedQuoteId && quote.isSelected);
    if (row.selectedQuoteId && !selected) throw ApiError.validation([{ field: 'selectedQuoteId', message: 'select a current quote with its attachment' }]);
    if (
      row.totalEstimate.gte(quoteThreshold) &&
      !(quotes.length === 3 && new Set(quotes.map((quote) => quote.vendorId)).size === 3 && selected) &&
      (row.quoteExceptionReason?.trim().length ?? 0) < 10
    ) {
      throw new ApiError('QUOTES_REQUIRED', 'Attach three current quotes and select one, or provide a written exception of at least 10 characters', {
        threshold: quoteThreshold,
        quoteCount: quotes.length,
      });
    }
    const chain = await this.engine.submit('PURCHASE', id);
    await this.audit.record({
      action: AuditAction.PURCHASE_REQUEST_SUBMIT,
      entityType: 'purchase_request',
      entityId: id,
      before: { status: row.status },
      after: { status: 'PENDING_APPROVAL', gross: row.totalEstimate, chain: this.engine.chainAuditShape(chain.plan), quoteExceptionReason: row.quoteExceptionReason },
    });
  }

  async cancel(id: string, body: PurchaseReasonBody, principal: Principal) {
    const note = reason(body.reason);
    return this.prisma.runInTx(async () => {
      const scope = await this.access.requestWhere(principal, PURCHASE_CREATE);
      const orders = await this.db.purchaseOrder.findMany({
        where: { purchaseRequestId: id, status: { not: 'CANCELLED' }, purchaseRequest: scope },
        select: { id: true },
        orderBy: { id: 'asc' },
      });
      for (const order of orders) await this.access.lockOrder(order.id);
      const purchase = await this.access.writableRequest(id, principal);
      if (!['DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'ORDERED'].includes(purchase.status)) {
        throw new ApiError('INVALID_TRANSITION', 'A purchase request can only be cancelled before a receipt', { status: purchase.status });
      }
      const active = await this.db.purchaseOrder.findMany({
        where: { purchaseRequestId: id, status: { not: 'CANCELLED' } },
        select: { id: true, status: true, _count: { select: { goodsReceiptsByPurchaseOrder: true } } },
      });
      if (active.some((order) => !orders.some((locked) => locked.id === order.id))) throw ApiError.conflict('An order was created while cancelling the purchase request. Retry the cancellation.');
      if (active.some((order) => order._count.goodsReceiptsByPurchaseOrder)) throw new ApiError('INVALID_TRANSITION', 'A purchase request with a receipt cannot be cancelled');
      for (const order of active) {
        await this.db.purchaseOrder.update({ where: { id: order.id }, data: { status: 'CANCELLED', version: { increment: 1 } } });
        await this.audit.record({
          action: AuditAction.PURCHASE_ORDER_CANCEL,
          entityType: 'purchase_order',
          entityId: order.id,
          before: { status: order.status },
          after: { status: 'CANCELLED' },
          reason: note,
        });
      }
      await this.engine.cancelOpen('PURCHASE', id);
      await this.db.purchaseRequest.update({ where: { id }, data: { status: 'CANCELLED', version: { increment: 1 } } });
      await this.audit.record({
        action: AuditAction.PURCHASE_REQUEST_CANCEL,
        entityType: 'purchase_request',
        entityId: id,
        before: { status: purchase.status },
        after: { status: 'CANCELLED' },
        reason: note,
      });
      return this.detail(id, principal);
    });
  }

  async createOrder(id: string, principal: Principal, vendorId?: string) {
    return this.prisma.runInTx(async () => {
      const request = await this.access.writableRequest(id, principal);
      if (request.status !== 'APPROVED') throw new ApiError('NOT_FULLY_APPROVED', 'The purchase request must be fully approved', { status: request.status });
      if (request.vendorId && vendorId && request.vendorId !== vendorId) throw ApiError.validation([{ field: 'vendorId', message: 'must match the approved vendor' }]);
      const selectedVendor = await this.vendor(request.vendorId ?? vendorId);
      if (!selectedVendor) throw ApiError.validation([{ field: 'vendorId', message: 'a vendor is required to create the order' }]);
      if (await this.db.purchaseOrder.count({ where: { purchaseRequestId: id, status: { not: 'CANCELLED' } } })) throw ApiError.conflict('This purchase request already has an order');
      const lines = await this.db.purchaseRequestLine.findMany({ where: { purchaseRequestId: id } });
      const withholding = request.totalEstimate.mul(selectedVendor.withholdingRate).div(100).toDecimalPlaces(2);
      const order = await this.db.purchaseOrder.create({
        data: {
          purchaseRequestId: id,
          createdById: principal.userId,
          vendorId: selectedVendor.id,
          currency: request.currency,
          paymentTerms: selectedVendor.paymentTerms,
          subtotal: request.subtotalEstimate,
          taxAmount: request.taxEstimate,
          total: request.totalEstimate,
          withholdingTaxRate: selectedVendor.withholdingRate,
          withholdingTaxAmount: withholding,
          netPayable: request.totalEstimate.minus(withholding),
          purchaseOrderLinesByPurchaseOrder: {
            createMany: {
              data: lines.map((line) => ({
                purchaseRequestLineId: line.id,
                itemModelId: line.itemModelId,
                softwareLicenseId: line.softwareLicenseId,
                description: line.description,
                quantityOrdered: line.quantity,
                unitPrice: line.estimatedUnitCost,
                taxRate: line.taxRate,
              })),
            },
          },
        },
        include: ORDER_INCLUDE,
      });
      if (!request.vendorId) await this.db.purchaseRequest.update({ where: { id }, data: { vendorId: order.vendorId, version: { increment: 1 } } });
      await this.audit.record({
        action: AuditAction.PURCHASE_ORDER_CREATE,
        entityType: 'purchase_order',
        entityId: order.id,
        after: { purchaseRequestId: id, number: order.number, vendorId: order.vendorId, total: order.total },
      });
      return this.views.order(order);
    });
  }

  private async vendor(id: string | null | undefined) {
    if (!id) return null;
    const vendor = await this.db.vendor.findFirst({ where: { id, archivedAt: null } });
    if (!vendor) throw ApiError.validation([{ field: 'vendorId', message: 'vendor is missing or archived' }]);
    return vendor;
  }

  private async prepareLines(body: PurchaseLineBody[]) {
    if (!body.length || body.length > 100) throw ApiError.validation([{ field: 'lines', message: 'provide 1 to 100 lines' }]);
    const [items, licenses] = await Promise.all([
      this.db.itemModel.findMany({
        where: { id: { in: body.flatMap((line) => (line.itemModelId ? [line.itemModelId] : [])) }, archivedAt: null },
        include: { category: { select: { name: true, parentId: true } } },
      }),
      this.db.softwareLicense.findMany({ where: { id: { in: body.flatMap((line) => (line.softwareLicenseId ? [line.softwareLicenseId] : [])) }, archivedAt: null } }),
    ]);
    const itemById = new Map(items.map((item) => [item.id, item]));
    // The approval rule tests the root category (Laptop sits under IT), so walk up to it the same way.
    const rootName = async (category: { name: string; parentId: string | null }) => {
      let current = category;
      for (let depth = 0; current.parentId && depth < 10; depth++) {
        const parent = await this.db.category.findUnique({ where: { id: current.parentId }, select: { name: true, parentId: true } });
        if (!parent) break;
        current = parent;
      }
      return current.name;
    };
    const itRoots = await Promise.all(items.map(async (item) => ['IT', 'Software', 'Cloud'].includes(await rootName(item.category)) || ['IT', 'Software', 'Cloud'].includes(item.category.name)));
    const licenseIds = new Set(licenses.map((license) => license.id));
    const lines = body.map((line, i) => {
      const field = `lines[${i}]`;
      if (
        Boolean(line.itemModelId) === Boolean(line.softwareLicenseId) ||
        (line.itemModelId && !itemById.has(line.itemModelId)) ||
        (line.softwareLicenseId && !licenseIds.has(line.softwareLicenseId))
      ) {
        throw ApiError.validation([{ field, message: 'select exactly one active item model or software license' }]);
      }
      const description = line.description.trim();
      if (!description || description.length > 200 || !Number.isInteger(line.quantity) || line.quantity < 1 || line.quantity > 10000) {
        throw ApiError.validation([{ field, message: 'provide a description and an integer quantity from 1 to 10,000' }]);
      }
      return {
        itemModelId: line.itemModelId,
        softwareLicenseId: line.softwareLicenseId,
        description,
        quantity: line.quantity,
        estimatedUnitCost: money(line.estimatedUnitCost, `${field}.estimatedUnitCost`),
        taxRate: taxRate(line.taxRate ?? 0),
      };
    });
    return {
      lines,
      categories: licenses.length > 0 || itRoots.some(Boolean),
      ...totals(lines.map((line) => ({ ...line, unitPrice: line.estimatedUnitCost }))),
    };
  }
}
