import type { Db } from '../prisma/prisma.service';

interface Finding {
  kind: string;
  id: string;
  details: Record<string, string | number | null>;
  count: number;
}

/** Run the reconciliation reads in one database snapshot and bound the samples stored in JobRun.details. */
export async function consistencyFindings(db: Db) {
  const rows = await db.$queryRaw<Finding[]>`
    WITH movements AS (
      SELECT item_model_id, stock_location_id, sum(quantity) AS quantity
      FROM stock_movements GROUP BY item_model_id, stock_location_id
    ), seats AS (
      SELECT license_id, count(*) AS used FROM license_seats WHERE revoked_at IS NULL GROUP BY license_id
    ), findings AS (
      SELECT 'asset_custody' AS kind, a.id, jsonb_build_object('tag', a.tag, 'status', a.status) AS details
      FROM assets a
      LEFT JOIN assignments s ON s.asset_id = a.id AND s.returned_at IS NULL AND s.voided_at IS NULL
      LEFT JOIN loans l ON l.asset_id = a.id
        AND (l.status IN ('ACTIVE', 'EXTENDED', 'OVERDUE') OR (l.status = 'LOST' AND a.loss_review_pending))
      WHERE (a.status = 'ASSIGNED' AND (s.id IS NULL OR a.current_holder_id IS DISTINCT FROM s.user_id))
         OR (a.status = 'ON_LOAN' AND (l.id IS NULL OR a.current_holder_id IS DISTINCT FROM l.borrower_id))
         OR (a.status NOT IN ('ASSIGNED', 'ON_LOAN', 'IN_REPAIR') AND a.current_holder_id IS NOT NULL)
         OR (a.status NOT IN ('ASSIGNED', 'IN_REPAIR') AND s.id IS NOT NULL)
      UNION ALL
      SELECT 'license_seats', l.id, jsonb_build_object('bought', l.seats_bought, 'assigned', l.seats_assigned, 'used', coalesce(s.used, 0))
      FROM software_licenses l LEFT JOIN seats s ON s.license_id = l.id
      WHERE coalesce(s.used, 0) > l.seats_bought OR coalesce(s.used, 0) <> l.seats_assigned
      UNION ALL
      SELECT 'stock_balance', coalesce(l.id, m.stock_location_id),
        jsonb_build_object('itemModelId', coalesce(l.item_model_id, m.item_model_id),
          'stockLocationId', coalesce(l.stock_location_id, m.stock_location_id),
          'level', l.quantity::text, 'ledger', coalesce(m.quantity, 0)::text)
      FROM stock_levels l FULL JOIN movements m USING (item_model_id, stock_location_id)
      WHERE coalesce(l.quantity, 0) <> coalesce(m.quantity, 0)
      UNION ALL
      SELECT 'disposal_pending', a.id, jsonb_build_object('tag', a.tag)
      FROM assets a
      WHERE a.disposal_pending <> EXISTS (
        SELECT 1 FROM disposals d WHERE d.asset_id = a.id AND d.status IN ('PROPOSED', 'APPROVED')
      )
      UNION ALL
      SELECT 'reversed_receipt', a.id, jsonb_build_object('tag', a.tag, 'receiptId', r.id)
      FROM assets a JOIN goods_receipt_lines g ON g.id = a.goods_receipt_line_id
      JOIN goods_receipts r ON r.id = g.goods_receipt_id WHERE r.status = 'REVERSED'
    ), numbered AS (
      SELECT *, count(*) OVER (PARTITION BY kind)::int AS count,
        row_number() OVER (PARTITION BY kind ORDER BY id, details) AS row
      FROM findings
    )
    SELECT kind, id::text, details, count FROM numbered WHERE row <= 20 ORDER BY kind, row
  `;
  const counts = Object.fromEntries(rows.map((row) => [row.kind, row.count]));
  return {
    totalFindings: Object.values(counts).reduce((sum, count) => sum + count, 0),
    counts,
    findings: rows.map(({ kind, id, details }) => ({ kind, id, ...details })),
  };
}
