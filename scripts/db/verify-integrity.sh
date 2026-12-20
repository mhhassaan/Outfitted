#!/usr/bin/env bash
# Smoke test of the database integrity layer (SRS 4.6). Plain shell and SQL, no Jest.
#
# Creates a FRESH database, bootstraps the roles, runs `prisma migrate deploy` as the owner, then proves,
# role by role, that the immutable tables, the audit hash-chain guard, the unique/partial indexes, the
# CHECK constraints and the reset path behave as the SRS requires. Exit status 0 means every check passed.
#
#   scripts/db/verify-integrity.sh
#
# Needs a superuser connection to create the database (default postgresql://postgres@localhost:5432/postgres,
# override with VERIFY_ADMIN_URL). Uses throwaway passwords and the database name ims_verify (VERIFY_DB).
# Reuses the real role names (ims_owner, ims_app, ims_retention), so it re-syncs their passwords on the
# server it runs against: run it on a development or CI server, not on production, and run
# `npm run db:bootstrap` afterwards to put the passwords of your .env back.
set -uo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
need_cmd psql; need_cmd node

ADMIN_URL="${VERIFY_ADMIN_URL:-postgresql://postgres@localhost:5432/postgres}"
DB="${VERIFY_DB:-ims_verify}"
HOSTPORT="$(url_part "$ADMIN_URL" host):$(url_part "$ADMIN_URL" port)"
PW_OWNER=verify_owner_pw; PW_APP=verify_app_pw; PW_RET=verify_retention_pw

# --- fresh database, roles, migrations (the same scripts a deployment uses) ---------------------------
# The script brings its own throwaway passwords: ignore any IMS_*_PASSWORD of the caller's environment.
# Pin these explicitly so bootstrap cannot reload development credentials from .env.
export IMS_OWNER_PASSWORD="$PW_OWNER" IMS_APP_PASSWORD="$PW_APP" IMS_RETENTION_PASSWORD="$PW_RET"
export DATABASE_ADMIN_URL="$ADMIN_URL"
export DATABASE_OWNER_URL="postgresql://ims_owner:$PW_OWNER@$HOSTPORT/$DB?schema=public"
export DATABASE_URL="postgresql://ims_app:$PW_APP@$HOSTPORT/$DB?schema=public"
export DATABASE_RETENTION_URL="postgresql://ims_retention:$PW_RET@$HOSTPORT/$DB?schema=public"
export DB_BOOTSTRAP_MODE=local IMS_DB_NAME="$DB" IMS_DEV_CREATEDB=true NODE_ENV=development ENABLE_DB_RESET=true

psql_as "$ADMIN_URL" -qc "DROP DATABASE IF EXISTS \"$DB\" WITH (FORCE)" || die "cannot drop $DB"
"$DB_SCRIPTS_DIR/bootstrap-roles.sh" >/dev/null || die "bootstrap-roles failed"
"$DB_SCRIPTS_DIR/migrate.sh" deploy >/tmp/verify-migrate.log 2>&1 || { cat /tmp/verify-migrate.log; die "migrate deploy failed"; }
echo "fresh database $DB migrated"

# --- tiny test harness ---------------------------------------------------------------------------------
PASS=0; FAIL=0
conn() { case "$1" in owner) echo "$DATABASE_OWNER_URL";; app) echo "$DATABASE_URL";; ret) echo "$DATABASE_RETENTION_URL";; esac; }
# run <role> <sql>: stdout+stderr of one psql call, stop at first error; exit status of psql
run() { psql "$(libpq_url "$(conn "$1")")" -X -qAt -v ON_ERROR_STOP=1 -c "$2" 2>&1; }
note() { if [ "$1" = ok ]; then PASS=$((PASS+1)); echo "  ok    $2"; else FAIL=$((FAIL+1)); echo "  FAIL  $2"; [ -n "${3:-}" ] && echo "        $3" | head -4; fi; }
# ok <name> <role> <sql>: must succeed
ok() { local out; if out="$(run "$2" "$3")"; then note ok "$1"; else note bad "$1" "$out"; fi; }
# fails <name> <role> <sql> <regex>: must fail and the error must match the regex
fails() { local out; if out="$(run "$2" "$3")"; then note bad "$1" "expected an error, got success: $out"
          elif grep -Eq -- "$4" <<<"$out"; then note ok "$1"; else note bad "$1" "wrong error: $out"; fi; }
# eq <name> <role> <sql> <expected>: single value comparison
eq() { local out; out="$(run "$2" "$3")"; if [ "$out" = "$4" ]; then note ok "$1"; else note bad "$1" "expected '$4' got '$out'"; fi; }
section() { echo; echo "== $1"; }

