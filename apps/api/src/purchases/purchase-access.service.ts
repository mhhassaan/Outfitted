import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { ApprovalQueries } from '../approvals/approval-queries.service';
import { scopeFor, scopeWhere } from '../auth/scope';
import { ApiError } from '../common/api-error';
import type { Principal } from '../common/permissions';
import { PrismaService } from '../prisma/prisma.service';

export const PURCHASE_READ = 'purchases.read';
export const PURCHASE_CREATE = 'purchases.create';
export const PURCHASE_RECEIVE = 'purchases.receive';
export const PURCHASE_APPROVE = 'purchases.approve';

@Injectable()
export class PurchaseAccess {
  constructor(
    private readonly prisma: PrismaService,
    private readonly approvals: ApprovalQueries,
  ) {}

  async requestWhere(principal: Principal, permission = PURCHASE_READ, approvalRead = permission === PURCHASE_READ): Promise<Prisma.PurchaseRequestWhereInput> {
    const scope = scopeFor(principal, permission);
    if (scope === 'ALL') return {};
    const where: Prisma.PurchaseRequestWhereInput[] = [];
    if (scope) where.push(scopeWhere(scope, principal.userId, { ownerIdField: 'requesterId', ownerRelation: 'requester' }));
    if (approvalRead) {
      const ids = await this.approvals.visibleSubjectIds('PURCHASE', principal.userId);
      if (ids.length) where.push({ id: { in: ids } });
    }
    return where.length ? { OR: where } : { id: { in: [] } };
  }

  async orderWhere(principal: Principal, permission = PURCHASE_READ, approvalRead = permission === PURCHASE_READ): Promise<Prisma.PurchaseOrderWhereInput> {
    if (scopeFor(principal, permission) === 'ALL') return {};
    const request = { purchaseRequest: await this.requestWhere(principal, permission, approvalRead) };
    if (!approvalRead) return request;
    const ids = await this.approvals.visibleSubjectIds('PO_SHORT_CLOSE', principal.userId);
    return ids.length ? { OR: [request, { id: { in: ids } }] } : request;
  }

  async writableRequest(id: string, principal: Principal, ownerOnly = false) {
    const where = { AND: [{ id }, await this.requestWhere(principal, PURCHASE_CREATE), ...(ownerOnly ? [{ requesterId: principal.userId }] : [])] };
    const db = this.prisma.client;
    const exists = await db.purchaseRequest.findFirst({ where, select: { id: true } });
    if (!exists) {
      // A reader who lacks the write permission is refused, not told the request does not exist.
      if (!ownerOnly && (await db.purchaseRequest.findFirst({ where: { AND: [{ id }, await this.requestWhere(principal)] }, select: { id: true } }))) {
        throw ApiError.forbidden('You do not have permission to change this purchase request');
      }
      throw ApiError.notFound('Purchase request');
    }
    await this.lockRequest(id);
    const row = await db.purchaseRequest.findFirst({ where });
    if (!row) throw ApiError.notFound('Purchase request');
    return row;
  }

  async lockRequest(id: string): Promise<void> {
    await this.prisma.client.$queryRaw`SELECT id FROM purchase_requests WHERE id = ${id}::uuid FOR UPDATE`;
  }
  async lockOrder(id: string): Promise<void> {
    await this.prisma.client.$queryRaw`SELECT id FROM purchase_orders WHERE id = ${id}::uuid FOR UPDATE`;
  }
}
