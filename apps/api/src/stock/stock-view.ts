import { Prisma } from '@prisma/client';

export const MOVEMENT_INCLUDE = {
  itemModel: { select: { id: true, name: true, unit: true, sku: true } },
  stockLocation: { select: { id: true, name: true, kind: true, location: { select: { id: true, name: true, floorNumber: true } } } },
  performedBy: { select: { id: true, name: true } },
  recipientUser: { select: { id: true, name: true } },
} satisfies Prisma.StockMovementInclude;
export type MovementRow = Prisma.StockMovementGetPayload<{ include: typeof MOVEMENT_INCLUDE }>;

export function toMovementView(m: MovementRow) {
  return {
    id: m.id,
    type: m.type,
    itemModel: m.itemModel,
    stockLocation: { id: m.stockLocation.id, name: m.stockLocation.name, kind: m.stockLocation.kind, floor: m.stockLocation.location?.floorNumber ?? null },
    quantity: m.quantity.toString(),
    balanceAfter: m.balanceAfter.toString(),
    unitCost: m.unitCost?.toString() ?? null,
    value: m.unitCost ? m.quantity.abs().mul(m.unitCost).toDecimalPlaces(2).toString() : null,
    currency: m.currency,
    reasonCode: m.reasonCode,
    reference: m.reference,
    counterpartId: m.counterpartId,
    reversesMovementId: m.reversesMovementId,
    goodsReceiptLineId: m.goodsReceiptLineId,
    stockAdjustmentId: m.stockAdjustmentId,
    stockCountLineId: m.stockCountLineId,
    requestId: m.requestId,
    approvalId: m.approvalId,
    performedBy: m.performedBy,
    recipient: m.recipientUser ? { id: m.recipientUser.id, name: m.recipientUser.name } : m.recipientName ? { id: null, name: m.recipientName } : null,
    occurredAt: m.occurredAt.toISOString(),
    note: m.note,
  };
}
export type MovementView = ReturnType<typeof toMovementView>;