U1=00000000-0000-0000-0000-0000000000a1; U2=00000000-0000-0000-0000-0000000000a2
LOC=00000000-0000-0000-0000-0000000000b1
CAT=00000000-0000-0000-0000-0000000000c1; MODEL=00000000-0000-0000-0000-0000000000c2
A1=00000000-0000-0000-0000-0000000000d1; A2=00000000-0000-0000-0000-0000000000d2; A3=00000000-0000-0000-0000-0000000000d3
H0="repeat('0',64)"; H1="repeat('1',64)"; H2="repeat('2',64)"; H3="repeat('3',64)"; H4="repeat('4',64)"
audit() { # audit <sequence> <prev_hash_expr> <row_hash_expr> [created_at_expr]
  echo "INSERT INTO audit_logs (sequence, created_at, actor_name, action, entity_type, prev_hash, row_hash)
        VALUES ($1, ${4:-now()}, 'verify', 'verify.test', 'Test', $2, $3);"; }

# --- fixtures (as owner) -------------------------------------------------------------------------------
section "fixtures"
ok "insert fixtures as owner" owner "
INSERT INTO locations (id, type, name, path) VALUES ('$LOC', 'FLOOR', 'Floor 1', '/floor1');
INSERT INTO users (id, employee_code, name, email, floor_location_id, joined_at) VALUES
  ('$U1','E0001','Alice','alice@example.com','$LOC','2026-01-01'),
  ('$U2','E0002','Bob','bob@example.com','$LOC','2026-01-01');
INSERT INTO categories (id, name, kind, tag_prefix, useful_life_months) VALUES ('$CAT','Laptops','ASSET','LAP',36);
INSERT INTO item_models (id, category_id, name) VALUES ('$MODEL','$CAT','ThinkPad');
INSERT INTO assets (id, tag, item_model_id, serial, location_id) VALUES
  ('$A1','OFT-LAP-00001','$MODEL','SN1','$LOC'),
  ('$A2','OFT-LAP-00002','$MODEL','SN2','$LOC'),
  ('$A3','OFT-LAP-00003','$MODEL','SN3','$LOC');"

# --- roles and privileges --------------------------------------------------------------------------------
section "roles: ims_app owns nothing and cannot do DDL"
eq "ims_app owns no table" owner "SELECT count(*) FROM pg_tables WHERE schemaname='public' AND tableowner NOT IN (SELECT rolname FROM pg_roles WHERE rolname='ims_owner')" "0"
fails "ims_app cannot CREATE TABLE" app "CREATE TABLE public.x (a int)" "permission denied for schema public"
fails "ims_app cannot read _prisma_migrations" app "SELECT 1 FROM _prisma_migrations" "permission denied"
ok "ims_app can read and write business tables" app "UPDATE users SET job_title='Engineer' WHERE id='$U1'"

section "audit_logs: append-only, hash-chain guard"
ok "app: lock chain head via audit_chain_lock()" app "SELECT * FROM audit_chain_lock()"
ok "app: first audit row (sequence 1, old timestamp) continues the chain" app "SELECT * FROM audit_chain_lock(); $(audit 1 "$H0" "$H1" "now() - interval '8 years'")"
fails "guard rejects a gap (sequence 3 after 1)" app "SELECT * FROM audit_chain_lock(); $(audit 3 "$H1" "$H3")" "trg_audit_chain_order"
fails "guard rejects a wrong prev_hash" app "SELECT * FROM audit_chain_lock(); $(audit 2 "$H0" "$H2")" "trg_audit_chain_order"
fails "guard rejects a repeated sequence" app "SELECT * FROM audit_chain_lock(); $(audit 1 "$H0" "$H1")" "trg_audit_chain_order"
ok "app: second audit row inside a rolled-back transaction" app "BEGIN; SELECT * FROM audit_chain_lock(); $(audit 2 "$H1" "$H2"); ROLLBACK"
eq "rollback left the head at sequence 1 (no gap)" owner "SELECT last_sequence FROM audit_chain_head" "1"
ok "app: sequence 2 still fits after the rollback" app "SELECT * FROM audit_chain_lock(); $(audit 2 "$H1" "$H2")"
ok "app: sequence 3" app "SELECT * FROM audit_chain_lock(); $(audit 3 "$H2" "$H3")"
eq "head advanced to sequence 3 with row hash" owner "SELECT last_sequence || ':' || (last_hash = repeat('3',64))::text FROM audit_chain_head" "3:true"
fails "ims_app cannot UPDATE audit_logs" app "UPDATE audit_logs SET action='x' WHERE sequence=2" "permission denied"
fails "ims_app cannot DELETE audit_logs" app "DELETE FROM audit_logs WHERE sequence=2" "permission denied"
fails "ims_app cannot TRUNCATE audit_logs" app "TRUNCATE audit_logs" "permission denied"
fails "owner UPDATE blocked by trigger" owner "UPDATE audit_logs SET action='x' WHERE sequence=2" "trg_append_only"
fails "owner DELETE blocked by trigger" owner "DELETE FROM audit_logs WHERE sequence=2" "trg_append_only"
fails "owner TRUNCATE blocked by trigger" owner "TRUNCATE audit_logs" "trg_append_only"

section "audit_chain_head, anchor and retention config are not writable by the app"
fails "ims_app cannot UPDATE audit_chain_head" app "UPDATE audit_chain_head SET last_sequence = 0" "permission denied"
fails "ims_app cannot INSERT audit_chain_head" app "INSERT INTO audit_chain_head VALUES (false, 0, repeat('0',64))" "permission denied"
fails "ims_app cannot DELETE audit_chain_head" app "DELETE FROM audit_chain_head" "permission denied"
fails "ims_app cannot SELECT ... FOR UPDATE on the head" app "SELECT * FROM audit_chain_head FOR UPDATE" "permission denied"
fails "ims_app cannot write audit_chain_anchor" app "INSERT INTO audit_chain_anchor (sequence, row_hash) VALUES (1, repeat('1',64))" "permission denied"
fails "ims_app cannot write audit_retention_config" app "UPDATE audit_retention_config SET retention_years = 1" "permission denied"
ok "ims_app can read audit_chain_head" app "SELECT last_sequence FROM audit_chain_head"
fails "chain head is single-row (CHECK id)" owner "INSERT INTO audit_chain_head VALUES (false, 0, repeat('0',64))" "violates"

section "definer functions are immune to a forged search_path"
ok "owner plants a fake audit_chain_head in schema evil" owner "
  CREATE SCHEMA evil; GRANT USAGE ON SCHEMA evil TO ims_app;
  CREATE TABLE evil.audit_chain_head (id boolean, last_sequence bigint, last_hash char(64));
  INSERT INTO evil.audit_chain_head VALUES (true, 999, repeat('f',64));
  GRANT SELECT ON evil.audit_chain_head TO ims_app"
eq "audit_chain_lock() ignores search_path=evil" app "SET search_path = evil, public; SELECT last_sequence FROM audit_chain_lock()" "3"
ok "insert under search_path=evil still follows the real chain" app "SET search_path = evil, public; SELECT * FROM audit_chain_lock(); $(audit 4 "$H3" "$H4")"
eq "real head advanced, fake untouched" owner "SELECT (SELECT last_sequence FROM public.audit_chain_head) || ':' || (SELECT last_sequence FROM evil.audit_chain_head)" "4:999"
ok "drop schema evil" owner "DROP SCHEMA evil CASCADE"

section "audit chain verification queries (4.6.11)"
chain_check() { psql "$(libpq_url "$DATABASE_OWNER_URL")" -X -qAt -f "$DB_SCRIPTS_DIR/audit-chain-verify.sql" 2>&1; }
out="$(chain_check)"; if [ -z "$out" ]; then note ok "verifier finds an intact chain"; else note bad "verifier finds an intact chain" "$out"; fi
ok "tamper: owner disables triggers and rewrites prev_hash of sequence 3" owner "ALTER TABLE audit_logs DISABLE TRIGGER USER; UPDATE audit_logs SET prev_hash = repeat('f',64) WHERE sequence = 3; ALTER TABLE audit_logs ENABLE TRIGGER USER"
out="$(chain_check)"; if [ "$out" = "3" ]; then note ok "verifier reports the exact tampered sequence (3)"; else note bad "verifier reports sequence 3" "got: $out"; fi
ok "tamper: restore" owner "ALTER TABLE audit_logs DISABLE TRIGGER USER; UPDATE audit_logs SET prev_hash = repeat('2',64) WHERE sequence = 3; ALTER TABLE audit_logs ENABLE TRIGGER USER"
ok "tamper: delete a middle row" owner "ALTER TABLE audit_logs DISABLE TRIGGER USER; DELETE FROM audit_logs WHERE sequence = 2; ALTER TABLE audit_logs ENABLE TRIGGER USER"
out="$(chain_check)"; if [ "$out" = "3" ]; then note ok "verifier detects the gap at sequence 3"; else note bad "verifier detects the gap" "got: $out"; fi
ok "tamper: restore the deleted row" owner "ALTER TABLE audit_logs DISABLE TRIGGER USER; $(audit 2 "$H1" "$H2"); ALTER TABLE audit_logs ENABLE TRIGGER USER"
out="$(chain_check)"; if [ -z "$out" ]; then note ok "chain intact again"; else note bad "chain intact again" "$out"; fi

section "ims_retention: purge old rows and anonymise actor_name only"
fails "retention cannot read business tables" ret "SELECT 1 FROM users" "permission denied"
fails "retention cannot update the chain head" ret "UPDATE audit_chain_head SET last_sequence = 0" "permission denied"
fails "retention cannot insert audit rows" ret "$(audit 5 "$H4" "repeat('5',64)")" "permission denied"
fails "retention cannot TRUNCATE" ret "TRUNCATE audit_logs" "permission denied"
fails "retention cannot DELETE a row younger than the retention" ret "DELETE FROM audit_logs WHERE sequence = 3" "trg_append_only"
fails "retention cannot UPDATE another column" ret "UPDATE audit_logs SET action = 'x' WHERE sequence = 3" "permission denied"
ok "retention anonymises actor_name" ret "UPDATE audit_logs SET actor_name = 'Former employee' WHERE sequence = 3"
eq "actor_name changed, chain unaffected" owner "SELECT actor_name FROM audit_logs WHERE sequence = 3" "Former employee"
ok "retention writes the anchor, then purges the row older than the retention" ret "
  INSERT INTO audit_chain_anchor (sequence, row_hash) VALUES (1, repeat('1',64));
  DELETE FROM audit_logs WHERE sequence = 1"
eq "old row is gone" owner "SELECT count(*) FROM audit_logs WHERE sequence = 1" "0"
out="$(chain_check)"; if [ -z "$out" ]; then note ok "verifier trusts the anchor after the purge"; else note bad "verifier after purge" "$out"; fi
ok "app can still append after the purge" app "SELECT * FROM audit_chain_lock(); $(audit 5 "$H4" "repeat('5',64)")"

section "append-only tables: stock_movements, asset_history, comments, asset_transfers, year_end_snapshots"
ok "seed a consumable stock level and movement" owner "
  INSERT INTO categories (id, name, kind) VALUES ('00000000-0000-0000-0000-0000000000e1','Tea','CONSUMABLE');
  INSERT INTO item_models (id, category_id, name) VALUES ('00000000-0000-0000-0000-0000000000e2','00000000-0000-0000-0000-0000000000e1','Tea bags');
  INSERT INTO stock_locations (id, name, kind) VALUES ('00000000-0000-0000-0000-0000000000e3','Store','STORE');
  INSERT INTO stock_levels (item_model_id, stock_location_id, quantity) VALUES ('00000000-0000-0000-0000-0000000000e2','00000000-0000-0000-0000-0000000000e3', 10)"
SM="'00000000-0000-0000-0000-0000000000e2','00000000-0000-0000-0000-0000000000e3'"
ok "app can INSERT stock_movements" app "INSERT INTO stock_movements (id, item_model_id, stock_location_id, type, quantity, balance_after, unit_cost, performed_by_id) VALUES ('00000000-0000-0000-0000-0000000000f1', $SM, 'RECEIVE', 10, 10, 5, '$U1')"
fails "app cannot UPDATE stock_movements" app "UPDATE stock_movements SET note='x'" "permission denied"
fails "app cannot DELETE stock_movements" app "DELETE FROM stock_movements" "permission denied"
fails "app cannot TRUNCATE stock_movements" app "TRUNCATE stock_movements" "permission denied"
fails "owner UPDATE stock_movements blocked by trigger" owner "UPDATE stock_movements SET note='x'" "trg_append_only"
fails "owner TRUNCATE stock_movements blocked by trigger" owner "TRUNCATE stock_movements CASCADE" "trg_append_only"
fails "ISSUE with a positive quantity violates the sign CHECK" app "INSERT INTO stock_movements (item_model_id, stock_location_id, type, quantity, balance_after, performed_by_id) VALUES ($SM, 'ISSUE', 1, 11, '$U1')" "ck_stock_movements_sign"
fails "ADJUST without a reason is refused" app "INSERT INTO stock_movements (item_model_id, stock_location_id, type, quantity, balance_after, performed_by_id) VALUES ($SM, 'ADJUST', -1, 9, '$U1')" "ck_stock_movements_reason"
ok "a movement can be reversed once ..." app "INSERT INTO stock_movements (id, item_model_id, stock_location_id, type, quantity, balance_after, reason_code, reverses_movement_id, performed_by_id) VALUES ('00000000-0000-0000-0000-0000000000f2', $SM, 'ADJUST', -10, 0, 'RECEIPT_ERROR', '00000000-0000-0000-0000-0000000000f1', '$U1')"
fails "... but not twice (uq_stock_movements_reverses)" app "INSERT INTO stock_movements (item_model_id, stock_location_id, type, quantity, balance_after, reason_code, reverses_movement_id, performed_by_id) VALUES ($SM, 'ADJUST', -1, 0, 'RECEIPT_ERROR', '00000000-0000-0000-0000-0000000000f1', '$U1')" "uq_stock_movements_reverses"
fails "stock level cannot go negative" app "UPDATE stock_levels SET quantity = -1" "ck_stock_levels_quantity_nonneg"
ok "app can INSERT asset_history" app "INSERT INTO asset_history (asset_id, event_type) VALUES ('$A1','CREATED')"
fails "app cannot UPDATE asset_history" app "UPDATE asset_history SET reason='x'" "permission denied"
fails "owner UPDATE asset_history blocked by trigger" owner "UPDATE asset_history SET reason='x'" "trg_append_only"
ok "seed a request" owner "INSERT INTO request_types (id, code, name, kind) VALUES ('00000000-0000-0000-0000-0000000000f4','NEW_ITEM','New item','NEW_ITEM');
  INSERT INTO requests (id, request_type_id, kind, requester_id, created_by_id, reason) VALUES ('00000000-0000-0000-0000-0000000000f3','00000000-0000-0000-0000-0000000000f4','NEW_ITEM','$U1','$U1','need one')"
fails "a comment must belong to exactly one thread" app "INSERT INTO comments (author_id, body) VALUES ('$U1', 'orphan')" "ck_comments_one_parent"
ok "a comment on a request" app "INSERT INTO comments (id, request_id, author_id, body) VALUES ('00000000-0000-0000-0000-0000000000f5','00000000-0000-0000-0000-0000000000f3','$U1','hello')"
fails "app cannot UPDATE comments" app "UPDATE comments SET body='x'" "permission denied"
fails "owner DELETE comments blocked by trigger" owner "DELETE FROM comments" "trg_append_only"
ok "app can INSERT asset_transfers" app "INSERT INTO asset_transfers (asset_id, kind, to_location_id, reason, performed_by_id) VALUES ('$A1','LOCATION_MOVE','$LOC','moving floors today','$U1')"
fails "transfer reason shorter than 10 characters is refused" app "INSERT INTO asset_transfers (asset_id, kind, to_location_id, reason, performed_by_id) VALUES ('$A1','LOCATION_MOVE','$LOC','short','$U1')" "ck_asset_transfers_reason"
fails "app cannot DELETE asset_transfers" app "DELETE FROM asset_transfers" "permission denied"
fails "owner UPDATE asset_transfers blocked by trigger" owner "UPDATE asset_transfers SET reason='another long reason'" "trg_append_only"
ok "app can INSERT year_end_snapshots" app "INSERT INTO year_end_snapshots (fiscal_year_start, fiscal_year_end, generated_by_id, sha256) VALUES ('2025-07-01','2026-06-30','$U1',repeat('a',64))"
fails "year-end snapshot is unique per fiscal year" app "INSERT INTO year_end_snapshots (fiscal_year_start, fiscal_year_end, generated_by_id, sha256) VALUES ('2025-07-01','2026-06-30','$U1',repeat('b',64))" "uq_year_end_snapshots_year"
fails "app cannot UPDATE year_end_snapshots" app "UPDATE year_end_snapshots SET sha256 = repeat('c',64)" "permission denied"

section "assignments and loans"
ASG="INSERT INTO assignments (asset_id, user_id, assigned_by_id, condition_out)"
ok "open assignment for asset 1" app "$ASG VALUES ('$A1','$U1','$U2','GOOD')"
fails "second open assignment for asset 1 (uq_assignments_open_per_asset)" app "$ASG VALUES ('$A1','$U2','$U2','GOOD')" "uq_assignments_open_per_asset"
fails "assignment needs exactly one of user or location" app "INSERT INTO assignments (asset_id, assigned_by_id, condition_out) VALUES ('$A2','$U2','GOOD')" "ck_assignments_target"
fails "closing without a reason is refused" app "UPDATE assignments SET returned_at = now() + interval '1 minute' WHERE asset_id='$A1'" "ck_assignments_return"
fails "RETURNED without condition_in is refused" app "UPDATE assignments SET returned_at = now() + interval '1 minute', close_reason = 'RETURNED' WHERE asset_id='$A1'" "ck_assignments_return"
fails "loan on an asset with an open assignment (uq_loan_vs_assignment)" app "INSERT INTO loans (asset_id, borrower_id, issued_by_id, status, due_at, condition_out) VALUES ('$A1','$U2','$U2','ACTIVE', current_date + 5, 'GOOD')" "uq_loan_vs_assignment"
ok "close the assignment (RETURNED with condition)" app "UPDATE assignments SET returned_at = now() + interval '1 minute', close_reason = 'RETURNED', condition_in = 'GOOD' WHERE asset_id='$A1'"
ok "a new open assignment is allowed after the close" app "$ASG VALUES ('$A1','$U2','$U2','GOOD')"
ok "loan for asset 2" app "INSERT INTO loans (id, asset_id, borrower_id, issued_by_id, status, due_at, condition_out) VALUES ('00000000-0000-0000-0000-0000000000f6','$A2','$U1','$U2','ACTIVE', current_date + 5, 'GOOD')"
fails "second live loan for asset 2 (uq_loans_live_per_asset)" app "INSERT INTO loans (asset_id, borrower_id, issued_by_id, status, due_at, condition_out) VALUES ('$A2','$U2','$U2','ACTIVE', current_date + 5, 'GOOD')" "uq_loans_live_per_asset"
fails "assignment of a loaned asset (uq_assignment_vs_loan)" app "$ASG VALUES ('$A2','$U2','$U2','GOOD')" "uq_assignment_vs_loan"
fails "ACTIVE loan needs due_at and condition_out (ck_loans_active)" app "INSERT INTO loans (asset_id, borrower_id, issued_by_id, status) VALUES ('$A3','$U2','$U2','ACTIVE')" "ck_loans_active"
fails "extension_count above 3 is refused" app "UPDATE loans SET extension_count = 4" "ck_loans_extension"
ok "RESERVED loan needs neither" app "INSERT INTO loans (asset_id, borrower_id, issued_by_id, status) VALUES ('$A3','$U2','$U2','RESERVED')"
ok "RETURNED loan frees the asset slot" app "UPDATE loans SET status='RETURNED', returned_at=now(), condition_in='GOOD' WHERE id='00000000-0000-0000-0000-0000000000f6'"
ok "asset 2 can be loaned again" app "INSERT INTO loans (asset_id, borrower_id, issued_by_id, status, due_at, condition_out) VALUES ('$A2','$U2','$U2','ACTIVE', current_date + 5, 'GOOD')"

section "disposal flag"
ok "propose a disposal for asset 3 and flag the asset" owner "
  INSERT INTO disposals (id, asset_id, method, reason, proposed_by_id) VALUES ('00000000-0000-0000-0000-0000000000f7','$A3','SCRAP','end of life','$U1');
  UPDATE assets SET disposal_pending = true, pending_disposal_id = '00000000-0000-0000-0000-0000000000f7' WHERE id='$A3';
  UPDATE loans SET status='CANCELLED' WHERE asset_id='$A3'"
fails "pending flag without a disposal id (ck_assets_disposal_pending)" app "UPDATE assets SET disposal_pending = true WHERE id='$A2'" "ck_assets_disposal_pending"
fails "assignment blocked while disposal pending (ck_disposal_pending_block)" app "$ASG VALUES ('$A3','$U2','$U2','GOOD')" "ck_disposal_pending_block"
fails "loan blocked while disposal pending (ck_disposal_pending_block)" app "INSERT INTO loans (asset_id, borrower_id, issued_by_id, status) VALUES ('$A3','$U2','$U2','RESERVED')" "ck_disposal_pending_block"
fails "second non-rejected disposal (uq_disposals_open_per_asset)" app "INSERT INTO disposals (asset_id, method, reason, proposed_by_id) VALUES ('$A3','SCRAP','again','$U1')" "uq_disposals_open_per_asset"

section "unique and partial unique indexes, tags, settings"
fails "asset tag is unique" app "INSERT INTO assets (tag, item_model_id) VALUES ('OFT-LAP-00001','$MODEL')" "uq_assets_tag"
fails "asset tag format CHECK" app "INSERT INTO assets (tag, item_model_id) VALUES ('lap-1','$MODEL')" "ck_assets_tag_format"
fails "serial unique per model (uq_assets_model_serial)" app "INSERT INTO assets (tag, item_model_id, serial) VALUES ('OFT-LAP-00009','$MODEL','SN1')" "uq_assets_model_serial"
ok "NULL serials do not collide" app "INSERT INTO assets (tag, item_model_id) VALUES ('OFT-LAP-00010','$MODEL'), ('OFT-LAP-00011','$MODEL')"
ok "department code, active" app "INSERT INTO departments (code, name) VALUES ('ENG','Engineering')"
fails "department code unique case-insensitively among active rows" app "INSERT INTO departments (code, name) VALUES ('eng','Other')" "uq_departments_code"
fails "department name unique case-insensitively" app "INSERT INTO departments (code, name) VALUES ('X1','engineering')" "uq_departments_name"
ok "archive the department" app "UPDATE departments SET archived_at = now() WHERE code='ENG'"
ok "an archived row frees the name" app "INSERT INTO departments (code, name) VALUES ('ENG','Engineering')"
fails "category tag prefix unique among active categories" app "INSERT INTO categories (name, kind, tag_prefix, useful_life_months) VALUES ('Other','ASSET','lap',12)" "uq_categories_tag_prefix"
fails "ASSET category needs tag prefix and useful life" app "INSERT INTO categories (name, kind) VALUES ('Bare','ASSET')" "ck_categories_asset"
fails "user email unique case-insensitively (citext)" app "INSERT INTO users (employee_code, name, email, floor_location_id, joined_at) VALUES ('E9','X','ALICE@example.com','$LOC','2026-01-01')" "users_email_key|uq_users_email"
fails "contractor needs contract_ends_at (ck_users_contract)" app "INSERT INTO users (employee_code, name, email, floor_location_id, joined_at, employment_type) VALUES ('E8','X','x@example.com','$LOC','2026-01-01','CONTRACTOR')" "ck_users_contract"
fails "manager cannot be self" app "UPDATE users SET manager_id = id WHERE id='$U1'" "ck_users_manager_not_self"
ok "global setting" app "INSERT INTO settings (key, value, value_type, \"group\") VALUES ('loan.maxExtensions', '1', 'number', 'loan')"
fails "global setting key is unique (uq_settings_global)" app "INSERT INTO settings (key, value, value_type, \"group\") VALUES ('loan.maxExtensions', '2', 'number', 'loan')" "uq_settings_global"
ok "category override of the same key" app "INSERT INTO settings (key, category_id, value, value_type, \"group\") VALUES ('loan.maxExtensions', '$CAT', '2', 'number', 'loan')"
fails "category override is unique (uq_settings_category)" app "INSERT INTO settings (key, category_id, value, value_type, \"group\") VALUES ('loan.maxExtensions', '$CAT', '3', 'number', 'loan')" "uq_settings_category"
eq "tag sequence: first number" app "INSERT INTO tag_sequences (prefix, next_value, created_at, updated_at) VALUES ('LAP', 2, now(), now()) ON CONFLICT (prefix) DO UPDATE SET next_value = tag_sequences.next_value + 1, updated_at = now() RETURNING next_value - 1" "1"
eq "tag sequence: second number" app "INSERT INTO tag_sequences (prefix, next_value, created_at, updated_at) VALUES ('LAP', 2, now(), now()) ON CONFLICT (prefix) DO UPDATE SET next_value = tag_sequences.next_value + 1, updated_at = now() RETURNING next_value - 1" "2"
eq "tag sequence: block of 5 starts at 3" app "INSERT INTO tag_sequences (prefix, next_value, created_at, updated_at) VALUES ('LAP', 6, now(), now()) ON CONFLICT (prefix) DO UPDATE SET next_value = tag_sequences.next_value + 5, updated_at = now() RETURNING next_value - 5" "3"
fails "tag sequence cannot be below 1" app "UPDATE tag_sequences SET next_value = 0" "ck_tag_sequences_next"

section "CHECK constraints"
fails "salvage above cost (ck_assets_money)" app "UPDATE assets SET purchase_cost = 100, salvage_value = 200 WHERE id='$A1'" "ck_assets_money"
fails "negative purchase cost" app "UPDATE assets SET purchase_cost = -1 WHERE id='$A1'" "ck_assets_money"
fails "currency must be three capitals" app "UPDATE assets SET currency = 'pk' WHERE id='$A1'" "ck_assets_currency|value too long"
fails "custom_fields must be a JSON object" app "UPDATE assets SET custom_fields = '[]' WHERE id='$A1'" "ck_assets_custom_fields_object"
ok "custom_fields containment query" app "SELECT count(*) FROM assets WHERE custom_fields @> '{\"ram_gb\": 16}'"
fails "seats_assigned above seats_bought (ck_licenses_seats)" app "INSERT INTO software_licenses (name, category_id, seats_bought, seats_assigned, cost_per_seat, start_date) VALUES ('Tool','$CAT',1,2,10,'2026-01-01')" "ck_licenses_seats"
ok "license with free seats" app "INSERT INTO software_licenses (id, name, category_id, seats_bought, cost_per_seat, start_date) VALUES ('00000000-0000-0000-0000-0000000000f8','Tool','$CAT',2,10,'2026-01-01')"
ok "one open seat per user" app "INSERT INTO license_seats (license_id, user_id, assigned_by_id) VALUES ('00000000-0000-0000-0000-0000000000f8','$U1','$U2')"
fails "second open seat for the same user (uq_license_seats_open_user)" app "INSERT INTO license_seats (license_id, user_id, assigned_by_id) VALUES ('00000000-0000-0000-0000-0000000000f8','$U1','$U2')" "uq_license_seats_open_user"
fails "a seat needs exactly one holder" app "INSERT INTO license_seats (license_id, assigned_by_id) VALUES ('00000000-0000-0000-0000-0000000000f8','$U2')" "ck_license_seats_holder"
fails "reducing seats_bought below seats_assigned fails" app "UPDATE software_licenses SET seats_assigned = 1, seats_bought = 0 WHERE id='00000000-0000-0000-0000-0000000000f8'" "ck_licenses_seats"
fails "delegation must end after it starts and not delegate to self" app "INSERT INTO delegations (delegator_id, delegate_id, starts_at, ends_at) VALUES ('$U1','$U1', now(), now() + interval '1 day')" "ck_delegations"
fails "rejected approval needs a comment" app "INSERT INTO approvals (subject_type, subject_id, step_order, approver_type, approver_id, status, decided_at, decided_by_id) VALUES ('REQUEST','$U1',1,'USER','$U1','REJECTED', now(), '$U1')" "ck_approvals_decision"
ok "approval attempt 1" app "INSERT INTO approvals (subject_type, subject_id, step_order, approver_type, approver_id) VALUES ('REQUEST','$U1',1,'USER','$U1')"
fails "approval step unique per attempt" app "INSERT INTO approvals (subject_type, subject_id, step_order, approver_type, approver_id) VALUES ('REQUEST','$U1',1,'USER','$U2')" "uq_approvals_subject_type_subject_id_step_order_attempt|unique"
fails "rule step ROLE needs role_id (ck_rule_steps_ref)" app "INSERT INTO approval_rules (id, name, subject) VALUES ('00000000-0000-0000-0000-0000000000f9','Rule','REQUEST'); INSERT INTO approval_rule_steps (rule_id, step_order, approver_type) VALUES ('00000000-0000-0000-0000-0000000000f9',1,'ROLE')" "ck_rule_steps_ref"
fails "attachment mime type allow-list" app "INSERT INTO attachments (owner_type, owner_id, file_name, mime_type, size_bytes, storage_key, sha256, uploaded_by_id) VALUES ('Asset','$A1','a.exe','application/x-msdownload',10,'k1',repeat('a',64),'$U1')" "ck_attachments_mime"
fails "attachment larger than 10 MB" app "INSERT INTO attachments (owner_type, owner_id, file_name, mime_type, size_bytes, storage_key, sha256, uploaded_by_id) VALUES ('Asset','$A1','a.pdf','application/pdf',10485761,'k2',repeat('a',64),'$U1')" "ck_attachments_size"

section "purchasing: received never above ordered, three quotes at most"
ok "purchase chain" owner "
  INSERT INTO vendors (id, name) VALUES ('00000000-0000-0000-0000-000000000101','V1'),('00000000-0000-0000-0000-000000000102','V2'),
    ('00000000-0000-0000-0000-000000000103','V3'),('00000000-0000-0000-0000-000000000104','V4');
  INSERT INTO departments (id, code, name) VALUES ('00000000-0000-0000-0000-000000000105','OPS','Operations');
  INSERT INTO purchase_requests (id, requester_id, department_id, justification) VALUES ('00000000-0000-0000-0000-000000000106','$U1','00000000-0000-0000-0000-000000000105','need');
  INSERT INTO purchase_request_lines (id, purchase_request_id, description, quantity, estimated_unit_cost) VALUES ('00000000-0000-0000-0000-000000000107','00000000-0000-0000-0000-000000000106','Laptop',5,100);
  INSERT INTO purchase_orders (id, purchase_request_id, vendor_id) VALUES ('00000000-0000-0000-0000-000000000108','00000000-0000-0000-0000-000000000106','00000000-0000-0000-0000-000000000101');
  INSERT INTO purchase_order_lines (id, purchase_order_id, purchase_request_line_id, description, quantity_ordered, unit_price) VALUES ('00000000-0000-0000-0000-000000000109','00000000-0000-0000-0000-000000000108','00000000-0000-0000-0000-000000000107','Laptop',5,100)"
ok "receive 3 of 5" app "UPDATE purchase_order_lines SET quantity_received = 3 WHERE id='00000000-0000-0000-0000-000000000109'"
fails "receive 6 of 5 (ck_po_lines_received_le_ordered)" app "UPDATE purchase_order_lines SET quantity_received = 6 WHERE id='00000000-0000-0000-0000-000000000109'" "ck_po_lines_received_le_ordered"
fails "received + short-closed above ordered (ck_po_lines_short)" app "UPDATE purchase_order_lines SET quantity_short_closed = 3 WHERE id='00000000-0000-0000-0000-000000000109'" "ck_po_lines_short"
fails "rejected goods need a reason (ck_gr_lines_qty)" app "INSERT INTO goods_receipts (id, purchase_order_id, received_by_id) VALUES ('00000000-0000-0000-0000-00000000010a','00000000-0000-0000-0000-000000000108','$U1'); INSERT INTO goods_receipt_lines (goods_receipt_id, purchase_order_line_id, quantity_received, quantity_rejected, unit_cost) VALUES ('00000000-0000-0000-0000-00000000010a','00000000-0000-0000-0000-000000000109',1,1,100)" "ck_gr_lines_qty"
QI="INSERT INTO purchase_quotes (purchase_request_id, vendor_id, quote_ref, quote_date, amount)"
PRQ=00000000-0000-0000-0000-000000000106
ok "quote 1" app "$QI VALUES ('$PRQ','00000000-0000-0000-0000-000000000101','Q1','2026-01-01',100)"
ok "quote 2 (selected)" app "$QI VALUES ('$PRQ','00000000-0000-0000-0000-000000000102','Q2','2026-01-01',90)"
ok "quote 3" app "$QI VALUES ('$PRQ','00000000-0000-0000-0000-000000000103','Q3','2026-01-01',95)"
fails "fourth quote (ck_purchase_quotes_max3)" app "$QI VALUES ('$PRQ','00000000-0000-0000-0000-000000000104','Q4','2026-01-01',99)" "ck_purchase_quotes_max3"
ok "select one quote" app "UPDATE purchase_quotes SET is_selected = true WHERE quote_ref='Q1'"
fails "only one selected quote (uq_purchase_quotes_selected)" app "UPDATE purchase_quotes SET is_selected = true WHERE quote_ref='Q2'" "uq_purchase_quotes_selected"

section "stock counts"
ok "count line variance is generated" owner "INSERT INTO stock_counts (id, stock_location_id, counted_by_id) VALUES ('00000000-0000-0000-0000-00000000010b','00000000-0000-0000-0000-0000000000e3','$U1');
  INSERT INTO stock_count_lines (id, stock_count_id, item_model_id, expected_qty, counted_qty) VALUES ('00000000-0000-0000-0000-00000000010c','00000000-0000-0000-0000-00000000010b','00000000-0000-0000-0000-0000000000e2',10,7)"
eq "variance = counted - expected" owner "SELECT variance FROM stock_count_lines" "-3.000"
fails "second OPEN count for a location (uq_stock_counts_open)" app "INSERT INTO stock_counts (stock_location_id, counted_by_id, period_month) VALUES ('00000000-0000-0000-0000-0000000000e3','$U1','2026-02-01')" "uq_stock_counts_open"

section "reconciliation queries (4.6.9) on the test data"
# These fixtures are not consistent business data (levels written by hand), so only check the queries execute.
if psql "$(libpq_url "$DATABASE_OWNER_URL")" -X -q -v ON_ERROR_STOP=1 -f "$DB_SCRIPTS_DIR/reconcile.sql" >/dev/null 2>&1; then note ok "all reconciliation queries execute"; else note bad "reconciliation queries execute"; fi

section "indexes and triggers exist"
for ix in uq_assignments_open_per_asset uq_loans_live_per_asset uq_loans_reservation uq_license_seats_open_user uq_license_seats_open_dept \
  uq_loan_reservations_waiting uq_disposals_open_per_asset uq_stock_counts_open uq_employee_events_leaver uq_assets_model_serial uq_kit_items_model \
  uq_kit_items_license uq_settings_global uq_settings_category uq_roles_code uq_departments_code uq_departments_name uq_locations_sibling_name \
  uq_categories_sibling_name uq_categories_tag_prefix uq_custom_fields_key uq_item_models_name uq_item_models_sku uq_vendors_name uq_kits_name \
  uq_stock_locations_name uq_software_licenses_name uq_request_types_code uq_approval_rules_name uq_approvals_one_override \
  uq_stock_adjustments_count_line uq_stock_movements_adjustment uq_stock_movements_reverses uq_stock_adjustments_reverses uq_asset_audits_open \
  uq_asset_audit_scans_client uq_stock_counts_month uq_purchase_quotes_selected uq_license_renewals_pending uq_leaver_reassignments_item \
  uq_import_batches_applied_file uq_year_end_snapshots_year ix_assets_custom_fields_gin ix_item_models_custom_fields_gin \
  ix_software_licenses_custom_fields_gin ix_assets_tag_trgm ix_users_name_trgm ix_assets_holder ix_loans_due_at ix_approvals_inbox \
  ix_notifications_unread ix_audit_logs_created_at_brin ix_locations_path; do
  eq "index $ix" owner "SELECT count(*) FROM pg_indexes WHERE schemaname='public' AND indexname='$ix'" "1"
done
eq "append-only triggers present" owner "SELECT count(*) FROM pg_trigger WHERE NOT tgisinternal AND tgname IN ('audit_logs_no_update_delete','audit_logs_no_truncate','stock_movements_no_update_delete','stock_movements_no_truncate','asset_history_no_update_delete','comments_no_update_delete','asset_transfers_no_update_delete','year_end_snapshots_no_update_delete','audit_logs_chain_guard','loans_not_assigned','assignments_not_loaned','assignments_disposal_pending','loans_disposal_pending','purchase_quotes_max3')" "14"

section "reset (4.6.15)"
RESET=$REPO_ROOT/apps/api/db/reset.sql
reset_as() { # reset_as <role> <environment>
  psql "$(libpq_url "$(conn "$1")")" -X -qAt -v ON_ERROR_STOP=1 -c "SET ims.environment = '$2'" -f "$RESET" 2>&1; }
if out="$(reset_as owner production)"; then note bad "reset must refuse in production" "$out"; elif grep -q 'forbidden outside' <<<"$out"; then note ok "reset refuses ims.environment=production"; else note bad "reset refuses production" "$out"; fi
if out="$(run owner "BEGIN; $(cat "$RESET" | sed '1,/^BEGIN;/d' | sed '$d')" 2>&1)"; then note bad "reset without ims.environment must refuse" "$out"; elif grep -q 'forbidden outside' <<<"$out"; then note ok "reset refuses when ims.environment is not set"; else note bad "reset without environment" "$out"; fi
if out="$(reset_as app development)"; then note bad "reset as ims_app must fail" "$out"; elif grep -Eq 'permission denied|must run as' <<<"$out"; then note ok "reset as ims_app is refused"; else note bad "reset as ims_app" "$out"; fi
if out="$(reset_as ret development)"; then note bad "reset as ims_retention must fail" "$out"; elif grep -Eq 'permission denied|must run as' <<<"$out"; then note ok "reset as ims_retention is refused"; else note bad "reset as ims_retention" "$out"; fi
eq "audit rows exist before the reset" owner "SELECT count(*) > 0 FROM audit_logs" "t"
if out="$(reset_as owner development)"; then note ok "reset as owner in development succeeds"; else note bad "reset as owner in development" "$out"; fi
eq "audit_logs is empty" owner "SELECT count(*) FROM audit_logs" "0"
eq "business tables are empty" owner "SELECT (SELECT count(*) FROM users) + (SELECT count(*) FROM assets) + (SELECT count(*) FROM stock_movements) + (SELECT count(*) FROM comments)" "0"
eq "chain head is back to (0, 64 zeros)" owner "SELECT last_sequence || ':' || (last_hash = repeat('0',64))::text FROM audit_chain_head" "0:true"
eq "retention config survives" owner "SELECT retention_years FROM audit_retention_config" "7"
eq "migration history survives" owner "SELECT count(*) FROM _prisma_migrations" "$(find "$REPO_ROOT/apps/api/prisma/migrations" -mindepth 1 -maxdepth 1 -type d | wc -l | tr -d ' ')"
eq "triggers are enabled again" owner "SELECT count(*) FROM pg_trigger WHERE tgrelid IN ('audit_logs'::regclass,'stock_movements'::regclass,'asset_history'::regclass,'comments'::regclass,'asset_transfers'::regclass,'year_end_snapshots'::regclass) AND NOT tgisinternal AND tgenabled <> 'O'" "0"
out="$(psql "$(libpq_url "$DATABASE_OWNER_URL")" -X -qAt -v ON_ERROR_STOP=1 -f "$DB_SCRIPTS_DIR/reconcile.sql" 2>&1)"
if [ -z "$out" ]; then note ok "reconciliation queries return zero rows on the reset database"; else note bad "reconciliation queries on reset database" "$out"; fi
ok "audit chain restarts at sequence 1 after the reset" app "SELECT * FROM audit_chain_lock(); $(audit 1 "$H0" "$H1")"
fails "owner UPDATE audit_logs blocked again after the reset" owner "UPDATE audit_logs SET action='x'" "trg_append_only"
eq "serial numbers restart (RESTART IDENTITY)" owner "SELECT nextval(pg_get_serial_sequence('requests','number'))" "1"

# --- result ----------------------------------------------------------------------------------------------
echo
psql_as "$ADMIN_URL" -qc "DROP DATABASE IF EXISTS \"$DB\" WITH (FORCE)" >/dev/null 2>&1
echo "passed: $PASS   failed: $FAIL"
[ "$FAIL" -eq 0 ]
