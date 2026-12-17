-- Integrity constraints, triggers and grants that Prisma cannot declare (SRS 4.6.1 to 4.6.13, 4.7).
--
-- Hand-written; sorts after the table-creating migration (20261217100000_init_tables). Run by
-- `prisma migrate deploy` as the table owner (ims_owner; neondb_owner on Neon), never as ims_app.
-- The roles ims_app and ims_retention must already exist: scripts/db/bootstrap-roles.sh.
--
-- Keep every object name prefixed uq_ / ix_ / ck_ / trg_: when `prisma migrate dev` proposes to DROP
-- one of these, delete that statement from the generated SQL (SRS 4.6.12). The error mapper
-- (SRS 4.6.14) relies on the constraint names, so do not rename them.

-- The roles are cluster-wide, so they exist in the shadow database too. Fail early with a clear message.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ims_app')
     OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ims_retention') THEN
    RAISE EXCEPTION 'roles ims_app and ims_retention are missing: run scripts/db/bootstrap-roles.sh (docker/initdb/00-roles.sql) before migrating';
  END IF;
END $$;

-- Prerequisites (the init migration already created them through the Prisma extensions feature).
CREATE EXTENSION IF NOT EXISTS citext;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- ============================================================================
-- 4.6.1 One open assignment and one live loan per asset
-- ============================================================================

CREATE UNIQUE INDEX uq_assignments_open_per_asset
  ON assignments (asset_id) WHERE returned_at IS NULL;

CREATE UNIQUE INDEX uq_loans_live_per_asset
  ON loans (asset_id) WHERE status IN ('RESERVED','ACTIVE','EXTENDED','OVERDUE');

CREATE UNIQUE INDEX uq_loans_reservation ON loans (reservation_id) WHERE reservation_id IS NOT NULL;

-- An asset cannot be both permanently assigned and on loan. Both directions are guarded.
-- The message starts with the constraint name so the error helper (4.6.14) can map it.
CREATE OR REPLACE FUNCTION trg_loan_not_assigned() RETURNS trigger
  LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM assignments WHERE asset_id = NEW.asset_id AND returned_at IS NULL) THEN
    RAISE EXCEPTION 'constraint "uq_loan_vs_assignment": asset % has an open assignment', NEW.asset_id
      USING ERRCODE = '23505', CONSTRAINT = 'uq_loan_vs_assignment';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER loans_not_assigned BEFORE INSERT ON loans
  FOR EACH ROW EXECUTE FUNCTION trg_loan_not_assigned();

CREATE OR REPLACE FUNCTION trg_assignment_not_loaned() RETURNS trigger
  LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM loans WHERE asset_id = NEW.asset_id
               AND status IN ('RESERVED','ACTIVE','EXTENDED','OVERDUE')) THEN
    RAISE EXCEPTION 'constraint "uq_assignment_vs_loan": asset % has a live loan', NEW.asset_id
      USING ERRCODE = '23505', CONSTRAINT = 'uq_assignment_vs_loan';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER assignments_not_loaned BEFORE INSERT ON assignments
  FOR EACH ROW EXECUTE FUNCTION trg_assignment_not_loaned();

-- Other one-at-a-time rules
CREATE UNIQUE INDEX uq_license_seats_open_user ON license_seats (license_id, user_id)
  WHERE revoked_at IS NULL AND user_id IS NOT NULL;
CREATE UNIQUE INDEX uq_license_seats_open_dept ON license_seats (license_id, department_id)
  WHERE revoked_at IS NULL AND department_id IS NOT NULL;
CREATE UNIQUE INDEX uq_loan_reservations_waiting ON loan_reservations (user_id, item_model_id)
  WHERE status = 'WAITING';
CREATE UNIQUE INDEX uq_disposals_open_per_asset ON disposals (asset_id) WHERE status <> 'REJECTED';
CREATE UNIQUE INDEX uq_stock_counts_open ON stock_counts (stock_location_id) WHERE status = 'OPEN';
CREATE UNIQUE INDEX uq_employee_events_leaver ON employee_events (user_id)
  WHERE type = 'LEAVER' AND status <> 'CANCELLED';
CREATE UNIQUE INDEX uq_assets_model_serial ON assets (item_model_id, serial) WHERE serial IS NOT NULL;
CREATE UNIQUE INDEX uq_kit_items_model ON kit_items (kit_id, item_model_id) WHERE item_model_id IS NOT NULL;
CREATE UNIQUE INDEX uq_kit_items_license ON kit_items (kit_id, software_license_id)
  WHERE software_license_id IS NOT NULL;
CREATE UNIQUE INDEX uq_settings_global ON settings (key) WHERE category_id IS NULL;
CREATE UNIQUE INDEX uq_settings_category ON settings (key, category_id) WHERE category_id IS NOT NULL;

-- ============================================================================
-- 4.6.2 Stock never below zero
-- ============================================================================

ALTER TABLE stock_levels
  ADD CONSTRAINT ck_stock_levels_quantity_nonneg CHECK (quantity >= 0);

-- ============================================================================
-- 4.6.3 Seats used never exceed seats bought
-- ============================================================================

ALTER TABLE software_licenses
  ADD CONSTRAINT ck_licenses_seats CHECK (
    seats_bought >= 0 AND seats_assigned >= 0 AND seats_assigned <= seats_bought);

