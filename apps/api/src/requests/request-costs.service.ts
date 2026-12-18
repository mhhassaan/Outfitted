import { Injectable } from '@nestjs/common';
import type { RequestKind } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

export interface LineRef {
  itemModelId?: string | null;
  softwareLicenseId?: string | null;
  assetId?: string | null;
}

const two = (n: number | string | null | undefined) => (n === null || n === undefined ? '0.00' : Number(n).toFixed(2));

/**
 * Server-set line costs (FR-REQ-045). The client never sends a cost: it is read from the item model's default unit
 * cost, or from the weighted average cost of the receipts when the item model has stock; from the license price in
 * PKR for a license seat; from the item model of the asset for a replacement. A cost that is not known is 0.00 and
 * keeps the line out of the urgent fulfil-before-approval bypass. Returns and fault reports carry no value.
 */
@Injectable()
export class RequestCosts {
  constructor(private readonly prisma: PrismaService) {}

  private get db() {
    return this.prisma.client;
  }

  async unitCost(kind: RequestKind, ref: LineRef): Promise<string> {
    if (kind === 'RETURN' || kind === 'FAULT') return '0.00';
    if (ref.itemModelId) return this.itemModelCost(ref.itemModelId);
    if (ref.softwareLicenseId) {
      const l = await this.db.softwareLicense.findUnique({ where: { id: ref.softwareLicenseId }, select: { costPerSeat: true, exchangeRateToPkr: true } });
      return l ? two(Number(l.costPerSeat) * Number(l.exchangeRateToPkr)) : '0.00';
    }
    if (ref.assetId) {
      const a = await this.db.asset.findUnique({ where: { id: ref.assetId }, select: { itemModelId: true } });
      return a ? this.itemModelCost(a.itemModelId) : '0.00';
    }
    return '0.00';
  }

  private async itemModelCost(itemModelId: string): Promise<string> {
    const avg = await this.db.$queryRaw<{ avg: string | null }[]>`
      SELECT (SUM(m.quantity * m.unit_cost) / NULLIF(SUM(m.quantity), 0))::numeric(14,2)::text AS avg
        FROM stock_movements m
       WHERE m.item_model_id = ${itemModelId}::uuid AND m.type = 'RECEIVE' AND m.unit_cost IS NOT NULL
         AND EXISTS (SELECT 1 FROM stock_levels s WHERE s.item_model_id = ${itemModelId}::uuid AND s.quantity > 0)`;
    if (avg[0]?.avg && Number(avg[0].avg) > 0) return two(avg[0].avg);
    const m = await this.db.itemModel.findUnique({ where: { id: itemModelId }, select: { defaultUnitCost: true } });
    return two(m?.defaultUnitCost?.toString());
  }
}
