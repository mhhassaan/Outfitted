-- Reconciliation queries (SRS 4.6.9). Each statement must return zero rows. The nightly job and the
-- integration tests run them; scripts/db/verify-integrity.sh runs them against an empty database.
-- Run:  psql "$DATABASE_URL" -f scripts/db/reconcile.sql

-- Asset holder and status agree with open Assignment or live Loan
SELECT a.id, a.tag FROM assets a
LEFT JOIN assignments s ON s.asset_id = a.id AND s.returned_at IS NULL
LEFT JOIN loans l ON l.asset_id = a.id
  AND (l.status IN ('ACTIVE','EXTENDED','OVERDUE') OR (l.status = 'LOST' AND a.loss_review_pending))
WHERE (a.status = 'ASSIGNED' AND (s.id IS NULL OR a.current_holder_id IS DISTINCT FROM s.user_id))
   OR (a.status = 'ON_LOAN'  AND (l.id IS NULL OR a.current_holder_id IS DISTINCT FROM l.borrower_id))
   OR (a.status NOT IN ('ASSIGNED','ON_LOAN','IN_REPAIR') AND a.current_holder_id IS NOT NULL)
   OR (a.status <> 'ASSIGNED' AND s.id IS NOT NULL AND a.status <> 'IN_REPAIR');

-- Stock levels equal the sum of the ledger (FULL JOIN also catches a level with no movements
-- and movements with no level row)
SELECT coalesce(l.id, m.stock_location_id) AS ref
FROM stock_levels l
FULL JOIN (SELECT item_model_id, stock_location_id, sum(quantity) q
             FROM stock_movements GROUP BY 1, 2) m
  ON m.item_model_id = l.item_model_id AND m.stock_location_id = l.stock_location_id
WHERE coalesce(m.q, 0) <> coalesce(l.quantity, 0);

-- Seat counter equals open seats
SELECT s.id FROM software_licenses s
WHERE s.seats_assigned <> (SELECT count(*) FROM license_seats x
                            WHERE x.license_id = s.id AND x.revoked_at IS NULL);

-- The disposal flag agrees with the open Disposal
SELECT a.id FROM assets a
WHERE a.disposal_pending <> EXISTS (SELECT 1 FROM disposals x
                                    WHERE x.asset_id = a.id AND x.status IN ('PROPOSED','APPROVED'));

-- A REVERSED receipt leaves no asset pointing at it, and an ORDERED asset has no holder
SELECT a.id FROM assets a
JOIN goods_receipt_lines g ON g.id = a.goods_receipt_line_id
JOIN goods_receipts r ON r.id = g.goods_receipt_id
WHERE r.status = 'REVERSED';