-- ============================================================================
-- 4.6.4 GIN indexes on custom fields
-- ============================================================================

CREATE INDEX ix_assets_custom_fields_gin ON assets USING GIN (custom_fields jsonb_path_ops);
CREATE INDEX ix_item_models_custom_fields_gin ON item_models USING GIN (custom_fields jsonb_path_ops);
CREATE INDEX ix_software_licenses_custom_fields_gin
  ON software_licenses USING GIN (custom_fields jsonb_path_ops);

ALTER TABLE assets ADD CONSTRAINT ck_assets_custom_fields_object
  CHECK (jsonb_typeof(custom_fields) = 'object');
ALTER TABLE item_models ADD CONSTRAINT ck_item_models_custom_fields_object
  CHECK (jsonb_typeof(custom_fields) = 'object');
ALTER TABLE software_licenses ADD CONSTRAINT ck_licenses_custom_fields_object
  CHECK (jsonb_typeof(custom_fields) = 'object');

-- ============================================================================
-- 4.6.5 Unique names among active rows
-- ============================================================================

CREATE UNIQUE INDEX uq_roles_code ON roles (lower(code)) WHERE archived_at IS NULL;
CREATE UNIQUE INDEX uq_departments_code ON departments (lower(code)) WHERE archived_at IS NULL;
CREATE UNIQUE INDEX uq_departments_name ON departments (lower(name)) WHERE archived_at IS NULL;
CREATE UNIQUE INDEX uq_locations_sibling_name
  ON locations (COALESCE(parent_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(name))
  WHERE archived_at IS NULL;
CREATE UNIQUE INDEX uq_categories_sibling_name
  ON categories (COALESCE(parent_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(name))
  WHERE archived_at IS NULL;
CREATE UNIQUE INDEX uq_categories_tag_prefix ON categories (upper(tag_prefix))
  WHERE archived_at IS NULL AND tag_prefix IS NOT NULL;
CREATE UNIQUE INDEX uq_custom_fields_key
  ON custom_field_definitions (category_id, target, key) WHERE archived_at IS NULL;
CREATE UNIQUE INDEX uq_item_models_name
  ON item_models (category_id, lower(COALESCE(manufacturer, '')), lower(name)) WHERE archived_at IS NULL;
CREATE UNIQUE INDEX uq_item_models_sku ON item_models (lower(sku))
  WHERE archived_at IS NULL AND sku IS NOT NULL;
CREATE UNIQUE INDEX uq_vendors_name ON vendors (lower(name)) WHERE archived_at IS NULL;
CREATE UNIQUE INDEX uq_kits_name ON kits (lower(name)) WHERE archived_at IS NULL;
CREATE UNIQUE INDEX uq_stock_locations_name ON stock_locations (lower(name)) WHERE archived_at IS NULL;
CREATE UNIQUE INDEX uq_software_licenses_name ON software_licenses (lower(name)) WHERE archived_at IS NULL;
CREATE UNIQUE INDEX uq_request_types_code ON request_types (lower(code)) WHERE archived_at IS NULL;
CREATE UNIQUE INDEX uq_approval_rules_name ON approval_rules (lower(name)) WHERE archived_at IS NULL;

-- ============================================================================
-- 4.6.6 Immutable AuditLog and StockMovement
-- ============================================================================

CREATE OR REPLACE FUNCTION forbid_modification() RETURNS trigger
  LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
DECLARE yrs int;
BEGIN
  IF TG_TABLE_NAME = 'audit_logs' AND current_user = 'ims_retention' THEN
    -- The retention role may delete audit rows older than the configured retention, nothing else
    IF TG_OP = 'DELETE' THEN
      SELECT retention_years INTO yrs FROM audit_retention_config WHERE id;
      IF OLD.created_at < now() - make_interval(years => yrs) THEN
        RETURN OLD;
      END IF;
    -- It may change actor_name only (anonymisation). Every hashed column must stay equal.
    ELSIF TG_OP = 'UPDATE' AND (to_jsonb(NEW) - 'actor_name') = (to_jsonb(OLD) - 'actor_name') THEN
      RETURN NEW;
    END IF;
  END IF;
  RAISE EXCEPTION 'constraint "trg_append_only": % is append-only (% blocked)', TG_TABLE_NAME, TG_OP
    USING ERRCODE = '42501', CONSTRAINT = 'trg_append_only';
END $$;

CREATE TRIGGER audit_logs_no_update_delete
  BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION forbid_modification();
CREATE TRIGGER audit_logs_no_truncate
  BEFORE TRUNCATE ON audit_logs
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_modification();

CREATE TRIGGER stock_movements_no_update_delete
  BEFORE UPDATE OR DELETE ON stock_movements
  FOR EACH ROW EXECUTE FUNCTION forbid_modification();
CREATE TRIGGER stock_movements_no_truncate
  BEFORE TRUNCATE ON stock_movements
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_modification();

-- ============================================================================
-- 4.6.7 Tag sequence per prefix (the issuing statements live in the service)
-- ============================================================================

ALTER TABLE tag_sequences ADD CONSTRAINT ck_tag_sequences_next CHECK (next_value >= 1);
ALTER TABLE assets ADD CONSTRAINT ck_assets_tag_format CHECK (tag ~ '^OFT-[A-Z0-9]{2,6}-[0-9]{5,}$');

-- ============================================================================
-- 4.6.8 Received not above ordered, money, and other CHECKs
-- ============================================================================

-- Goods receipt
ALTER TABLE purchase_order_lines
  ADD CONSTRAINT ck_po_lines_received_le_ordered
  CHECK (quantity_received >= 0 AND quantity_received <= quantity_ordered);
ALTER TABLE purchase_order_lines
  ADD CONSTRAINT ck_po_lines_short CHECK (
    quantity_short_closed >= 0 AND quantity_received + quantity_short_closed <= quantity_ordered);
ALTER TABLE goods_receipt_lines
  ADD CONSTRAINT ck_gr_lines_qty CHECK (
    quantity_received > 0 AND quantity_rejected >= 0
    AND (quantity_rejected = 0 OR rejection_reason IS NOT NULL));
ALTER TABLE goods_receipts ADD CONSTRAINT ck_gr_reversal CHECK (
  (status = 'REVERSED') = (reversed_at IS NOT NULL)
  AND (reversed_at IS NULL OR (reversed_by_id IS NOT NULL AND reversal_reason IS NOT NULL)));
ALTER TABLE purchase_orders ADD CONSTRAINT ck_po_short CHECK (
  (status = 'SHORT_CLOSED') = (closed_short_at IS NOT NULL)
  AND (closed_short_at IS NULL OR (closed_short_by_id IS NOT NULL AND closed_short_reason IS NOT NULL)));

-- Money is never negative
ALTER TABLE assets ADD CONSTRAINT ck_assets_money CHECK (
  purchase_cost >= 0 AND tax_amount >= 0 AND salvage_value >= 0 AND salvage_value <= purchase_cost);
ALTER TABLE software_licenses ADD CONSTRAINT ck_licenses_money CHECK (
  cost_per_seat >= 0 AND exchange_rate_to_pkr > 0);
ALTER TABLE requests ADD CONSTRAINT ck_requests_money CHECK (estimated_value >= 0);
ALTER TABLE request_lines ADD CONSTRAINT ck_request_lines_money CHECK (
  estimated_unit_cost >= 0 AND quantity > 0 AND fulfilled_quantity >= 0 AND fulfilled_quantity <= quantity);
ALTER TABLE purchase_requests ADD CONSTRAINT ck_pr_money CHECK (
  subtotal_estimate >= 0 AND tax_estimate >= 0 AND total_estimate >= 0
  AND total_estimate = subtotal_estimate + tax_estimate);
ALTER TABLE purchase_request_lines ADD CONSTRAINT ck_prl_money CHECK (
  estimated_unit_cost >= 0 AND quantity > 0 AND tax_rate BETWEEN 0 AND 100);
ALTER TABLE purchase_orders ADD CONSTRAINT ck_po_money CHECK (
  subtotal >= 0 AND tax_amount >= 0 AND total >= 0 AND total = subtotal + tax_amount
  AND withholding_tax_rate BETWEEN 0 AND 100 AND withholding_tax_amount >= 0
  AND net_payable = total - withholding_tax_amount);
ALTER TABLE goods_receipts ADD CONSTRAINT ck_gr_money CHECK (
  withholding_tax_amount >= 0 AND (invoice_subtotal IS NULL OR invoice_subtotal >= 0)
  AND (invoice_tax_amount IS NULL OR invoice_tax_amount >= 0));
ALTER TABLE vendors ADD CONSTRAINT ck_vendors_withholding CHECK (withholding_rate BETWEEN 0 AND 100);
ALTER TABLE item_models ADD CONSTRAINT ck_item_models_pack CHECK (pack_size > 0);
ALTER TABLE purchase_quotes ADD CONSTRAINT ck_purchase_quotes_money CHECK (amount >= 0);
ALTER TABLE license_renewals ADD CONSTRAINT ck_license_renewals_money CHECK (
  seats_bought >= 0 AND cost_per_seat >= 0 AND exchange_rate_to_pkr > 0 AND annual_cost_pkr >= 0);
ALTER TABLE purchase_order_lines ADD CONSTRAINT ck_pol_money CHECK (
  unit_price >= 0 AND quantity_ordered > 0 AND tax_rate BETWEEN 0 AND 100);
ALTER TABLE goods_receipt_lines ADD CONSTRAINT ck_grl_money CHECK (unit_cost >= 0);
ALTER TABLE maintenance_tickets ADD CONSTRAINT ck_tickets_money CHECK (parts_cost >= 0 AND labour_cost >= 0);
ALTER TABLE disposals ADD CONSTRAINT ck_disposals_money CHECK (
  proceeds >= 0 AND (book_value_at_disposal IS NULL OR book_value_at_disposal >= 0));
ALTER TABLE stock_movements ADD CONSTRAINT ck_stock_movements_qty CHECK (
  quantity <> 0 AND balance_after >= 0 AND (unit_cost IS NULL OR unit_cost >= 0));
ALTER TABLE item_models ADD CONSTRAINT ck_item_models_stock CHECK (
  (reorder_point IS NULL OR reorder_point >= 0) AND (default_unit_cost IS NULL OR default_unit_cost >= 0));
ALTER TABLE stock_levels ADD CONSTRAINT ck_stock_levels_reorder CHECK (reorder_point IS NULL OR reorder_point >= 0);

-- Currency codes
ALTER TABLE assets ADD CONSTRAINT ck_assets_currency CHECK (currency ~ '^[A-Z]{3}$');
ALTER TABLE software_licenses ADD CONSTRAINT ck_licenses_currency CHECK (currency ~ '^[A-Z]{3}$');
ALTER TABLE purchase_orders ADD CONSTRAINT ck_po_currency CHECK (currency ~ '^[A-Z]{3}$');

-- Assignment targets exactly one of user or location.
-- An open row has no close reason. A closed row has one. Only a RETURNED row needs a condition,
-- so a lost, transferred or voided assignment can close without one (matches 4.5.1 and 4.5.13).
ALTER TABLE assignments ADD CONSTRAINT ck_assignments_target CHECK (
  (user_id IS NOT NULL) <> (location_id IS NOT NULL));
ALTER TABLE assignments ADD CONSTRAINT ck_assignments_return CHECK (
  (returned_at IS NULL AND close_reason IS NULL)
  OR (returned_at IS NOT NULL AND close_reason IS NOT NULL AND returned_at >= assigned_at
      AND (close_reason <> 'RETURNED' OR condition_in IS NOT NULL)));
ALTER TABLE assignments ADD CONSTRAINT ck_assignments_void CHECK (
  ((close_reason = 'VOIDED') = (voided_at IS NOT NULL))
  AND (voided_at IS NULL OR (voided_by_id IS NOT NULL AND void_reason IS NOT NULL)));
ALTER TABLE assignments ADD CONSTRAINT ck_assignments_wipe CHECK (
  wiped_at IS NULL OR (wiped_by_id IS NOT NULL AND data_wipe_method IS NOT NULL));

-- Loans. A RESERVED or CANCELLED loan has no due date or condition yet. An uncollected hold ends as
-- CANCELLED, not RETURNED, so it needs no return fields. Extension 0 to 3 is the hard stop; the
-- working limit is Setting loan.maxExtensions, enforced by the service.
ALTER TABLE loans ADD CONSTRAINT ck_loans_extension CHECK (extension_count BETWEEN 0 AND 3);
ALTER TABLE loans ADD CONSTRAINT ck_loans_active CHECK (
  status IN ('RESERVED','CANCELLED') OR (due_at IS NOT NULL AND condition_out IS NOT NULL));
ALTER TABLE loans ADD CONSTRAINT ck_loans_return CHECK (
  status <> 'RETURNED' OR (returned_at IS NOT NULL AND condition_in IS NOT NULL));
ALTER TABLE loans ADD CONSTRAINT ck_loans_loss CHECK (
  (lost_confirmed_at IS NULL) = (lost_confirmed_by_id IS NULL));

-- Seats: exactly one holder
ALTER TABLE license_seats ADD CONSTRAINT ck_license_seats_holder CHECK (
  (user_id IS NOT NULL) <> (department_id IS NOT NULL));
ALTER TABLE license_seats ADD CONSTRAINT ck_license_seats_revoked CHECK (
  revoked_at IS NULL OR revoked_by_id IS NOT NULL);
ALTER TABLE license_seats ADD CONSTRAINT ck_license_seats_usage CHECK (
  (last_used_at IS NULL OR last_used_source IS NOT NULL)
  AND (reclaim_replied_at IS NULL OR reclaim_notice_at IS NOT NULL));

-- Kits, schedules, delegation
ALTER TABLE kit_items ADD CONSTRAINT ck_kit_items_ref CHECK (
  (item_model_id IS NOT NULL) <> (software_license_id IS NOT NULL) AND quantity > 0);
ALTER TABLE maintenance_schedules ADD CONSTRAINT ck_schedules_target CHECK (
  (asset_id IS NOT NULL) <> (category_id IS NOT NULL) AND interval_days > 0);
ALTER TABLE delegations ADD CONSTRAINT ck_delegations CHECK (
  ends_at > starts_at AND delegator_id <> delegate_id);

-- Approvals and rules
ALTER TABLE approvals ADD CONSTRAINT ck_approvals_decision CHECK (
  (status NOT IN ('APPROVED','REJECTED') OR (decided_at IS NOT NULL AND decided_by_id IS NOT NULL))
  AND (status <> 'REJECTED' OR comment IS NOT NULL));
-- Executive override (BR-179 to BR-181): a skipped step names its override row, and the override row is an approved step with a reason
ALTER TABLE approvals ADD CONSTRAINT ck_approvals_override CHECK (
  (status <> 'SKIPPED_BY_OVERRIDE'
     OR (overridden_by_id IS NOT NULL AND override_approval_id IS NOT NULL AND decided_by_id IS NULL))
  AND (NOT is_override
     OR (status = 'APPROVED' AND overridden_by_id IS NOT NULL AND decided_by_id = overridden_by_id
         AND approver_id = overridden_by_id AND override_reason IS NOT NULL
         AND char_length(btrim(override_reason)) >= 1)));
-- The minimum length (Setting audit.reasonMinLength, default 10) is checked by the service. At most one override row per subject.
CREATE UNIQUE INDEX uq_approvals_one_override ON approvals (subject_type, subject_id) WHERE is_override;
ALTER TABLE approval_rule_steps ADD CONSTRAINT ck_rule_steps_ref CHECK (
  (approver_type = 'ROLE' AND role_id IS NOT NULL) OR
  (approver_type = 'USER' AND user_id IS NOT NULL) OR
  (approver_type = 'POSITION' AND position_key IS NOT NULL) OR
  approver_type IN ('LINE_MANAGER','DEPT_HEAD'));
ALTER TABLE approval_rules ADD CONSTRAINT ck_rules_amount CHECK (
  min_amount IS NULL OR max_amount IS NULL OR max_amount > min_amount);

-- Requests and disposals need their reasons
ALTER TABLE requests ADD CONSTRAINT ck_requests_rejection CHECK (
  status <> 'REJECTED' OR rejection_reason IS NOT NULL);
ALTER TABLE disposals ADD CONSTRAINT ck_disposals_completed CHECK (
  status <> 'COMPLETED' OR (approved_by_id IS NOT NULL AND completed_at IS NOT NULL));

-- Disposal pending flag stays in step with the open Disposal, and blocks assign and loan
ALTER TABLE assets ADD CONSTRAINT ck_assets_disposal_pending CHECK (
  disposal_pending = (pending_disposal_id IS NOT NULL));
CREATE OR REPLACE FUNCTION trg_block_when_disposal_pending() RETURNS trigger
  LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM assets WHERE id = NEW.asset_id AND disposal_pending) THEN
    RAISE EXCEPTION 'constraint "ck_disposal_pending_block": asset % has a pending disposal', NEW.asset_id
      USING ERRCODE = '23514', CONSTRAINT = 'ck_disposal_pending_block';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER assignments_disposal_pending BEFORE INSERT ON assignments
  FOR EACH ROW EXECUTE FUNCTION trg_block_when_disposal_pending();
CREATE TRIGGER loans_disposal_pending BEFORE INSERT ON loans
  FOR EACH ROW EXECUTE FUNCTION trg_block_when_disposal_pending();
-- The API maps the constraint name ck_disposal_pending_block to 409 DISPOSAL_PENDING (4.6.14).
-- The service has already checked the flag under the asset row lock, so this is a safety net.
-- The one-open-disposal rule is uq_disposals_open_per_asset in 4.6.1 (status <> 'REJECTED').

-- Users, attachments, categories
ALTER TABLE users ADD CONSTRAINT ck_users_manager_not_self CHECK (manager_id IS NULL OR manager_id <> id);
ALTER TABLE users ADD CONSTRAINT ck_users_contract CHECK (
  (employment_type = 'EMPLOYEE' AND contract_ends_at IS NULL)
  OR (employment_type <> 'EMPLOYEE' AND contract_ends_at IS NOT NULL));
ALTER TABLE users ADD CONSTRAINT ck_users_temp_password CHECK (
  temp_password_issued_at IS NULL OR temp_password_expires_at > temp_password_issued_at);
ALTER TABLE refresh_tokens ADD CONSTRAINT ck_refresh_tokens_revoked CHECK (
  revoked_at IS NULL OR revoked_reason IS NOT NULL);
ALTER TABLE password_reset_tokens ADD CONSTRAINT ck_reset_tokens_screen CHECK (
  revealed_at IS NULL OR delivered_via = 'ON_SCREEN');
ALTER TABLE assets ADD CONSTRAINT ck_assets_label CHECK (label_print_count >= 0);
ALTER TABLE attachments ADD CONSTRAINT ck_attachments_mime CHECK (
  mime_type IN ('application/pdf','image/png','image/jpeg','image/webp'));
ALTER TABLE attachments ADD CONSTRAINT ck_attachments_size CHECK (size_bytes BETWEEN 1 AND 10485760);
ALTER TABLE categories ADD CONSTRAINT ck_categories_asset CHECK (
  kind <> 'ASSET' OR (tag_prefix IS NOT NULL AND useful_life_months > 0));
ALTER TABLE categories ADD CONSTRAINT ck_categories_salvage CHECK (salvage_percent BETWEEN 0 AND 100);

-- ============================================================================
-- 4.6.10 Constraints for the added entities
-- ============================================================================

-- AssetHistory is append-only, like AuditLog and StockMovement
CREATE TRIGGER asset_history_no_update_delete
  BEFORE UPDATE OR DELETE ON asset_history
  FOR EACH ROW EXECUTE FUNCTION forbid_modification();
REVOKE UPDATE, DELETE, TRUNCATE ON asset_history FROM PUBLIC;

-- Comment belongs to exactly one thread, and is append-only
ALTER TABLE comments ADD CONSTRAINT ck_comments_one_parent CHECK (
  (request_id IS NOT NULL)::int + (ticket_id IS NOT NULL)::int = 1);
CREATE TRIGGER comments_no_update_delete
  BEFORE UPDATE OR DELETE ON comments
  FOR EACH ROW EXECUTE FUNCTION forbid_modification();

-- StockAdjustment: a non-zero delta, one adjustment per count line, one movement per adjustment
ALTER TABLE stock_adjustments ADD CONSTRAINT ck_stock_adjustments_delta CHECK (delta <> 0);
CREATE UNIQUE INDEX uq_stock_adjustments_count_line ON stock_adjustments (stock_count_line_id)
  WHERE stock_count_line_id IS NOT NULL;
CREATE UNIQUE INDEX uq_stock_movements_adjustment ON stock_movements (stock_adjustment_id)
  WHERE stock_adjustment_id IS NOT NULL;

-- A movement is reversed at most once, a reversal is an ADJUST, and it cannot reverse itself
ALTER TABLE stock_movements ADD CONSTRAINT ck_stock_movements_reversal CHECK (
  reverses_movement_id IS NULL OR (type = 'ADJUST' AND reverses_movement_id <> id));
CREATE UNIQUE INDEX uq_stock_movements_reverses ON stock_movements (reverses_movement_id)
  WHERE reverses_movement_id IS NOT NULL;
CREATE UNIQUE INDEX uq_stock_adjustments_reverses ON stock_adjustments (reverses_movement_id)
  WHERE reverses_movement_id IS NOT NULL;

-- One open physical audit per location, one scan per tag per audit
CREATE UNIQUE INDEX uq_asset_audits_open ON asset_audits (location_id) WHERE status = 'OPEN';
CREATE UNIQUE INDEX uq_asset_audit_scans_client ON asset_audit_scans (asset_audit_id, client_scan_id)
  WHERE client_scan_id IS NOT NULL;

-- One non-cancelled stock count per location and month
CREATE UNIQUE INDEX uq_stock_counts_month ON stock_counts (stock_location_id, period_month)
  WHERE status <> 'CANCELLED';

-- Transfers, voids and reversals
ALTER TABLE asset_transfers ADD CONSTRAINT ck_asset_transfers_target CHECK (
  (kind = 'HOLDER_TRANSFER' AND ((to_user_id IS NOT NULL) <> (to_location_id IS NOT NULL)))
  OR (kind = 'LOCATION_MOVE' AND to_location_id IS NOT NULL AND to_user_id IS NULL));
ALTER TABLE asset_transfers ADD CONSTRAINT ck_asset_transfers_reason CHECK (char_length(btrim(reason)) >= 10);
CREATE TRIGGER asset_transfers_no_update_delete
  BEFORE UPDATE OR DELETE ON asset_transfers
  FOR EACH ROW EXECUTE FUNCTION forbid_modification();

-- Quotes: at most one selected, at most 3 per purchase request
CREATE UNIQUE INDEX uq_purchase_quotes_selected ON purchase_quotes (purchase_request_id) WHERE is_selected;
CREATE OR REPLACE FUNCTION trg_purchase_quotes_max3() RETURNS trigger
  LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  IF (SELECT count(*) FROM purchase_quotes WHERE purchase_request_id = NEW.purchase_request_id) >= 3 THEN
    RAISE EXCEPTION 'constraint "ck_purchase_quotes_max3": a purchase request holds at most 3 quotes'
      USING ERRCODE = '23514', CONSTRAINT = 'ck_purchase_quotes_max3';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER purchase_quotes_max3 BEFORE INSERT ON purchase_quotes
  FOR EACH ROW EXECUTE FUNCTION trg_purchase_quotes_max3();

-- Vendor returns, license renewals, reassignments, imports, snapshots
ALTER TABLE vendor_returns ADD CONSTRAINT ck_vendor_returns CHECK (
  quantity > 0 AND (status <> 'CREDITED' OR (debit_note_ref IS NOT NULL AND credit_amount IS NOT NULL))
  AND (credit_amount IS NULL OR credit_amount >= 0));
CREATE UNIQUE INDEX uq_license_renewals_pending ON license_renewals (license_id)
  WHERE status = 'PENDING_APPROVAL';
ALTER TABLE leaver_reassignments ADD CONSTRAINT ck_leaver_reassignments CHECK (
  (status <> 'DONE' OR (done_by_id IS NOT NULL AND done_at IS NOT NULL))
  AND (to_user_id IS NULL OR to_user_id <> from_user_id));
-- uq_leaver_reassignments_item is declared in schema.prisma (@@unique)
ALTER TABLE import_batches ADD CONSTRAINT ck_import_batches CHECK (
  total_rows >= 0 AND rejected >= 0 AND to_create >= 0 AND to_update >= 0 AND rejected <= total_rows
  AND (status <> 'APPLIED' OR (applied_by_id IS NOT NULL AND applied_at IS NOT NULL AND rejected = 0 AND NOT dry_run)));
CREATE UNIQUE INDEX uq_import_batches_applied_file ON import_batches (entity, file_hash) WHERE status = 'APPLIED' AND NOT dry_run;
ALTER TABLE import_row_errors ADD CONSTRAINT ck_import_row_errors CHECK (row_number >= 2);
-- uq_year_end_snapshots_year is declared in schema.prisma (@unique)
CREATE TRIGGER year_end_snapshots_no_update_delete
  BEFORE UPDATE OR DELETE ON year_end_snapshots
  FOR EACH ROW EXECUTE FUNCTION forbid_modification();

-- Loan pool flag only on pool-eligible categories is checked in AssetLifecycleService (needs a join), and by test.

-- ============================================================================
-- 4.6.11 Audit hash chain
-- ============================================================================

-- The dedicated counter is audit_chain_head.last_sequence. A Postgres SEQUENCE is not used because
-- sequences do not roll back and would leave gaps that look like deleted rows.
CREATE TABLE audit_chain_head (
  id            boolean PRIMARY KEY DEFAULT true CHECK (id),   -- exactly one row
  last_sequence bigint  NOT NULL,
  last_hash     char(64) NOT NULL
);
INSERT INTO audit_chain_head VALUES (true, 0, repeat('0', 64));

-- Set when the retention job purges the oldest rows, so the verifier knows where the chain now starts
CREATE TABLE audit_chain_anchor (
  sequence  bigint PRIMARY KEY,
  row_hash  char(64) NOT NULL,
  purged_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

-- Retention years for the purge trigger. Filled from Setting retention.auditYears. Only ims_owner writes it.
CREATE TABLE audit_retention_config (
  id              boolean PRIMARY KEY DEFAULT true CHECK (id),
  retention_years int NOT NULL CHECK (retention_years >= 1)
);
INSERT INTO audit_retention_config VALUES (true, 7);

-- Lock the chain and return its head. FOR UPDATE needs the UPDATE privilege, which ims_app does not
-- hold on the table, so the app calls this definer function instead of selecting the head itself.
CREATE OR REPLACE FUNCTION audit_chain_lock()
  RETURNS TABLE (last_sequence bigint, last_hash char(64))
  LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT h.last_sequence, h.last_hash FROM public.audit_chain_head h WHERE h.id FOR UPDATE
$$;
REVOKE ALL ON FUNCTION audit_chain_lock() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION audit_chain_lock() TO ims_app;

-- Guard: the insert must continue the chain exactly. It checks the sequence and prev_hash against the
-- head and advances the head. It does not compute or check row_hash (the database does not hold the key).
CREATE OR REPLACE FUNCTION audit_chain_guard() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE h public.audit_chain_head%ROWTYPE;
BEGIN
  SELECT * INTO h FROM public.audit_chain_head WHERE id FOR UPDATE;   -- re-entrant: the app already holds it
  IF NEW.sequence <> h.last_sequence + 1 OR NEW.prev_hash <> h.last_hash THEN
    RAISE EXCEPTION 'constraint "trg_audit_chain_order": audit chain out of order (expected % after %)',
      h.last_sequence + 1, h.last_hash
      USING ERRCODE = '23514', CONSTRAINT = 'trg_audit_chain_order';
  END IF;
  UPDATE public.audit_chain_head SET last_sequence = NEW.sequence, last_hash = NEW.row_hash WHERE id;
  RETURN NEW;
END $$;

CREATE TRIGGER audit_logs_chain_guard BEFORE INSERT ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION audit_chain_guard();

-- Defence in depth: the guard is only ever called by the trigger.
REVOKE ALL ON FUNCTION audit_chain_guard() FROM PUBLIC;

-- ============================================================================
-- Rules stated in the 4.3 data dictionary that 4.6.8 does not spell out
-- ============================================================================

ALTER TABLE assets ADD CONSTRAINT ck_assets_useful_life CHECK (
  useful_life_months_override IS NULL OR useful_life_months_override > 0);
ALTER TABLE loans ADD CONSTRAINT ck_loans_due CHECK (due_at IS NULL OR due_at >= loaned_at::date);
ALTER TABLE loan_reservations ADD CONSTRAINT ck_loan_reservations_period CHECK (
  needed_from IS NULL OR needed_until IS NULL OR needed_until >= needed_from);
ALTER TABLE stock_count_lines ADD CONSTRAINT ck_stock_count_lines_counted CHECK (
  counted_qty IS NULL OR counted_qty >= 0);
-- Sign of a movement follows its type; an ADJUST names its reason
ALTER TABLE stock_movements ADD CONSTRAINT ck_stock_movements_sign CHECK (
  (type IN ('RECEIVE','TRANSFER_IN','RETURN') AND quantity > 0)
  OR (type IN ('ISSUE','BULK_ISSUE','TRANSFER_OUT') AND quantity < 0)
  OR type = 'ADJUST');
ALTER TABLE stock_movements ADD CONSTRAINT ck_stock_movements_reason CHECK (
  type <> 'ADJUST' OR reason_code IS NOT NULL);
ALTER TABLE request_lines ADD CONSTRAINT ck_request_lines_ref CHECK (
  item_model_id IS NOT NULL OR software_license_id IS NOT NULL OR asset_id IS NOT NULL);
ALTER TABLE pending_admin_changes ADD CONSTRAINT ck_pending_admin_changes_decider CHECK (
  decided_by_id IS NULL OR decided_by_id <> requested_by_id);
ALTER TABLE pending_admin_changes ADD CONSTRAINT ck_pending_admin_changes_role CHECK (
  change_type <> 'ROLE' OR (role_code IS NOT NULL AND change IN ('GRANT','REVOKE')));
ALTER TABLE year_end_snapshots ADD CONSTRAINT ck_year_end_snapshots_period CHECK (
  fiscal_year_end > fiscal_year_start);

-- StockCountLine.variance is generated by the database (countedQty - expectedQty). Prisma has no
-- generated columns, so the column Prisma created is replaced; the application never writes it.
ALTER TABLE stock_count_lines DROP COLUMN variance;
ALTER TABLE stock_count_lines
  ADD COLUMN variance numeric(12,3) GENERATED ALWAYS AS (counted_qty - expected_qty) STORED;

-- ============================================================================
-- 4.7 Indexing strategy: the indexes Prisma cannot declare (partial, trigram, BRIN, operator class).
-- Plain B-tree indexes are declared in schema.prisma with @@index.
-- ============================================================================

-- Fuzzy search (pg_trgm)
CREATE INDEX ix_assets_tag_trgm        ON assets      USING GIN (tag gin_trgm_ops);
CREATE INDEX ix_assets_serial_trgm     ON assets      USING GIN (serial gin_trgm_ops);
CREATE INDEX ix_item_models_name_trgm  ON item_models USING GIN (name gin_trgm_ops);
CREATE INDEX ix_users_name_trgm        ON users       USING GIN (name gin_trgm_ops);

-- Partial B-tree
CREATE INDEX ix_assets_holder            ON assets (current_holder_id) WHERE current_holder_id IS NOT NULL;
CREATE INDEX ix_assets_warranty_end      ON assets (warranty_end) WHERE status NOT IN ('DISPOSED','RETIRED');
CREATE INDEX ix_assignments_open_user    ON assignments (user_id) WHERE returned_at IS NULL;
CREATE INDEX ix_loans_due_at             ON loans (due_at) WHERE status IN ('ACTIVE','EXTENDED','OVERDUE');
CREATE INDEX ix_loan_reservations_queue  ON loan_reservations (item_model_id, queued_at) WHERE status = 'WAITING';
CREATE INDEX ix_approvals_inbox          ON approvals (approver_id, status) WHERE status = 'PENDING';
CREATE INDEX ix_approvals_escalation     ON approvals (activated_at) WHERE status = 'PENDING';
CREATE INDEX ix_delegations_active       ON delegations (delegate_id, starts_at, ends_at) WHERE revoked_at IS NULL;
CREATE INDEX ix_notifications_unread     ON notifications (user_id, created_at DESC) WHERE read_at IS NULL;
CREATE INDEX ix_notifications_inbox      ON notifications (user_id, created_at DESC) WHERE dismissed_at IS NULL;
CREATE INDEX ix_license_seats_open_license ON license_seats (license_id) WHERE revoked_at IS NULL;
CREATE INDEX ix_license_seats_open_user  ON license_seats (user_id) WHERE revoked_at IS NULL;
CREATE INDEX ix_license_seats_reclaim    ON license_seats (license_id, last_used_at) WHERE revoked_at IS NULL;
CREATE INDEX ix_software_licenses_renewal ON software_licenses (renewal_date) WHERE archived_at IS NULL;
CREATE INDEX ix_tickets_assignee         ON maintenance_tickets (assignee_id) WHERE status NOT IN ('CLOSED','CANCELLED');
CREATE INDEX ix_schedules_next_due       ON maintenance_schedules (next_due_date) WHERE active;
CREATE INDEX ix_users_contract_ends      ON users (contract_ends_at)
  WHERE employment_type <> 'EMPLOYEE' AND status <> 'INACTIVE';
CREATE INDEX ix_vendor_returns_open      ON vendor_returns (status) WHERE status IN ('OPEN','SENT');
CREATE INDEX ix_refresh_tokens_sessions  ON refresh_tokens (user_id, last_activity_at DESC) WHERE revoked_at IS NULL;
CREATE INDEX ix_stock_adjustments_pending ON stock_adjustments (status, created_at) WHERE status = 'PENDING_APPROVAL';

-- Location subtree queries: path LIKE '/siteId/buildingId/%'
CREATE INDEX ix_locations_path           ON locations (path text_pattern_ops);

-- BRIN for range scans and the purge on the two big append-only tables
CREATE INDEX ix_audit_logs_created_at_brin      ON audit_logs      USING BRIN (created_at);
CREATE INDEX ix_stock_movements_occurred_at_brin ON stock_movements USING BRIN (occurred_at);

-- ============================================================================
-- 4.6.13 Grants (the roles themselves come from the bootstrap script)
-- ============================================================================

-- Make the grants independent of the default privileges set by the bootstrap script, so that a shadow
-- database or a re-created schema ends in the same state. ims_app gets DML on every table, then loses
-- what the append-only tables must not allow.
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ims_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ims_app;
-- Prisma's own bookkeeping table is for the owner only.
DO $$ BEGIN
  IF to_regclass('public._prisma_migrations') IS NOT NULL THEN
    REVOKE ALL ON TABLE public._prisma_migrations FROM ims_app, ims_retention;
  END IF;
END $$;

-- End of the integrity migration, run as ims_owner by prisma migrate deploy
-- Append-only tables: take back what the default privileges gave to ims_app
REVOKE UPDATE, DELETE, TRUNCATE ON audit_logs, stock_movements, asset_history, comments,
  asset_transfers, year_end_snapshots FROM ims_app;
-- The chain tables are not writable by the app at all. Reads go through audit_chain_lock().
REVOKE ALL ON audit_chain_head, audit_chain_anchor, audit_retention_config FROM ims_app;
GRANT SELECT ON audit_chain_head, audit_chain_anchor, audit_retention_config TO ims_app;
-- Retention role: purge old audit rows, anonymise actor_name, write anchors, nothing else
GRANT SELECT, DELETE ON audit_logs TO ims_retention;
GRANT UPDATE (actor_name) ON audit_logs TO ims_retention;
GRANT SELECT, INSERT ON audit_chain_anchor TO ims_retention;
GRANT SELECT ON audit_chain_head, audit_retention_config TO ims_retention;
