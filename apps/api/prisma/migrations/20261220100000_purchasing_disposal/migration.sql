-- Retain existing receipts and allow a stock return without an originating receipt.

ALTER TABLE vendor_returns ALTER COLUMN goods_receipt_line_id DROP NOT NULL;

ALTER TABLE purchase_requests
  ADD COLUMN source_request_line_id uuid REFERENCES request_lines(id) ON DELETE RESTRICT;

ALTER TABLE purchase_orders
  ADD COLUMN created_by_id uuid REFERENCES users(id) ON DELETE RESTRICT;

ALTER TABLE purchase_order_lines
  ADD COLUMN flagged_for_review boolean NOT NULL DEFAULT false;

ALTER TABLE goods_receipts
  ADD COLUMN withholding_tax_rate numeric(5,2) NOT NULL DEFAULT 0 CHECK (withholding_tax_rate BETWEEN 0 AND 100),
  ADD COLUMN net_payable numeric(14,2) NOT NULL DEFAULT 0 CHECK (net_payable >= 0),
  ADD COLUMN vendor_tax_number_missing boolean NOT NULL DEFAULT false;

ALTER TABLE goods_receipt_lines
  ADD COLUMN tax_rate numeric(5,2) NOT NULL DEFAULT 0 CHECK (tax_rate BETWEEN 0 AND 100),
  ADD COLUMN tax_amount numeric(14,2) NOT NULL DEFAULT 0 CHECK (tax_amount >= 0);

ALTER TABLE vendor_returns
  ADD COLUMN stock_location_id uuid REFERENCES stock_locations(id) ON DELETE RESTRICT,
  ADD COLUMN item_model_id uuid REFERENCES item_models(id) ON DELETE RESTRICT,
  ADD COLUMN stock_movement_id uuid REFERENCES stock_movements(id) ON DELETE RESTRICT;

ALTER TABLE disposals
  ADD COLUMN previous_asset_status asset_status,
  ADD COLUMN source_loan_id uuid REFERENCES loans(id) ON DELETE RESTRICT,
  ADD COLUMN source_ticket_id uuid REFERENCES maintenance_tickets(id) ON DELETE RESTRICT,
  ADD COLUMN loss_holder_id uuid REFERENCES users(id) ON DELETE RESTRICT,
  ADD COLUMN loss_attachment_id uuid REFERENCES attachments(id) ON DELETE RESTRICT,
  ADD COLUMN last_seen_at timestamptz,
  ADD COLUMN wipe_note text,
  ADD COLUMN data_at_risk boolean NOT NULL DEFAULT false;

ALTER TABLE vendor_returns ADD CONSTRAINT ck_vendor_return_source CHECK (goods_receipt_line_id IS NOT NULL OR (stock_location_id IS NOT NULL AND item_model_id IS NOT NULL));
