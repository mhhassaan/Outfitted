import { Prisma } from '@prisma/client';
import type { Db } from '../../prisma/prisma.service';

export interface ItemModelPrice {
  unitCost: string;
  receivedAt: string;
}

/** The three accepted receipt prices preceding the latest one, excluding reversed receipts. */
export async function previousItemModelPrices(db: Db, itemModelIds: string[]): Promise<Map<string, ItemModelPrice[]>> {
  if (!itemModelIds.length) return new Map();
  const rows = await db.$queryRaw<{ item_model_id: string; unit_cost: Prisma.Decimal; received_at: Date }[]>`
    WITH ranked AS (
      SELECT o.item_model_id, l.unit_cost, r.received_at, row_number() OVER (
        PARTITION BY o.item_model_id ORDER BY r.received_at DESC, r.number DESC, l.created_at DESC, l.id DESC
      ) AS price_rank
      FROM goods_receipt_lines l
      JOIN goods_receipts r ON r.id = l.goods_receipt_id
      JOIN purchase_order_lines o ON o.id = l.purchase_order_line_id
      WHERE o.item_model_id = ANY(${itemModelIds}::uuid[]) AND r.status = 'POSTED' AND l.quantity_received > l.quantity_rejected
    )
    SELECT item_model_id, unit_cost, received_at FROM ranked WHERE price_rank BETWEEN 2 AND 4 ORDER BY item_model_id, price_rank`;
  const prices = new Map<string, ItemModelPrice[]>();
  for (const row of rows) {
    const history = prices.get(row.item_model_id) ?? [];
    history.push({ unitCost: row.unit_cost.toString(), receivedAt: row.received_at.toISOString() });
    prices.set(row.item_model_id, history);
  }
  return prices;
}
