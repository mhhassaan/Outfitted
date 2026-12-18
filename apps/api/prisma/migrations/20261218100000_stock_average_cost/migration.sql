-- FR-STK-022: weighted average unit cost per item model and stock location, kept exact by the ledger service in the
-- same transaction as the level. Four decimals so a pack cost divided by the pack size does not drift.
ALTER TABLE stock_levels ADD COLUMN avg_unit_cost numeric(14,4) NOT NULL DEFAULT 0;
ALTER TABLE stock_levels ADD CONSTRAINT ck_stock_levels_avg_cost CHECK (avg_unit_cost >= 0);
