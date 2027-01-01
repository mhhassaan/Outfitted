import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ApprovalQueries } from '../approvals/approval-queries.service';
import { scopeFor, scopeWhere } from '../auth/scope';
import { ApiError } from '../common/api-error';
import type { Principal } from '../common/permissions';
import { PrismaService } from '../prisma/prisma.service';
import type { CreatePurchaseBody, PurchaseLineBody } from './purchases.dto';

@Injectable()
export class PurchaseSources {
  constructor(
    private readonly prisma: PrismaService,
    private readonly approvals: ApprovalQueries,
  ) {}

  async resolve(body: CreatePurchaseBody, principal: Principal) {
    const db = this.prisma.client;
    const sourceCount = Number(Boolean(body.sourceStockLevelId)) + Number(Boolean(body.requestId || body.sourceRequestLineId)) + Number(Boolean(body.sourceSoftwareLicenseId));
    if (sourceCount > 1) throw ApiError.validation([{ field: 'source', message: 'choose only one purchase source' }]);

    let lines: PurchaseLineBody[] = [];
    let vendorId: string | null = null;
    let requestId: string | null = null;

    if (body.sourceStockLevelId) {
      if (!principal.permissions.has('stock.read')) throw ApiError.notFound('Stock level');
      const stock = await db.stockLevel.findUnique({ where: { id: body.sourceStockLevelId }, include: { itemModel: true } });
      if (!stock || stock.itemModel.archivedAt) throw ApiError.notFound('Stock level');
      const { itemModel } = stock;
      const point = stock.reorderPoint ?? itemModel.reorderPoint ?? new Prisma.Decimal(0);
      const suggested = itemModel.reorderQuantity ?? point.mul(2).minus(stock.quantity);
      vendorId = itemModel.preferredVendorId;
      lines = [
        {
          itemModelId: itemModel.id,
          description: itemModel.name,
          quantity: Math.min(10_000, Math.max(1, suggested.ceil().toNumber())),
          estimatedUnitCost: (itemModel.lastUnitPrice ?? itemModel.defaultUnitCost ?? 0).toString(),
        },
      ];
    }

    if (body.sourceSoftwareLicenseId) {
      const scope = scopeFor(principal, 'licenses.read');
      if (!scope) throw ApiError.notFound('Software license');
      const license = await db.softwareLicense.findFirst({
        where: { id: body.sourceSoftwareLicenseId, archivedAt: null, ...scopeWhere(scope, principal.userId, { ownerIdField: 'ownerId', ownerRelation: 'owner' }) },
      });
      if (!license) throw ApiError.notFound('Software license');
      vendorId = license.vendorId;
      const unitCost = license.currency === 'USD' ? license.costPerSeat.mul(license.exchangeRateToPkr).toDecimalPlaces(2) : license.costPerSeat;
      lines = [{ softwareLicenseId: license.id, description: license.name, quantity: 1, estimatedUnitCost: unitCost.toFixed(2) }];
    }

    if (body.requestId || body.sourceRequestLineId) {
      const allowed: Prisma.RequestWhereInput[] = [];
      for (const permission of ['requests.read', 'requests.fulfil']) {
        const scope = scopeFor(principal, permission);
        if (scope) allowed.push(scopeWhere(scope, principal.userId, { ownerIdField: 'requesterId', ownerRelation: 'requester' }));
      }
      const approvalIds = await this.approvals.visibleSubjectIds('REQUEST', principal.userId);
      allowed.push({ id: { in: approvalIds } });
      const request = await db.request.findFirst({
        where: {
          id: body.requestId ?? undefined,
          ...(body.sourceRequestLineId ? { requestLinesByRequest: { some: { id: body.sourceRequestLineId } } } : {}),
          // An ALL scope gives an empty fragment, and Prisma matches nothing for OR: [{}], so skip the OR then.
          ...(allowed.some((where) => Object.keys(where).length === 0) ? {} : { OR: allowed }),
        },
        include: { requestLinesByRequest: { include: { itemModel: true, softwareLicense: true, asset: { include: { itemModel: true } } } } },
      });
      if (!request) throw ApiError.notFound('Request');
      requestId = request.id;
      const candidates = body.sourceRequestLineId ? request.requestLinesByRequest.filter((line) => line.id === body.sourceRequestLineId) : request.requestLinesByRequest;
      lines = candidates.flatMap((line) => {
        const quantity = line.quantity.minus(line.fulfilledQuantity).ceil().toNumber();
        const model = line.itemModel ?? line.asset?.itemModel;
        const license = line.softwareLicense;
        if (quantity <= 0 || line.cancelledAt || (!model && !license)) return [];
        vendorId ??= model?.preferredVendorId ?? license?.vendorId ?? null;
        return [
          {
            itemModelId: model?.id,
            softwareLicenseId: license?.id,
            description: model?.name ?? license?.name ?? '',
            quantity,
            estimatedUnitCost: (line.estimatedUnitCost.isPositive() ? line.estimatedUnitCost : (model?.lastUnitPrice ?? model?.defaultUnitCost ?? line.estimatedUnitCost)).toFixed(2),
          },
        ];
      });
    }
    return { lines: body.lines ?? lines, vendorId: body.vendorId !== undefined ? body.vendorId : vendorId, requestId };
  }
}
