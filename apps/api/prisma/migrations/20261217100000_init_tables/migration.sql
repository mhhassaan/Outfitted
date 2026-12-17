-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateExtension
CREATE EXTENSION IF NOT EXISTS "citext";

-- CreateExtension
CREATE EXTENSION IF NOT EXISTS "pg_trgm";

-- CreateEnum
CREATE TYPE "asset_status" AS ENUM ('ORDERED', 'IN_STOCK', 'ASSIGNED', 'ON_LOAN', 'IN_REPAIR', 'LOST', 'RETIRED', 'DISPOSED');

-- CreateEnum
CREATE TYPE "asset_condition" AS ENUM ('NEW', 'GOOD', 'FAIR', 'DAMAGED', 'MISSING_PARTS');

-- CreateEnum
CREATE TYPE "category_kind" AS ENUM ('ASSET', 'CONSUMABLE', 'LICENSE');

-- CreateEnum
CREATE TYPE "custom_field_type" AS ENUM ('TEXT', 'NUMBER', 'DATE', 'DROPDOWN', 'BOOLEAN');

-- CreateEnum
CREATE TYPE "request_kind" AS ENUM ('NEW_ITEM', 'REPLACEMENT', 'RETURN', 'FAULT', 'CONSUMABLE', 'LICENSE', 'LOAN', 'TRANSFER');

-- CreateEnum
CREATE TYPE "request_status" AS ENUM ('DRAFT', 'SUBMITTED', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'IN_FULFILMENT', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "approval_status" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'SKIPPED', 'SKIPPED_BY_OVERRIDE', 'ESCALATED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "approver_type" AS ENUM ('LINE_MANAGER', 'DEPT_HEAD', 'ROLE', 'USER', 'POSITION');

-- CreateEnum
CREATE TYPE "approval_subject" AS ENUM ('REQUEST', 'PURCHASE', 'DISPOSAL', 'STOCK_ADJUSTMENT', 'WRITE_OFF', 'LICENSE_RENEWAL', 'PO_SHORT_CLOSE');

-- CreateEnum
CREATE TYPE "loan_status" AS ENUM ('RESERVED', 'ACTIVE', 'EXTENDED', 'RETURNED', 'OVERDUE', 'LOST', 'CANCELLED');

-- CreateEnum
CREATE TYPE "return_line_status" AS ENUM ('OPEN', 'RETURNED', 'RETURNED_DAMAGED', 'MISSING', 'WAIVED', 'ESCALATED_HR');

-- CreateEnum
CREATE TYPE "stock_movement_type" AS ENUM ('RECEIVE', 'ISSUE', 'BULK_ISSUE', 'TRANSFER_OUT', 'TRANSFER_IN', 'ADJUST', 'RETURN');

-- CreateEnum
CREATE TYPE "adjustment_reason" AS ENUM ('COUNT_CORRECTION', 'DAMAGED', 'EXPIRED', 'WASTAGE', 'RECEIPT_ERROR', 'ISSUE_ERROR', 'THEFT', 'VENDOR_RETURN');

-- CreateEnum
CREATE TYPE "license_type" AS ENUM ('PER_SEAT', 'PER_ACCOUNT', 'USAGE_BASED', 'SERVER');

-- CreateEnum
CREATE TYPE "billing_cycle" AS ENUM ('MONTHLY', 'YEARLY', 'ONE_TIME');

-- CreateEnum
CREATE TYPE "ticket_type" AS ENUM ('CORRECTIVE', 'PREVENTIVE');

-- CreateEnum
CREATE TYPE "ticket_status" AS ENUM ('OPEN', 'IN_PROGRESS', 'WAITING_VENDOR', 'RESOLVED', 'CLOSED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "priority" AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'URGENT');

-- CreateEnum
CREATE TYPE "purchase_request_status" AS ENUM ('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'ORDERED', 'PARTIALLY_RECEIVED', 'RECEIVED', 'SHORT_CLOSED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "purchase_order_status" AS ENUM ('DRAFT', 'ISSUED', 'PARTIALLY_RECEIVED', 'RECEIVED', 'SHORT_CLOSED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "disposal_method" AS ENUM ('RESALE', 'DONATION', 'SCRAP', 'WRITE_OFF');

-- CreateEnum
CREATE TYPE "disposal_status" AS ENUM ('PROPOSED', 'APPROVED', 'REJECTED', 'COMPLETED');

-- CreateEnum
CREATE TYPE "data_wipe_method" AS ENUM ('CLEAR', 'PURGE', 'DESTROY', 'NOT_APPLICABLE');

-- CreateEnum
CREATE TYPE "employee_event_type" AS ENUM ('JOINER', 'LEAVER', 'MOVER');

-- CreateEnum
CREATE TYPE "employee_status" AS ENUM ('ACTIVE', 'NOTICE', 'INACTIVE');

-- CreateEnum
CREATE TYPE "notification_type" AS ENUM ('APPROVAL_NEEDED', 'REQUEST_DECIDED', 'LOW_STOCK', 'WARRANTY_ENDING', 'LICENSE_RENEWAL', 'LOAN_DUE', 'LOAN_OVERDUE', 'TICKET_UPDATED', 'CLEARANCE_PENDING', 'ESCALATION', 'REQUEST_FULFILLED', 'REQUEST_COMMENT', 'URGENT_REQUEST', 'APPROVAL_REMINDER', 'DELEGATION_STARTED', 'ASSET_ASSIGNED', 'ASSET_RETURNED', 'LOAN_OVERDUE_MANAGER', 'LOAN_OVERDUE_ADMIN', 'LOAN_LOST_REVIEW', 'RESERVATION_AVAILABLE', 'STOCK_ADJUST_PENDING', 'LICENSE_UNUSED', 'TICKET_ASSIGNED', 'MAINTENANCE_DUE', 'RETIRE_RECOMMENDED', 'JOINER_UPCOMING', 'MOVER_APPLIED', 'PURCHASE_DECIDED', 'GOODS_RECEIVED', 'RECEIPT_EXCESS', 'DISPOSAL_PENDING', 'LOSS_REVIEW_HR', 'ACCOUNT_SECURITY', 'JOB_FAILED', 'BACKUP_FAILED', 'AUDIT_CHAIN_BROKEN', 'APPROVAL_OVERRIDDEN', 'CONTRACT_ENDING', 'SEAT_RECLAIM_NOTICE', 'TRANSFER_RECEIVED', 'ASSIGNMENT_VOIDED', 'VENDOR_RETURN_OPEN', 'PO_SHORT_CLOSED', 'PASSWORD_RESET_BY_ADMIN', 'ACCOUNT_UNLOCKED', 'ACCOUNT_LOCKED', 'DEPARTURE_REASSIGNED', 'DAILY_DIGEST', 'ADMIN_CHANGE_PENDING', 'IMPORT_FINISHED', 'REASSIGNMENT_NEEDED');

-- CreateEnum
CREATE TYPE "permission_scope" AS ENUM ('OWN', 'TEAM', 'ALL');

-- CreateEnum
CREATE TYPE "location_type" AS ENUM ('SITE', 'BUILDING', 'FLOOR', 'ROOM', 'DESK', 'AREA');

-- CreateEnum
CREATE TYPE "depreciation_method" AS ENUM ('STRAIGHT_LINE');

-- CreateEnum
CREATE TYPE "custom_field_target" AS ENUM ('ASSET', 'ITEM_MODEL', 'LICENSE');

-- CreateEnum
CREATE TYPE "stock_location_kind" AS ENUM ('STORE', 'PANTRY');

-- CreateEnum
CREATE TYPE "stock_count_status" AS ENUM ('OPEN', 'SUBMITTED', 'APPLIED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "reservation_status" AS ENUM ('WAITING', 'OFFERED', 'FULFILLED', 'CANCELLED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "position_key" AS ENUM ('FINANCE_HEAD', 'CTO', 'CEO');

-- CreateEnum
CREATE TYPE "employee_event_status" AS ENUM ('PLANNED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "clearance_line_kind" AS ENUM ('ASSET', 'LICENSE_SEAT', 'LOAN');

-- CreateEnum
CREATE TYPE "job_run_status" AS ENUM ('RUNNING', 'SUCCESS', 'FAILED', 'SKIPPED');

-- CreateEnum
CREATE TYPE "job_trigger" AS ENUM ('SCHEDULE', 'MANUAL');

-- CreateEnum
CREATE TYPE "stock_adjustment_status" AS ENUM ('PENDING_APPROVAL', 'APPLIED', 'REJECTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "asset_history_type" AS ENUM ('CREATED', 'STATUS_CHANGE', 'HOLDER_CHANGE', 'LOCATION_CHANGE', 'CONDITION_CHANGE');

-- CreateEnum
CREATE TYPE "asset_audit_status" AS ENUM ('OPEN', 'CLOSED');

-- CreateEnum
CREATE TYPE "audit_scan_result" AS ENUM ('FOUND_OK', 'WRONG_PLACE', 'UNREGISTERED');

-- CreateEnum
CREATE TYPE "audit_actor_type" AS ENUM ('USER', 'SYSTEM_JOB', 'IMPORT');

-- CreateEnum
CREATE TYPE "audit_outcome" AS ENUM ('SUCCESS', 'DENIED');

-- CreateEnum
CREATE TYPE "pending_change_status" AS ENUM ('PENDING', 'CONFIRMED', 'REJECTED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "pending_change_type" AS ENUM ('ROLE', 'PASSWORD_RESET', 'SETTING', 'APPROVAL_RULE');

-- CreateEnum
CREATE TYPE "employment_type" AS ENUM ('EMPLOYEE', 'INTERN', 'CONTRACTOR', 'CONSULTANT');

-- CreateEnum
CREATE TYPE "reset_purpose" AS ENUM ('SELF_SERVICE', 'ADMIN_RESET', 'NEW_USER');

-- CreateEnum
CREATE TYPE "delivery_channel" AS ENUM ('EMAIL', 'ON_SCREEN');

-- CreateEnum
CREATE TYPE "revoke_reason" AS ENUM ('LOGOUT', 'ROTATED', 'REUSE_DETECTED', 'PASSWORD_CHANGE', 'ADMIN_SIGNOUT', 'USER_SIGNOUT', 'DEACTIVATED');

-- CreateEnum
CREATE TYPE "assignment_close_reason" AS ENUM ('RETURNED', 'TRANSFERRED', 'VOIDED', 'LOST');

-- CreateEnum
CREATE TYPE "transfer_kind" AS ENUM ('HOLDER_TRANSFER', 'LOCATION_MOVE');

-- CreateEnum
CREATE TYPE "goods_receipt_status" AS ENUM ('POSTED', 'REVERSED');

-- CreateEnum
CREATE TYPE "vendor_return_status" AS ENUM ('OPEN', 'SENT', 'CREDITED', 'REPLACED', 'CLOSED');

-- CreateEnum
CREATE TYPE "seat_usage_source" AS ENUM ('MANUAL', 'CSV');

-- CreateEnum
CREATE TYPE "renewal_status" AS ENUM ('PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'CANCELLED', 'APPLIED');

-- CreateEnum
CREATE TYPE "license_status" AS ENUM ('ACTIVE', 'EXPIRED');

-- CreateEnum
CREATE TYPE "reassignment_kind" AS ENUM ('DIRECT_REPORT_MANAGER', 'DEPARTMENT_HEAD', 'TICKET_ASSIGNEE', 'LICENSE_OWNER', 'STOCK_CONTACT', 'APPROVAL_STEP', 'OPEN_REQUEST', 'RESERVATION');

-- CreateEnum
CREATE TYPE "reassignment_status" AS ENUM ('OPEN', 'DONE', 'NOT_NEEDED');

-- CreateEnum
CREATE TYPE "attachment_kind" AS ENUM ('INVOICE', 'QUOTE', 'CERTIFICATE', 'CONTRACT', 'PHOTO', 'PROOF', 'OTHER');

-- CreateEnum
CREATE TYPE "import_kind" AS ENUM ('USERS', 'VENDORS', 'LOCATIONS', 'LICENSES', 'OPENING_STOCK', 'ASSETS');

-- CreateEnum
CREATE TYPE "import_status" AS ENUM ('VALIDATED', 'APPLIED', 'FAILED', 'CANCELLED', 'EXPIRED');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "employee_code" VARCHAR(20) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "email" CITEXT NOT NULL,
    "password_hash" VARCHAR(255),
    "status" "employee_status" NOT NULL DEFAULT 'ACTIVE',
    "department_id" UUID,
    "manager_id" UUID,
    "floor_location_id" UUID NOT NULL,
    "desk_location_id" UUID,
    "job_title" VARCHAR(120),
    "phone" VARCHAR(30),
    "joined_at" DATE NOT NULL,
    "left_at" DATE,
    "employment_type" "employment_type" NOT NULL DEFAULT 'EMPLOYEE',
    "contract_ends_at" DATE,
    "contract_alert_sent_at" TIMESTAMPTZ(6),
    "last_login_at" TIMESTAMPTZ(6),
    "failed_login_count" INTEGER NOT NULL DEFAULT 0,
    "locked_until" TIMESTAMPTZ(6),
    "locked_at" TIMESTAMPTZ(6),
    "unlocked_at" TIMESTAMPTZ(6),
    "unlocked_by_id" UUID,
    "must_change_password" BOOLEAN NOT NULL DEFAULT false,
    "password_changed_at" TIMESTAMPTZ(6),
    "temp_password_issued_at" TIMESTAMPTZ(6),
    "temp_password_issued_by_id" UUID,
    "temp_password_expires_at" TIMESTAMPTZ(6),
    "token_version" INTEGER NOT NULL DEFAULT 0,
    "anonymised_at" TIMESTAMPTZ(6),
    "notification_prefs" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "roles" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "code" VARCHAR(40) NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "description" TEXT,
    "is_system" BOOLEAN NOT NULL DEFAULT false,
    "archived_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "roles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "permissions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "code" VARCHAR(60) NOT NULL,
    "resource" VARCHAR(40) NOT NULL,
    "action" VARCHAR(40) NOT NULL,
    "description" VARCHAR(200) NOT NULL,
    "supports_scope" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "permissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "role_permissions" (
    "role_id" UUID NOT NULL,
    "permission_id" UUID NOT NULL,
    "scope" "permission_scope" NOT NULL DEFAULT 'ALL',

    CONSTRAINT "role_permissions_pkey" PRIMARY KEY ("role_id","permission_id")
);

-- CreateTable
CREATE TABLE "user_roles" (
    "user_id" UUID NOT NULL,
    "role_id" UUID NOT NULL,
    "assigned_by_id" UUID,
    "assigned_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_roles_pkey" PRIMARY KEY ("user_id","role_id")
);

-- CreateTable
CREATE TABLE "refresh_tokens" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "token_hash" CHAR(64) NOT NULL,
    "family_id" UUID NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "revoked_at" TIMESTAMPTZ(6),
    "revoked_reason" "revoke_reason",
    "revoked_by_id" UUID,
    "replaced_by_id" UUID,
    "replaced_at" TIMESTAMPTZ(6),
    "last_activity_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "user_agent" VARCHAR(255),
    "ip" INET,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "refresh_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "password_reset_tokens" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "token_hash" CHAR(64) NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "used_at" TIMESTAMPTZ(6),
    "requested_ip" INET,
    "purpose" "reset_purpose" NOT NULL DEFAULT 'SELF_SERVICE',
    "issued_by_id" UUID,
    "delivered_via" "delivery_channel" NOT NULL DEFAULT 'EMAIL',
    "revealed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "password_reset_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "departments" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "code" VARCHAR(20) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "head_id" UUID,
    "parent_id" UUID,
    "is_product_team" BOOLEAN NOT NULL DEFAULT false,
    "default_kit_id" UUID,
    "archived_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "departments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "locations" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "parent_id" UUID,
    "type" "location_type" NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "code" VARCHAR(30),
    "site" VARCHAR(60) NOT NULL DEFAULT 'HQ',
    "floor_number" INTEGER,
    "path" TEXT NOT NULL,
    "archived_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "locations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "categories" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "parent_id" UUID,
    "name" VARCHAR(100) NOT NULL,
    "kind" "category_kind" NOT NULL,
    "tag_prefix" VARCHAR(6),
    "useful_life_months" INTEGER,
    "depreciation_method" "depreciation_method" NOT NULL DEFAULT 'STRAIGHT_LINE',
    "salvage_percent" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "requires_data_wipe" BOOLEAN NOT NULL DEFAULT false,
    "is_loan_pool_eligible" BOOLEAN NOT NULL DEFAULT false,
    "is_desk_bound" BOOLEAN NOT NULL DEFAULT false,
    "managed_by_role_id" UUID,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "archived_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "custom_field_definitions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "category_id" UUID NOT NULL,
    "target" "custom_field_target" NOT NULL DEFAULT 'ASSET',
    "key" VARCHAR(40) NOT NULL,
    "label" VARCHAR(80) NOT NULL,
    "type" "custom_field_type" NOT NULL,
    "options" JSONB,
    "required" BOOLEAN NOT NULL DEFAULT false,
    "help_text" VARCHAR(200),
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "archived_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "custom_field_definitions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "item_models" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "category_id" UUID NOT NULL,
    "manufacturer" VARCHAR(80),
    "name" VARCHAR(150) NOT NULL,
    "model_number" VARCHAR(60),
    "sku" VARCHAR(60),
    "unit" VARCHAR(20) NOT NULL DEFAULT 'pcs',
    "is_serialised" BOOLEAN NOT NULL DEFAULT false,
    "specs" JSONB NOT NULL DEFAULT '{}',
    "is_requestable" BOOLEAN NOT NULL DEFAULT true,
    "reorder_point" DECIMAL(12,3),
    "reorder_quantity" DECIMAL(12,3),
    "default_unit_cost" DECIMAL(14,2),
    "last_unit_price" DECIMAL(14,2),
    "last_unit_price_at" DATE,
    "pack_size" INTEGER NOT NULL DEFAULT 1,
    "purchase_unit" VARCHAR(20),
    "currency" CHAR(3) NOT NULL DEFAULT 'PKR',
    "preferred_vendor_id" UUID,
    "is_loan_pool_model" BOOLEAN NOT NULL DEFAULT false,
    "custom_fields" JSONB NOT NULL DEFAULT '{}',
    "archived_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "item_models_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vendors" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "name" VARCHAR(150) NOT NULL,
    "contact_name" VARCHAR(100),
    "phone" VARCHAR(30),
    "email" VARCHAR(150),
    "address" TEXT,
    "tax_number" VARCHAR(30),
    "strn" VARCHAR(30),
    "withholding_rate" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "payment_terms" VARCHAR(100),
    "is_repair_shop" BOOLEAN NOT NULL DEFAULT false,
    "notes" TEXT,
    "archived_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "vendors_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "kits" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "name" VARCHAR(100) NOT NULL,
    "description" TEXT,
    "base_kit_id" UUID,
    "department_id" UUID,
    "role_id" UUID,
    "pre_approved" BOOLEAN NOT NULL DEFAULT true,
    "employment_types" "employment_type"[] DEFAULT ARRAY['EMPLOYEE', 'INTERN', 'CONTRACTOR', 'CONSULTANT']::"employment_type"[],
    "archived_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "kits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "kit_items" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "kit_id" UUID NOT NULL,
    "item_model_id" UUID,
    "software_license_id" UUID,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "desk_bound" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "kit_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assets" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "tag" VARCHAR(20) NOT NULL,
    "serial" VARCHAR(80),
    "item_model_id" UUID NOT NULL,
    "status" "asset_status" NOT NULL DEFAULT 'IN_STOCK',
    "condition" "asset_condition" NOT NULL DEFAULT 'NEW',
    "location_id" UUID,
    "current_holder_id" UUID,
    "is_loan_pool" BOOLEAN NOT NULL DEFAULT false,
    "loss_review_pending" BOOLEAN NOT NULL DEFAULT false,
    "disposal_pending" BOOLEAN NOT NULL DEFAULT false,
    "pending_disposal_id" UUID,
    "purchase_date" DATE,
    "purchase_cost" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "tax_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "currency" CHAR(3) NOT NULL DEFAULT 'PKR',
    "vendor_id" UUID,
    "invoice_ref" VARCHAR(60),
    "warranty_end" DATE,
    "in_service_date" DATE,
    "salvage_value" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "useful_life_months_override" INTEGER,
    "purchase_order_line_id" UUID,
    "goods_receipt_line_id" UUID,
    "status_changed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "label_printed_at" TIMESTAMPTZ(6),
    "label_print_count" INTEGER NOT NULL DEFAULT 0,
    "notes" TEXT,
    "custom_fields" JSONB NOT NULL DEFAULT '{}',
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "assets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "asset_history" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "asset_id" UUID NOT NULL,
    "event_type" "asset_history_type" NOT NULL,
    "from_status" "asset_status",
    "to_status" "asset_status",
    "from_holder_id" UUID,
    "to_holder_id" UUID,
    "from_location_id" UUID,
    "to_location_id" UUID,
    "from_condition" "asset_condition",
    "to_condition" "asset_condition",
    "actor_id" UUID,
    "reason" VARCHAR(500),
    "ref_type" VARCHAR(40),
    "ref_id" UUID,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "asset_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "asset_audits" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "location_id" UUID NOT NULL,
    "status" "asset_audit_status" NOT NULL DEFAULT 'OPEN',
    "started_by_id" UUID NOT NULL,
    "started_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closed_by_id" UUID,
    "closed_at" TIMESTAMPTZ(6),
    "expected_count" INTEGER NOT NULL DEFAULT 0,
    "counted_count" INTEGER NOT NULL DEFAULT 0,
    "found_count" INTEGER NOT NULL DEFAULT 0,
    "accuracy_percent" DECIMAL(5,2),
    "note" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "asset_audits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "asset_audit_scans" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "asset_audit_id" UUID NOT NULL,
    "scanned_tag" VARCHAR(20) NOT NULL,
    "asset_id" UUID,
    "scanned_location_id" UUID,
    "result" "audit_scan_result" NOT NULL,
    "scanned_by_id" UUID NOT NULL,
    "scanned_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "client_scan_id" VARCHAR(64),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "asset_audit_scans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assignments" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "asset_id" UUID NOT NULL,
    "user_id" UUID,
    "location_id" UUID,
    "assigned_by_id" UUID NOT NULL,
    "assigned_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expected_return_at" DATE,
    "returned_at" TIMESTAMPTZ(6),
    "close_reason" "assignment_close_reason",
    "received_by_id" UUID,
    "condition_out" "asset_condition" NOT NULL,
    "condition_in" "asset_condition",
    "data_wipe_method" "data_wipe_method",
    "wiped_by_id" UUID,
    "wiped_at" TIMESTAMPTZ(6),
    "voided_at" TIMESTAMPTZ(6),
    "voided_by_id" UUID,
    "void_reason" VARCHAR(500),
    "opened_by_transfer_id" UUID,
    "closed_by_transfer_id" UUID,
    "acknowledged_at" TIMESTAMPTZ(6),
    "request_id" UUID,
    "loaner_for_ticket_id" UUID,
    "note" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "asset_transfers" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "asset_id" UUID NOT NULL,
    "kind" "transfer_kind" NOT NULL,
    "from_user_id" UUID,
    "to_user_id" UUID,
    "from_location_id" UUID,
    "to_location_id" UUID,
    "reason" VARCHAR(500) NOT NULL,
    "performed_by_id" UUID NOT NULL,
    "request_id" UUID,
    "bulk_batch_id" UUID,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "asset_transfers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "loans" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "asset_id" UUID NOT NULL,
    "borrower_id" UUID NOT NULL,
    "status" "loan_status" NOT NULL DEFAULT 'ACTIVE',
    "loaned_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "due_at" DATE,
    "extension_count" INTEGER NOT NULL DEFAULT 0,
    "extended_until" DATE,
    "returned_at" TIMESTAMPTZ(6),
    "condition_out" "asset_condition",
    "condition_in" "asset_condition",
    "data_wipe_method" "data_wipe_method",
    "wiped_by_id" UUID,
    "wiped_at" TIMESTAMPTZ(6),
    "lost_confirmed_by_id" UUID,
    "lost_confirmed_at" TIMESTAMPTZ(6),
    "issued_by_id" UUID NOT NULL,
    "received_by_id" UUID,
    "overdue_stage" INTEGER NOT NULL DEFAULT 0,
    "reservation_id" UUID,
    "request_id" UUID,
    "note" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "loans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "loan_reservations" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "item_model_id" UUID NOT NULL,
    "status" "reservation_status" NOT NULL DEFAULT 'WAITING',
    "queued_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "needed_from" DATE,
    "needed_until" DATE,
    "expires_at" TIMESTAMPTZ(6),
    "request_id" UUID,
    "note" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "loan_reservations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_locations" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "name" VARCHAR(100) NOT NULL,
    "kind" "stock_location_kind" NOT NULL,
    "location_id" UUID,
    "responsible_person_id" UUID,
    "responsible_name" VARCHAR(100),
    "archived_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_locations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_levels" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "item_model_id" UUID NOT NULL,
    "stock_location_id" UUID NOT NULL,
    "quantity" DECIMAL(12,3) NOT NULL DEFAULT 0,
    "reorder_point" DECIMAL(12,3),
    "low_stock_notified_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_levels_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_movements" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "item_model_id" UUID NOT NULL,
    "stock_location_id" UUID NOT NULL,
    "type" "stock_movement_type" NOT NULL,
    "quantity" DECIMAL(12,3) NOT NULL,
    "balance_after" DECIMAL(12,3) NOT NULL,
    "unit_cost" DECIMAL(14,2),
    "currency" CHAR(3) NOT NULL DEFAULT 'PKR',
    "reason_code" "adjustment_reason",
    "reference" VARCHAR(120),
    "counterpart_id" UUID,
    "reverses_movement_id" UUID,
    "goods_receipt_line_id" UUID,
    "stock_count_line_id" UUID,
    "stock_adjustment_id" UUID,
    "request_id" UUID,
    "approval_id" UUID,
    "performed_by_id" UUID NOT NULL,
    "recipient_user_id" UUID,
    "recipient_name" VARCHAR(100),
    "occurred_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "note" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_movements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_counts" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "stock_location_id" UUID NOT NULL,
    "period_month" DATE NOT NULL DEFAULT (date_trunc('month'::text, now()))::date,
    "status" "stock_count_status" NOT NULL DEFAULT 'OPEN',
    "counted_by_id" UUID NOT NULL,
    "started_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "submitted_at" TIMESTAMPTZ(6),
    "applied_at" TIMESTAMPTZ(6),
    "note" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_counts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_count_lines" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "stock_count_id" UUID NOT NULL,
    "item_model_id" UUID NOT NULL,
    "expected_qty" DECIMAL(12,3) NOT NULL,
    "counted_qty" DECIMAL(12,3),
    "variance" DECIMAL(12,3),
    "reason_code" "adjustment_reason",
    "note" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_count_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_adjustments" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "number" SERIAL NOT NULL,
    "stock_location_id" UUID NOT NULL,
    "item_model_id" UUID NOT NULL,
    "delta" DECIMAL(12,3) NOT NULL,
    "reason_code" "adjustment_reason" NOT NULL,
    "reverses_movement_id" UUID,
    "value_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "percent_of_level" DECIMAL(7,2) NOT NULL DEFAULT 0,
    "status" "stock_adjustment_status" NOT NULL DEFAULT 'PENDING_APPROVAL',
    "requested_by_id" UUID NOT NULL,
    "decided_by_id" UUID,
    "decided_at" TIMESTAMPTZ(6),
    "applied_at" TIMESTAMPTZ(6),
    "stock_count_line_id" UUID,
    "rejection_reason" TEXT,
    "note" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_adjustments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "software_licenses" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "name" VARCHAR(120) NOT NULL,
    "vendor_id" UUID,
    "category_id" UUID NOT NULL,
    "license_type" "license_type" NOT NULL DEFAULT 'PER_SEAT',
    "seats_bought" INTEGER NOT NULL,
    "seats_assigned" INTEGER NOT NULL DEFAULT 0,
    "cost_per_seat" DECIMAL(14,2) NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'PKR',
    "exchange_rate_to_pkr" DECIMAL(12,6) NOT NULL DEFAULT 1,
    "exchange_rate_date" DATE,
    "billing_cycle" "billing_cycle" NOT NULL DEFAULT 'MONTHLY',
    "start_date" DATE NOT NULL,
    "renewal_date" DATE,
    "auto_renew" BOOLEAN NOT NULL DEFAULT true,
    "status" "license_status" NOT NULL DEFAULT 'ACTIVE',
    "owner_id" UUID,
    "cost_department_id" UUID,
    "admin_account" VARCHAR(150),
    "notes" TEXT,
    "custom_fields" JSONB NOT NULL DEFAULT '{}',
    "version" INTEGER NOT NULL DEFAULT 1,
    "archived_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "software_licenses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "license_seats" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "license_id" UUID NOT NULL,
    "user_id" UUID,
    "department_id" UUID,
    "assigned_by_id" UUID NOT NULL,
    "assigned_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revoked_at" TIMESTAMPTZ(6),
    "revoked_by_id" UUID,
    "access_granted_at" TIMESTAMPTZ(6),
    "access_removed_at" TIMESTAMPTZ(6),
    "request_id" UUID,
    "last_used_at" TIMESTAMPTZ(6),
    "last_used_source" "seat_usage_source",
    "reclaim_notice_at" TIMESTAMPTZ(6),
    "reclaim_replied_at" TIMESTAMPTZ(6),
    "reclaim_reply" VARCHAR(300),
    "reclaim_task_at" TIMESTAMPTZ(6),
    "note" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "license_seats_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "license_renewals" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "license_id" UUID NOT NULL,
    "status" "renewal_status" NOT NULL DEFAULT 'PENDING_APPROVAL',
    "previous_renewal_date" DATE,
    "new_renewal_date" DATE NOT NULL,
    "seats_bought" INTEGER NOT NULL,
    "cost_per_seat" DECIMAL(14,2) NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'PKR',
    "exchange_rate_to_pkr" DECIMAL(12,6) NOT NULL DEFAULT 1,
    "exchange_rate_date" DATE NOT NULL,
    "annual_cost_pkr" DECIMAL(14,2) NOT NULL,
    "requires_approval" BOOLEAN NOT NULL DEFAULT false,
    "requested_by_id" UUID NOT NULL,
    "decided_by_id" UUID,
    "decided_at" TIMESTAMPTZ(6),
    "rejection_reason" TEXT,
    "applied_at" TIMESTAMPTZ(6),
    "auto_renewed" BOOLEAN NOT NULL DEFAULT false,
    "reviewed_at" TIMESTAMPTZ(6),
    "reviewed_by_id" UUID,
    "note" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "license_renewals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "request_types" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "code" VARCHAR(40) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "kind" "request_kind" NOT NULL,
    "approval_subject" "approval_subject" NOT NULL DEFAULT 'REQUEST',
    "form_schema" JSONB NOT NULL DEFAULT '[]',
    "requires_approval" BOOLEAN NOT NULL DEFAULT true,
    "approval_rule_id" UUID,
    "allow_urgent" BOOLEAN NOT NULL DEFAULT true,
    "description" TEXT,
    "archived_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "request_types_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "requests" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "number" SERIAL NOT NULL,
    "request_type_id" UUID NOT NULL,
    "kind" "request_kind" NOT NULL,
    "status" "request_status" NOT NULL DEFAULT 'DRAFT',
    "requester_id" UUID NOT NULL,
    "beneficiary_id" UUID,
    "created_by_id" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "urgent" BOOLEAN NOT NULL DEFAULT false,
    "urgent_reason" TEXT,
    "fulfilled_before_approval" BOOLEAN NOT NULL DEFAULT false,
    "asset_id" UUID,
    "employee_event_id" UUID,
    "estimated_value" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "currency" CHAR(3) NOT NULL DEFAULT 'PKR',
    "current_step" INTEGER NOT NULL DEFAULT 0,
    "form_data" JSONB NOT NULL DEFAULT '{}',
    "rejection_reason" TEXT,
    "submitted_at" TIMESTAMPTZ(6),
    "decided_at" TIMESTAMPTZ(6),
    "completed_at" TIMESTAMPTZ(6),
    "cancelled_at" TIMESTAMPTZ(6),
    "cancelled_by_id" UUID,
    "cancel_reason" VARCHAR(1000),
    "overridden_by_id" UUID,
    "override_reason" TEXT,
    "overridden_at" TIMESTAMPTZ(6),
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "request_lines" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "request_id" UUID NOT NULL,
    "item_model_id" UUID,
    "software_license_id" UUID,
    "asset_id" UUID,
    "quantity" DECIMAL(12,3) NOT NULL DEFAULT 1,
    "estimated_unit_cost" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "fulfilled_quantity" DECIMAL(12,3) NOT NULL DEFAULT 0,
    "return_status" "return_line_status",
    "note" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "request_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "comments" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "request_id" UUID,
    "ticket_id" UUID,
    "author_id" UUID NOT NULL,
    "body" VARCHAR(2000) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "comments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "approval_rules" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "name" VARCHAR(120) NOT NULL,
    "subject" "approval_subject" NOT NULL,
    "request_type_id" UUID,
    "category_id" UUID,
    "department_id" UUID,
    "min_amount" DECIMAL(14,2),
    "max_amount" DECIMAL(14,2),
    "is_additive" BOOLEAN NOT NULL DEFAULT false,
    "priority" INTEGER NOT NULL DEFAULT 100,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "archived_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "approval_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "approval_rule_steps" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "rule_id" UUID NOT NULL,
    "step_order" INTEGER NOT NULL,
    "approver_type" "approver_type" NOT NULL,
    "role_id" UUID,
    "user_id" UUID,
    "position_key" "position_key",
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "approval_rule_steps_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "approvals" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "subject_type" "approval_subject" NOT NULL,
    "subject_id" UUID NOT NULL,
    "step_order" INTEGER NOT NULL,
    "attempt" INTEGER NOT NULL DEFAULT 1,
    "rule_id" UUID,
    "approver_type" "approver_type" NOT NULL,
    "approver_id" UUID NOT NULL,
    "status" "approval_status" NOT NULL DEFAULT 'PENDING',
    "decided_by_id" UUID,
    "delegation_id" UUID,
    "comment" TEXT,
    "skip_reason" VARCHAR(60),
    "escalated_from_id" UUID,
    "amount_snapshot" DECIMAL(14,2),
    "activated_at" TIMESTAMPTZ(6),
    "reminded_at" TIMESTAMPTZ(6),
    "escalated_at" TIMESTAMPTZ(6),
    "decided_at" TIMESTAMPTZ(6),
    "is_executive_decision" BOOLEAN NOT NULL DEFAULT false,
    "is_override" BOOLEAN NOT NULL DEFAULT false,
    "overridden_by_id" UUID,
    "override_approval_id" UUID,
    "override_reason" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "approvals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "delegations" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "delegator_id" UUID NOT NULL,
    "delegate_id" UUID NOT NULL,
    "starts_at" TIMESTAMPTZ(6) NOT NULL,
    "ends_at" TIMESTAMPTZ(6) NOT NULL,
    "reason" VARCHAR(200),
    "revoked_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "delegations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "maintenance_tickets" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "number" SERIAL NOT NULL,
    "asset_id" UUID NOT NULL,
    "type" "ticket_type" NOT NULL DEFAULT 'CORRECTIVE',
    "status" "ticket_status" NOT NULL DEFAULT 'OPEN',
    "priority" "priority" NOT NULL DEFAULT 'MEDIUM',
    "title" VARCHAR(150) NOT NULL,
    "issue" TEXT NOT NULL,
    "reported_by_id" UUID NOT NULL,
    "assignee_id" UUID,
    "vendor_id" UUID,
    "warranty_claim" BOOLEAN NOT NULL DEFAULT false,
    "warranty_claim_ref" VARCHAR(80),
    "diagnosis" TEXT,
    "resolution" TEXT,
    "parts_cost" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "labour_cost" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "currency" CHAR(3) NOT NULL DEFAULT 'PKR',
    "downtime_hours" DECIMAL(8,2),
    "loaner_asset_id" UUID,
    "asset_status_before" "asset_status" NOT NULL,
    "recommend_retire" BOOLEAN NOT NULL DEFAULT false,
    "retire_declined_at" TIMESTAMPTZ(6),
    "retire_declined_by_id" UUID,
    "retire_declined_reason" VARCHAR(500),
    "schedule_id" UUID,
    "request_id" UUID,
    "opened_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolved_at" TIMESTAMPTZ(6),
    "closed_at" TIMESTAMPTZ(6),
    "cancel_reason" VARCHAR(500),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "maintenance_tickets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "maintenance_schedules" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "asset_id" UUID,
    "category_id" UUID,
    "title" VARCHAR(150) NOT NULL,
    "checklist" TEXT,
    "interval_days" INTEGER NOT NULL,
    "next_due_date" DATE NOT NULL,
    "last_run_date" DATE,
    "lead_days" INTEGER NOT NULL DEFAULT 3,
    "priority" "priority" NOT NULL DEFAULT 'LOW',
    "assignee_id" UUID,
    "vendor_id" UUID,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "maintenance_schedules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_requests" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "number" SERIAL NOT NULL,
    "status" "purchase_request_status" NOT NULL DEFAULT 'DRAFT',
    "requester_id" UUID NOT NULL,
    "department_id" UUID NOT NULL,
    "vendor_id" UUID,
    "justification" TEXT NOT NULL,
    "subtotal_estimate" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "tax_estimate" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "total_estimate" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "selected_quote_id" UUID,
    "quote_exception_reason" VARCHAR(500),
    "currency" CHAR(3) NOT NULL DEFAULT 'PKR',
    "is_it_or_software" BOOLEAN NOT NULL DEFAULT false,
    "source_stock_level_id" UUID,
    "request_id" UUID,
    "submitted_at" TIMESTAMPTZ(6),
    "decided_at" TIMESTAMPTZ(6),
    "rejection_reason" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "purchase_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_request_lines" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "purchase_request_id" UUID NOT NULL,
    "item_model_id" UUID,
    "software_license_id" UUID,
    "description" VARCHAR(200) NOT NULL,
    "quantity" DECIMAL(12,3) NOT NULL,
    "estimated_unit_cost" DECIMAL(14,2) NOT NULL,
    "tax_rate" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "purchase_request_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_quotes" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "purchase_request_id" UUID NOT NULL,
    "vendor_id" UUID NOT NULL,
    "quote_ref" VARCHAR(60) NOT NULL,
    "quote_date" DATE NOT NULL,
    "valid_until" DATE,
    "amount" DECIMAL(14,2) NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'PKR',
    "attachment_id" UUID,
    "is_selected" BOOLEAN NOT NULL DEFAULT false,
    "note" VARCHAR(500),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "purchase_quotes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_orders" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "number" SERIAL NOT NULL,
    "purchase_request_id" UUID NOT NULL,
    "vendor_id" UUID NOT NULL,
    "status" "purchase_order_status" NOT NULL DEFAULT 'DRAFT',
    "issued_by_id" UUID,
    "issued_at" TIMESTAMPTZ(6),
    "expected_delivery" DATE,
    "subtotal" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "tax_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "total" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "withholding_tax_rate" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "withholding_tax_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "net_payable" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "currency" CHAR(3) NOT NULL DEFAULT 'PKR',
    "payment_terms" VARCHAR(100),
    "closed_short_at" TIMESTAMPTZ(6),
    "closed_short_by_id" UUID,
    "closed_short_reason" VARCHAR(1000),
    "closed_short_value" DECIMAL(14,2),
    "version" INTEGER NOT NULL DEFAULT 1,
    "notes" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "purchase_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_order_lines" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "purchase_order_id" UUID NOT NULL,
    "purchase_request_line_id" UUID NOT NULL,
    "item_model_id" UUID,
    "software_license_id" UUID,
    "description" VARCHAR(200) NOT NULL,
    "quantity_ordered" DECIMAL(12,3) NOT NULL,
    "quantity_received" DECIMAL(12,3) NOT NULL DEFAULT 0,
    "quantity_short_closed" DECIMAL(12,3) NOT NULL DEFAULT 0,
    "unit_price" DECIMAL(14,2) NOT NULL,
    "tax_rate" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "purchase_order_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "goods_receipts" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "number" SERIAL NOT NULL,
    "purchase_order_id" UUID NOT NULL,
    "received_by_id" UUID NOT NULL,
    "received_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "stock_location_id" UUID,
    "invoice_ref" VARCHAR(60),
    "invoice_date" DATE,
    "invoice_subtotal" DECIMAL(14,2),
    "invoice_tax_amount" DECIMAL(14,2),
    "withholding_tax_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "status" "goods_receipt_status" NOT NULL DEFAULT 'POSTED',
    "reversed_at" TIMESTAMPTZ(6),
    "reversed_by_id" UUID,
    "reversal_reason" VARCHAR(500),
    "flagged_for_review" BOOLEAN NOT NULL DEFAULT false,
    "note" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "goods_receipts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "goods_receipt_lines" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "goods_receipt_id" UUID NOT NULL,
    "purchase_order_line_id" UUID NOT NULL,
    "quantity_received" DECIMAL(12,3) NOT NULL,
    "quantity_rejected" DECIMAL(12,3) NOT NULL DEFAULT 0,
    "rejection_reason" VARCHAR(300),
    "unit_cost" DECIMAL(14,2) NOT NULL,
    "warranty_end" DATE,
    "serials" JSONB NOT NULL DEFAULT '[]',
    "location_id" UUID,
    "note" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "goods_receipt_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vendor_returns" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "number" SERIAL NOT NULL,
    "goods_receipt_line_id" UUID NOT NULL,
    "vendor_id" UUID NOT NULL,
    "quantity" DECIMAL(12,3) NOT NULL,
    "reason" VARCHAR(300) NOT NULL,
    "status" "vendor_return_status" NOT NULL DEFAULT 'OPEN',
    "debit_note_ref" VARCHAR(60),
    "credit_amount" DECIMAL(14,2),
    "debit_note_attachment_id" UUID,
    "created_by_id" UUID NOT NULL,
    "sent_at" TIMESTAMPTZ(6),
    "credited_at" TIMESTAMPTZ(6),
    "note" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "vendor_returns_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "disposals" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "asset_id" UUID NOT NULL,
    "status" "disposal_status" NOT NULL DEFAULT 'PROPOSED',
    "method" "disposal_method" NOT NULL,
    "reason" TEXT NOT NULL,
    "proposed_by_id" UUID NOT NULL,
    "approved_by_id" UUID,
    "police_report_ref" VARCHAR(60),
    "approved_at" TIMESTAMPTZ(6),
    "rejection_reason" TEXT,
    "data_wipe_method" "data_wipe_method" NOT NULL DEFAULT 'NOT_APPLICABLE',
    "wipe_done_by_id" UUID,
    "wipe_done_at" TIMESTAMPTZ(6),
    "counterparty" VARCHAR(150),
    "proceeds" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "currency" CHAR(3) NOT NULL DEFAULT 'PKR',
    "book_value_at_disposal" DECIMAL(14,2),
    "certificate_attachment_id" UUID,
    "completed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "disposals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_events" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "type" "employee_event_type" NOT NULL,
    "status" "employee_event_status" NOT NULL DEFAULT 'PLANNED',
    "user_id" UUID NOT NULL,
    "effective_date" DATE NOT NULL,
    "created_by_id" UUID,
    "from_department_id" UUID,
    "to_department_id" UUID,
    "from_manager_id" UUID,
    "to_manager_id" UUID,
    "from_floor_location_id" UUID,
    "to_floor_location_id" UUID,
    "to_desk_location_id" UUID,
    "kit_id" UUID,
    "it_signed_by_id" UUID,
    "it_signed_at" TIMESTAMPTZ(6),
    "admin_signed_by_id" UUID,
    "admin_signed_at" TIMESTAMPTZ(6),
    "applied_at" TIMESTAMPTZ(6),
    "completed_at" TIMESTAMPTZ(6),
    "note" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "employee_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "clearance_lines" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "employee_event_id" UUID NOT NULL,
    "kind" "clearance_line_kind" NOT NULL,
    "asset_id" UUID,
    "license_seat_id" UUID,
    "loan_id" UUID,
    "status" "return_line_status" NOT NULL DEFAULT 'OPEN',
    "closed_by_id" UUID,
    "closed_at" TIMESTAMPTZ(6),
    "note" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "clearance_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "leaver_reassignments" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "employee_event_id" UUID NOT NULL,
    "kind" "reassignment_kind" NOT NULL,
    "entity_type" VARCHAR(40) NOT NULL,
    "entity_id" UUID NOT NULL,
    "from_user_id" UUID NOT NULL,
    "to_user_id" UUID,
    "status" "reassignment_status" NOT NULL DEFAULT 'OPEN',
    "done_by_id" UUID,
    "done_at" TIMESTAMPTZ(6),
    "note" VARCHAR(500),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "leaver_reassignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attachments" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "owner_type" VARCHAR(40) NOT NULL,
    "kind" "attachment_kind" NOT NULL DEFAULT 'OTHER',
    "owner_id" UUID NOT NULL,
    "file_name" VARCHAR(255) NOT NULL,
    "mime_type" VARCHAR(100) NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "storage_key" VARCHAR(120) NOT NULL,
    "sha256" CHAR(64) NOT NULL,
    "uploaded_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "attachments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "type" "notification_type" NOT NULL,
    "title" VARCHAR(150) NOT NULL,
    "message" VARCHAR(500) NOT NULL,
    "link" VARCHAR(255),
    "entity_type" VARCHAR(40),
    "entity_id" UUID,
    "dedupe_key" VARCHAR(160) NOT NULL,
    "seen_at" TIMESTAMPTZ(6),
    "read_at" TIMESTAMPTZ(6),
    "dismissed_at" TIMESTAMPTZ(6),
    "emailed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "sequence" BIGINT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL,
    "actor_type" "audit_actor_type" NOT NULL DEFAULT 'USER',
    "actor_id" UUID,
    "actor_name" VARCHAR(120) NOT NULL,
    "job_name" VARCHAR(60),
    "on_behalf_of_id" UUID,
    "session_id" VARCHAR(64),
    "correlation_id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "action" VARCHAR(60) NOT NULL,
    "outcome" "audit_outcome" NOT NULL DEFAULT 'SUCCESS',
    "entity_type" VARCHAR(40) NOT NULL,
    "entity_id" UUID,
    "reason" TEXT,
    "before" JSONB,
    "after" JSONB,
    "ip" INET,
    "user_agent" VARCHAR(255),
    "request_id" VARCHAR(64),
    "prev_hash" CHAR(64) NOT NULL,
    "row_hash" CHAR(64) NOT NULL,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pending_admin_changes" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "target_user_id" UUID NOT NULL,
    "change_type" "pending_change_type" NOT NULL DEFAULT 'ROLE',
    "role_code" VARCHAR(40),
    "change" VARCHAR(20),
    "payload" JSONB,
    "reason" TEXT NOT NULL,
    "requested_by_id" UUID NOT NULL,
    "status" "pending_change_status" NOT NULL DEFAULT 'PENDING',
    "decided_by_id" UUID,
    "decided_at" TIMESTAMPTZ(6),
    "expires_at" TIMESTAMPTZ(6) NOT NULL DEFAULT (now() + '48:00:00'::interval),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pending_admin_changes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "job_runs" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "job_name" VARCHAR(60) NOT NULL,
    "started_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMPTZ(6),
    "status" "job_run_status" NOT NULL DEFAULT 'RUNNING',
    "items_processed" INTEGER NOT NULL DEFAULT 0,
    "items_created" INTEGER NOT NULL DEFAULT 0,
    "items_skipped" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,
    "triggered_by" "job_trigger" NOT NULL DEFAULT 'SCHEDULE',
    "triggered_by_id" UUID,
    "as_of" DATE,
    "details" JSONB,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "job_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "settings" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "key" VARCHAR(80) NOT NULL,
    "category_id" UUID,
    "value" JSONB NOT NULL,
    "value_type" VARCHAR(20) NOT NULL,
    "group" VARCHAR(40) NOT NULL,
    "description" VARCHAR(250),
    "updated_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tag_sequences" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "prefix" VARCHAR(6) NOT NULL,
    "next_value" BIGINT NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tag_sequences_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "import_batches" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "entity" "import_kind" NOT NULL,
    "dry_run" BOOLEAN NOT NULL DEFAULT true,
    "source_batch_id" UUID,
    "status" "import_status" NOT NULL DEFAULT 'VALIDATED',
    "file_name" VARCHAR(255) NOT NULL,
    "file_hash" CHAR(64) NOT NULL,
    "attachment_id" UUID,
    "credentials_file_key" VARCHAR(120),
    "total_rows" INTEGER NOT NULL DEFAULT 0,
    "to_create" INTEGER NOT NULL DEFAULT 0,
    "to_update" INTEGER NOT NULL DEFAULT 0,
    "rejected" INTEGER NOT NULL DEFAULT 0,
    "uploaded_by_id" UUID NOT NULL,
    "applied_by_id" UUID,
    "applied_at" TIMESTAMPTZ(6),
    "correlation_id" UUID,
    "note" VARCHAR(500),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "import_batches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "import_row_errors" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "import_batch_id" UUID NOT NULL,
    "row_number" INTEGER NOT NULL,
    "column" VARCHAR(60),
    "code" VARCHAR(40) NOT NULL,
    "message" VARCHAR(300) NOT NULL,
    "value" VARCHAR(200),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "import_row_errors_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "year_end_snapshots" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "fiscal_year_start" DATE NOT NULL,
    "fiscal_year_end" DATE NOT NULL,
    "generated_by_id" UUID NOT NULL,
    "asset_count" INTEGER NOT NULL DEFAULT 0,
    "total_cost" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "total_book_value" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "depreciation_for_year" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "purchase_spend" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "license_spend" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "payload" JSONB NOT NULL DEFAULT '{}',
    "sha256" CHAR(64) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "year_end_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "uq_users_employee_code" ON "users"("employee_code");

-- CreateIndex
CREATE UNIQUE INDEX "uq_users_email" ON "users"("email");

-- CreateIndex
CREATE INDEX "ix_users_department_id" ON "users"("department_id");

-- CreateIndex
CREATE INDEX "ix_users_manager_id" ON "users"("manager_id");

-- CreateIndex
CREATE INDEX "ix_users_status" ON "users"("status");

-- CreateIndex
CREATE INDEX "ix_users_employment_type_contract_ends_at" ON "users"("employment_type", "contract_ends_at");

-- CreateIndex
CREATE INDEX "ix_users_desk_location_id" ON "users"("desk_location_id");

-- CreateIndex
CREATE INDEX "ix_users_floor_location_id" ON "users"("floor_location_id");

-- CreateIndex
CREATE INDEX "ix_users_temp_password_issued_by_id" ON "users"("temp_password_issued_by_id");

-- CreateIndex
CREATE INDEX "ix_users_unlocked_by_id" ON "users"("unlocked_by_id");

-- CreateIndex
CREATE UNIQUE INDEX "uq_permissions_code" ON "permissions"("code");

-- CreateIndex
CREATE INDEX "ix_role_permissions_permission_id" ON "role_permissions"("permission_id");

-- CreateIndex
CREATE INDEX "ix_user_roles_assigned_by_id" ON "user_roles"("assigned_by_id");

-- CreateIndex
CREATE INDEX "ix_user_roles_role_id" ON "user_roles"("role_id");

-- CreateIndex
CREATE UNIQUE INDEX "uq_refresh_tokens_token_hash" ON "refresh_tokens"("token_hash");

-- CreateIndex
CREATE INDEX "ix_refresh_tokens_user_id" ON "refresh_tokens"("user_id");

-- CreateIndex
CREATE INDEX "ix_refresh_tokens_family_id" ON "refresh_tokens"("family_id");

-- CreateIndex
CREATE INDEX "ix_refresh_tokens_replaced_by_id" ON "refresh_tokens"("replaced_by_id");

-- CreateIndex
CREATE INDEX "ix_refresh_tokens_revoked_by_id" ON "refresh_tokens"("revoked_by_id");

-- CreateIndex
CREATE UNIQUE INDEX "uq_password_reset_tokens_token_hash" ON "password_reset_tokens"("token_hash");

-- CreateIndex
CREATE INDEX "ix_password_reset_tokens_issued_by_id" ON "password_reset_tokens"("issued_by_id");

-- CreateIndex
CREATE INDEX "ix_password_reset_tokens_user_id" ON "password_reset_tokens"("user_id");

-- CreateIndex
CREATE INDEX "ix_departments_default_kit_id" ON "departments"("default_kit_id");

-- CreateIndex
CREATE INDEX "ix_departments_head_id" ON "departments"("head_id");

-- CreateIndex
CREATE INDEX "ix_departments_parent_id" ON "departments"("parent_id");

-- CreateIndex
CREATE INDEX "ix_locations_parent_id" ON "locations"("parent_id");

-- CreateIndex
CREATE INDEX "ix_categories_managed_by_role_id" ON "categories"("managed_by_role_id");

-- CreateIndex
CREATE INDEX "ix_categories_parent_id" ON "categories"("parent_id");

-- CreateIndex
CREATE INDEX "ix_custom_field_definitions_category_id" ON "custom_field_definitions"("category_id");

-- CreateIndex
CREATE INDEX "ix_item_models_category_id" ON "item_models"("category_id");

-- CreateIndex
CREATE INDEX "ix_item_models_preferred_vendor_id" ON "item_models"("preferred_vendor_id");

-- CreateIndex
CREATE INDEX "ix_kits_base_kit_id" ON "kits"("base_kit_id");

-- CreateIndex
CREATE INDEX "ix_kits_department_id" ON "kits"("department_id");

-- CreateIndex
CREATE INDEX "ix_kits_role_id" ON "kits"("role_id");

-- CreateIndex
CREATE INDEX "ix_kit_items_item_model_id" ON "kit_items"("item_model_id");

-- CreateIndex
CREATE INDEX "ix_kit_items_kit_id" ON "kit_items"("kit_id");

-- CreateIndex
CREATE INDEX "ix_kit_items_software_license_id" ON "kit_items"("software_license_id");

-- CreateIndex
CREATE UNIQUE INDEX "uq_assets_tag" ON "assets"("tag");

-- CreateIndex
CREATE INDEX "ix_assets_status_item_model_id" ON "assets"("status", "item_model_id");

-- CreateIndex
CREATE INDEX "ix_assets_location_id_status" ON "assets"("location_id", "status");

-- CreateIndex
CREATE INDEX "ix_assets_item_model_id" ON "assets"("item_model_id");

-- CreateIndex
CREATE INDEX "ix_assets_goods_receipt_line_id" ON "assets"("goods_receipt_line_id");

-- CreateIndex
CREATE INDEX "ix_assets_pending_disposal_id" ON "assets"("pending_disposal_id");

-- CreateIndex
CREATE INDEX "ix_assets_purchase_order_line_id" ON "assets"("purchase_order_line_id");

-- CreateIndex
CREATE INDEX "ix_assets_vendor_id" ON "assets"("vendor_id");

-- CreateIndex
CREATE INDEX "ix_asset_history_asset_id_occurred_at" ON "asset_history"("asset_id", "occurred_at" DESC);

-- CreateIndex
CREATE INDEX "ix_asset_history_actor_id" ON "asset_history"("actor_id");

-- CreateIndex
CREATE INDEX "ix_asset_history_from_holder_id" ON "asset_history"("from_holder_id");

-- CreateIndex
CREATE INDEX "ix_asset_history_from_location_id" ON "asset_history"("from_location_id");

-- CreateIndex
CREATE INDEX "ix_asset_history_to_holder_id" ON "asset_history"("to_holder_id");

-- CreateIndex
CREATE INDEX "ix_asset_history_to_location_id" ON "asset_history"("to_location_id");

-- CreateIndex
CREATE INDEX "ix_asset_audits_closed_by_id" ON "asset_audits"("closed_by_id");

-- CreateIndex
CREATE INDEX "ix_asset_audits_location_id" ON "asset_audits"("location_id");

-- CreateIndex
CREATE INDEX "ix_asset_audits_started_by_id" ON "asset_audits"("started_by_id");

-- CreateIndex
CREATE INDEX "ix_asset_audit_scans_asset_audit_id_result" ON "asset_audit_scans"("asset_audit_id", "result");

-- CreateIndex
CREATE INDEX "ix_asset_audit_scans_asset_id" ON "asset_audit_scans"("asset_id");

-- CreateIndex
CREATE INDEX "ix_asset_audit_scans_scanned_by_id" ON "asset_audit_scans"("scanned_by_id");

-- CreateIndex
CREATE INDEX "ix_asset_audit_scans_scanned_location_id" ON "asset_audit_scans"("scanned_location_id");

-- CreateIndex
CREATE UNIQUE INDEX "uq_asset_audit_scans_asset_audit_id_scanned_tag" ON "asset_audit_scans"("asset_audit_id", "scanned_tag");

-- CreateIndex
CREATE INDEX "ix_assignments_asset_id_assigned_at" ON "assignments"("asset_id", "assigned_at" DESC);

-- CreateIndex
CREATE INDEX "ix_assignments_assigned_by_id" ON "assignments"("assigned_by_id");

-- CreateIndex
CREATE INDEX "ix_assignments_closed_by_transfer_id" ON "assignments"("closed_by_transfer_id");

-- CreateIndex
CREATE INDEX "ix_assignments_loaner_for_ticket_id" ON "assignments"("loaner_for_ticket_id");

-- CreateIndex
CREATE INDEX "ix_assignments_location_id" ON "assignments"("location_id");

-- CreateIndex
CREATE INDEX "ix_assignments_opened_by_transfer_id" ON "assignments"("opened_by_transfer_id");

-- CreateIndex
CREATE INDEX "ix_assignments_received_by_id" ON "assignments"("received_by_id");

-- CreateIndex
CREATE INDEX "ix_assignments_request_id" ON "assignments"("request_id");

-- CreateIndex
CREATE INDEX "ix_assignments_voided_by_id" ON "assignments"("voided_by_id");

-- CreateIndex
CREATE INDEX "ix_assignments_wiped_by_id" ON "assignments"("wiped_by_id");

-- CreateIndex
CREATE INDEX "ix_asset_transfers_asset_id_occurred_at" ON "asset_transfers"("asset_id", "occurred_at" DESC);

-- CreateIndex
CREATE INDEX "ix_asset_transfers_bulk_batch_id" ON "asset_transfers"("bulk_batch_id");

-- CreateIndex
CREATE INDEX "ix_asset_transfers_from_location_id" ON "asset_transfers"("from_location_id");

-- CreateIndex
CREATE INDEX "ix_asset_transfers_from_user_id" ON "asset_transfers"("from_user_id");

-- CreateIndex
CREATE INDEX "ix_asset_transfers_performed_by_id" ON "asset_transfers"("performed_by_id");

-- CreateIndex
CREATE INDEX "ix_asset_transfers_request_id" ON "asset_transfers"("request_id");

-- CreateIndex
CREATE INDEX "ix_asset_transfers_to_location_id" ON "asset_transfers"("to_location_id");

-- CreateIndex
CREATE INDEX "ix_asset_transfers_to_user_id" ON "asset_transfers"("to_user_id");

-- CreateIndex
CREATE INDEX "ix_loans_borrower_id_status" ON "loans"("borrower_id", "status");

-- CreateIndex
CREATE INDEX "ix_loans_asset_id" ON "loans"("asset_id");

-- CreateIndex
CREATE INDEX "ix_loans_issued_by_id" ON "loans"("issued_by_id");

-- CreateIndex
CREATE INDEX "ix_loans_lost_confirmed_by_id" ON "loans"("lost_confirmed_by_id");

-- CreateIndex
CREATE INDEX "ix_loans_received_by_id" ON "loans"("received_by_id");

-- CreateIndex
CREATE INDEX "ix_loans_request_id" ON "loans"("request_id");

-- CreateIndex
CREATE INDEX "ix_loans_reservation_id" ON "loans"("reservation_id");

-- CreateIndex
CREATE INDEX "ix_loans_wiped_by_id" ON "loans"("wiped_by_id");

-- CreateIndex
CREATE INDEX "ix_loan_reservations_item_model_id" ON "loan_reservations"("item_model_id");

-- CreateIndex
CREATE INDEX "ix_loan_reservations_request_id" ON "loan_reservations"("request_id");

-- CreateIndex
CREATE INDEX "ix_loan_reservations_user_id" ON "loan_reservations"("user_id");

-- CreateIndex
CREATE INDEX "ix_stock_locations_location_id" ON "stock_locations"("location_id");

-- CreateIndex
CREATE INDEX "ix_stock_locations_responsible_person_id" ON "stock_locations"("responsible_person_id");

-- CreateIndex
CREATE INDEX "ix_stock_levels_stock_location_id" ON "stock_levels"("stock_location_id");

-- CreateIndex
CREATE UNIQUE INDEX "uq_stock_levels_item_model_id_stock_location_id" ON "stock_levels"("item_model_id", "stock_location_id");

-- CreateIndex
CREATE INDEX "ix_stock_movements_item_model_id_stock_location_id_occurred_at" ON "stock_movements"("item_model_id", "stock_location_id", "occurred_at" DESC);

-- CreateIndex
CREATE INDEX "ix_stock_movements_goods_receipt_line_id" ON "stock_movements"("goods_receipt_line_id");

-- CreateIndex
CREATE INDEX "ix_stock_movements_request_id" ON "stock_movements"("request_id");

-- CreateIndex
CREATE INDEX "ix_stock_movements_approval_id" ON "stock_movements"("approval_id");

-- CreateIndex
CREATE INDEX "ix_stock_movements_counterpart_id" ON "stock_movements"("counterpart_id");

-- CreateIndex
CREATE INDEX "ix_stock_movements_performed_by_id" ON "stock_movements"("performed_by_id");

-- CreateIndex
CREATE INDEX "ix_stock_movements_recipient_user_id" ON "stock_movements"("recipient_user_id");

-- CreateIndex
CREATE INDEX "ix_stock_movements_reverses_movement_id" ON "stock_movements"("reverses_movement_id");

-- CreateIndex
CREATE INDEX "ix_stock_movements_stock_adjustment_id" ON "stock_movements"("stock_adjustment_id");

-- CreateIndex
CREATE INDEX "ix_stock_movements_stock_count_line_id" ON "stock_movements"("stock_count_line_id");

-- CreateIndex
CREATE INDEX "ix_stock_movements_stock_location_id" ON "stock_movements"("stock_location_id");

-- CreateIndex
CREATE INDEX "ix_stock_counts_counted_by_id" ON "stock_counts"("counted_by_id");

-- CreateIndex
CREATE INDEX "ix_stock_counts_stock_location_id" ON "stock_counts"("stock_location_id");

-- CreateIndex
CREATE INDEX "ix_stock_count_lines_item_model_id" ON "stock_count_lines"("item_model_id");

-- CreateIndex
CREATE UNIQUE INDEX "uq_stock_count_lines_stock_count_id_item_model_id" ON "stock_count_lines"("stock_count_id", "item_model_id");

-- CreateIndex
CREATE UNIQUE INDEX "uq_stock_adjustments_number" ON "stock_adjustments"("number");

-- CreateIndex
CREATE INDEX "ix_stock_adjustments_decided_by_id" ON "stock_adjustments"("decided_by_id");

-- CreateIndex
CREATE INDEX "ix_stock_adjustments_item_model_id" ON "stock_adjustments"("item_model_id");

-- CreateIndex
CREATE INDEX "ix_stock_adjustments_requested_by_id" ON "stock_adjustments"("requested_by_id");

-- CreateIndex
CREATE INDEX "ix_stock_adjustments_reverses_movement_id" ON "stock_adjustments"("reverses_movement_id");

-- CreateIndex
CREATE INDEX "ix_stock_adjustments_stock_count_line_id" ON "stock_adjustments"("stock_count_line_id");

-- CreateIndex
CREATE INDEX "ix_stock_adjustments_stock_location_id" ON "stock_adjustments"("stock_location_id");

-- CreateIndex
CREATE INDEX "ix_software_licenses_category_id" ON "software_licenses"("category_id");

-- CreateIndex
CREATE INDEX "ix_software_licenses_cost_department_id" ON "software_licenses"("cost_department_id");

-- CreateIndex
CREATE INDEX "ix_software_licenses_owner_id" ON "software_licenses"("owner_id");

-- CreateIndex
CREATE INDEX "ix_software_licenses_vendor_id" ON "software_licenses"("vendor_id");

-- CreateIndex
CREATE INDEX "ix_license_seats_assigned_by_id" ON "license_seats"("assigned_by_id");

-- CreateIndex
CREATE INDEX "ix_license_seats_department_id" ON "license_seats"("department_id");

-- CreateIndex
CREATE INDEX "ix_license_seats_request_id" ON "license_seats"("request_id");

-- CreateIndex
CREATE INDEX "ix_license_seats_revoked_by_id" ON "license_seats"("revoked_by_id");

-- CreateIndex
CREATE INDEX "ix_license_renewals_license_id_created_at" ON "license_renewals"("license_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "ix_license_renewals_decided_by_id" ON "license_renewals"("decided_by_id");

-- CreateIndex
CREATE INDEX "ix_license_renewals_requested_by_id" ON "license_renewals"("requested_by_id");

-- CreateIndex
CREATE INDEX "ix_license_renewals_reviewed_by_id" ON "license_renewals"("reviewed_by_id");

-- CreateIndex
CREATE INDEX "ix_request_types_approval_rule_id" ON "request_types"("approval_rule_id");

-- CreateIndex
CREATE UNIQUE INDEX "uq_requests_number" ON "requests"("number");

-- CreateIndex
CREATE INDEX "ix_requests_requester_id_status_created_at" ON "requests"("requester_id", "status", "created_at" DESC);

-- CreateIndex
CREATE INDEX "ix_requests_status_urgent_created_at" ON "requests"("status", "urgent", "created_at");

-- CreateIndex
CREATE INDEX "ix_requests_employee_event_id" ON "requests"("employee_event_id");

-- CreateIndex
CREATE INDEX "ix_requests_asset_id" ON "requests"("asset_id");

-- CreateIndex
CREATE INDEX "ix_requests_beneficiary_id" ON "requests"("beneficiary_id");

-- CreateIndex
CREATE INDEX "ix_requests_cancelled_by_id" ON "requests"("cancelled_by_id");

-- CreateIndex
CREATE INDEX "ix_requests_created_by_id" ON "requests"("created_by_id");

-- CreateIndex
CREATE INDEX "ix_requests_overridden_by_id" ON "requests"("overridden_by_id");

-- CreateIndex
CREATE INDEX "ix_requests_request_type_id" ON "requests"("request_type_id");

-- CreateIndex
CREATE INDEX "ix_request_lines_asset_id" ON "request_lines"("asset_id");

-- CreateIndex
CREATE INDEX "ix_request_lines_item_model_id" ON "request_lines"("item_model_id");

-- CreateIndex
CREATE INDEX "ix_request_lines_request_id" ON "request_lines"("request_id");

-- CreateIndex
CREATE INDEX "ix_request_lines_software_license_id" ON "request_lines"("software_license_id");

-- CreateIndex
CREATE INDEX "ix_comments_request_id_created_at" ON "comments"("request_id", "created_at");

-- CreateIndex
CREATE INDEX "ix_comments_ticket_id_created_at" ON "comments"("ticket_id", "created_at");

-- CreateIndex
CREATE INDEX "ix_comments_author_id" ON "comments"("author_id");

-- CreateIndex
CREATE INDEX "ix_approval_rules_category_id" ON "approval_rules"("category_id");

-- CreateIndex
CREATE INDEX "ix_approval_rules_department_id" ON "approval_rules"("department_id");

-- CreateIndex
CREATE INDEX "ix_approval_rules_request_type_id" ON "approval_rules"("request_type_id");

-- CreateIndex
CREATE INDEX "ix_approval_rule_steps_role_id" ON "approval_rule_steps"("role_id");

-- CreateIndex
CREATE INDEX "ix_approval_rule_steps_user_id" ON "approval_rule_steps"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "uq_approval_rule_steps_rule_id_step_order" ON "approval_rule_steps"("rule_id", "step_order");

-- CreateIndex
CREATE INDEX "ix_approvals_decided_by_id" ON "approvals"("decided_by_id");

-- CreateIndex
CREATE INDEX "ix_approvals_delegation_id" ON "approvals"("delegation_id");

-- CreateIndex
CREATE INDEX "ix_approvals_escalated_from_id" ON "approvals"("escalated_from_id");

-- CreateIndex
CREATE INDEX "ix_approvals_overridden_by_id" ON "approvals"("overridden_by_id");

-- CreateIndex
CREATE INDEX "ix_approvals_override_approval_id" ON "approvals"("override_approval_id");

-- CreateIndex
CREATE INDEX "ix_approvals_rule_id" ON "approvals"("rule_id");

-- CreateIndex
CREATE UNIQUE INDEX "uq_approvals_subject_type_subject_id_step_order_attempt" ON "approvals"("subject_type", "subject_id", "step_order", "attempt");

-- CreateIndex
CREATE INDEX "ix_delegations_delegator_id" ON "delegations"("delegator_id");

-- CreateIndex
CREATE UNIQUE INDEX "uq_maintenance_tickets_number" ON "maintenance_tickets"("number");

-- CreateIndex
CREATE INDEX "ix_maintenance_tickets_asset_id_opened_at" ON "maintenance_tickets"("asset_id", "opened_at" DESC);

-- CreateIndex
CREATE INDEX "ix_maintenance_tickets_status_priority" ON "maintenance_tickets"("status", "priority");

-- CreateIndex
CREATE INDEX "ix_maintenance_tickets_loaner_asset_id" ON "maintenance_tickets"("loaner_asset_id");

-- CreateIndex
CREATE INDEX "ix_maintenance_tickets_reported_by_id" ON "maintenance_tickets"("reported_by_id");

-- CreateIndex
CREATE INDEX "ix_maintenance_tickets_request_id" ON "maintenance_tickets"("request_id");

-- CreateIndex
CREATE INDEX "ix_maintenance_tickets_retire_declined_by_id" ON "maintenance_tickets"("retire_declined_by_id");

-- CreateIndex
CREATE INDEX "ix_maintenance_tickets_schedule_id" ON "maintenance_tickets"("schedule_id");

-- CreateIndex
CREATE INDEX "ix_maintenance_tickets_vendor_id" ON "maintenance_tickets"("vendor_id");

-- CreateIndex
CREATE INDEX "ix_maintenance_schedules_asset_id" ON "maintenance_schedules"("asset_id");

-- CreateIndex
CREATE INDEX "ix_maintenance_schedules_assignee_id" ON "maintenance_schedules"("assignee_id");

-- CreateIndex
CREATE INDEX "ix_maintenance_schedules_category_id" ON "maintenance_schedules"("category_id");

-- CreateIndex
CREATE INDEX "ix_maintenance_schedules_vendor_id" ON "maintenance_schedules"("vendor_id");

-- CreateIndex
CREATE UNIQUE INDEX "uq_purchase_requests_number" ON "purchase_requests"("number");

-- CreateIndex
CREATE INDEX "ix_purchase_requests_status_created_at" ON "purchase_requests"("status", "created_at" DESC);

-- CreateIndex
CREATE INDEX "ix_purchase_requests_requester_id" ON "purchase_requests"("requester_id");

-- CreateIndex
CREATE INDEX "ix_purchase_requests_department_id" ON "purchase_requests"("department_id");

-- CreateIndex
CREATE INDEX "ix_purchase_requests_request_id" ON "purchase_requests"("request_id");

-- CreateIndex
CREATE INDEX "ix_purchase_requests_selected_quote_id" ON "purchase_requests"("selected_quote_id");

-- CreateIndex
CREATE INDEX "ix_purchase_requests_source_stock_level_id" ON "purchase_requests"("source_stock_level_id");

-- CreateIndex
CREATE INDEX "ix_purchase_requests_vendor_id" ON "purchase_requests"("vendor_id");

-- CreateIndex
CREATE INDEX "ix_purchase_request_lines_item_model_id" ON "purchase_request_lines"("item_model_id");

-- CreateIndex
CREATE INDEX "ix_purchase_request_lines_purchase_request_id" ON "purchase_request_lines"("purchase_request_id");

-- CreateIndex
CREATE INDEX "ix_purchase_request_lines_software_license_id" ON "purchase_request_lines"("software_license_id");

-- CreateIndex
CREATE INDEX "ix_purchase_quotes_purchase_request_id" ON "purchase_quotes"("purchase_request_id");

-- CreateIndex
CREATE INDEX "ix_purchase_quotes_attachment_id" ON "purchase_quotes"("attachment_id");

-- CreateIndex
CREATE INDEX "ix_purchase_quotes_vendor_id" ON "purchase_quotes"("vendor_id");

-- CreateIndex
CREATE UNIQUE INDEX "uq_purchase_quotes_purchase_request_id_vendor_id_quote_ref" ON "purchase_quotes"("purchase_request_id", "vendor_id", "quote_ref");

-- CreateIndex
CREATE UNIQUE INDEX "uq_purchase_orders_number" ON "purchase_orders"("number");

-- CreateIndex
CREATE INDEX "ix_purchase_orders_closed_short_by_id" ON "purchase_orders"("closed_short_by_id");

-- CreateIndex
CREATE INDEX "ix_purchase_orders_issued_by_id" ON "purchase_orders"("issued_by_id");

-- CreateIndex
CREATE INDEX "ix_purchase_orders_purchase_request_id" ON "purchase_orders"("purchase_request_id");

-- CreateIndex
CREATE INDEX "ix_purchase_orders_vendor_id" ON "purchase_orders"("vendor_id");

-- CreateIndex
CREATE INDEX "ix_purchase_order_lines_purchase_request_line_id" ON "purchase_order_lines"("purchase_request_line_id");

-- CreateIndex
CREATE INDEX "ix_purchase_order_lines_purchase_order_id" ON "purchase_order_lines"("purchase_order_id");

-- CreateIndex
CREATE INDEX "ix_purchase_order_lines_item_model_id" ON "purchase_order_lines"("item_model_id");

-- CreateIndex
CREATE INDEX "ix_purchase_order_lines_software_license_id" ON "purchase_order_lines"("software_license_id");

-- CreateIndex
CREATE UNIQUE INDEX "uq_goods_receipts_number" ON "goods_receipts"("number");

-- CreateIndex
CREATE INDEX "ix_goods_receipts_purchase_order_id" ON "goods_receipts"("purchase_order_id");

-- CreateIndex
CREATE INDEX "ix_goods_receipts_received_by_id" ON "goods_receipts"("received_by_id");

-- CreateIndex
CREATE INDEX "ix_goods_receipts_reversed_by_id" ON "goods_receipts"("reversed_by_id");

-- CreateIndex
CREATE INDEX "ix_goods_receipts_stock_location_id" ON "goods_receipts"("stock_location_id");

-- CreateIndex
CREATE INDEX "ix_goods_receipt_lines_goods_receipt_id" ON "goods_receipt_lines"("goods_receipt_id");

-- CreateIndex
CREATE INDEX "ix_goods_receipt_lines_location_id" ON "goods_receipt_lines"("location_id");

-- CreateIndex
CREATE INDEX "ix_goods_receipt_lines_purchase_order_line_id" ON "goods_receipt_lines"("purchase_order_line_id");

-- CreateIndex
CREATE UNIQUE INDEX "uq_vendor_returns_number" ON "vendor_returns"("number");

-- CreateIndex
CREATE INDEX "ix_vendor_returns_goods_receipt_line_id" ON "vendor_returns"("goods_receipt_line_id");

-- CreateIndex
CREATE INDEX "ix_vendor_returns_created_by_id" ON "vendor_returns"("created_by_id");

-- CreateIndex
CREATE INDEX "ix_vendor_returns_debit_note_attachment_id" ON "vendor_returns"("debit_note_attachment_id");

-- CreateIndex
CREATE INDEX "ix_vendor_returns_vendor_id" ON "vendor_returns"("vendor_id");

-- CreateIndex
CREATE INDEX "ix_disposals_approved_by_id" ON "disposals"("approved_by_id");

-- CreateIndex
CREATE INDEX "ix_disposals_asset_id" ON "disposals"("asset_id");

-- CreateIndex
CREATE INDEX "ix_disposals_certificate_attachment_id" ON "disposals"("certificate_attachment_id");

-- CreateIndex
CREATE INDEX "ix_disposals_proposed_by_id" ON "disposals"("proposed_by_id");

-- CreateIndex
CREATE INDEX "ix_disposals_wipe_done_by_id" ON "disposals"("wipe_done_by_id");

-- CreateIndex
CREATE INDEX "ix_employee_events_admin_signed_by_id" ON "employee_events"("admin_signed_by_id");

-- CreateIndex
CREATE INDEX "ix_employee_events_created_by_id" ON "employee_events"("created_by_id");

-- CreateIndex
CREATE INDEX "ix_employee_events_from_department_id" ON "employee_events"("from_department_id");

-- CreateIndex
CREATE INDEX "ix_employee_events_from_floor_location_id" ON "employee_events"("from_floor_location_id");

-- CreateIndex
CREATE INDEX "ix_employee_events_from_manager_id" ON "employee_events"("from_manager_id");

-- CreateIndex
CREATE INDEX "ix_employee_events_it_signed_by_id" ON "employee_events"("it_signed_by_id");

-- CreateIndex
CREATE INDEX "ix_employee_events_kit_id" ON "employee_events"("kit_id");

-- CreateIndex
CREATE INDEX "ix_employee_events_to_department_id" ON "employee_events"("to_department_id");

-- CreateIndex
CREATE INDEX "ix_employee_events_to_desk_location_id" ON "employee_events"("to_desk_location_id");

-- CreateIndex
CREATE INDEX "ix_employee_events_to_floor_location_id" ON "employee_events"("to_floor_location_id");

-- CreateIndex
CREATE INDEX "ix_employee_events_to_manager_id" ON "employee_events"("to_manager_id");

-- CreateIndex
CREATE INDEX "ix_employee_events_user_id" ON "employee_events"("user_id");

-- CreateIndex
CREATE INDEX "ix_clearance_lines_employee_event_id_status" ON "clearance_lines"("employee_event_id", "status");

-- CreateIndex
CREATE INDEX "ix_clearance_lines_asset_id" ON "clearance_lines"("asset_id");

-- CreateIndex
CREATE INDEX "ix_clearance_lines_closed_by_id" ON "clearance_lines"("closed_by_id");

-- CreateIndex
CREATE INDEX "ix_clearance_lines_license_seat_id" ON "clearance_lines"("license_seat_id");

-- CreateIndex
CREATE INDEX "ix_clearance_lines_loan_id" ON "clearance_lines"("loan_id");

-- CreateIndex
CREATE INDEX "ix_leaver_reassignments_employee_event_id_status" ON "leaver_reassignments"("employee_event_id", "status");

-- CreateIndex
CREATE INDEX "ix_leaver_reassignments_done_by_id" ON "leaver_reassignments"("done_by_id");

-- CreateIndex
CREATE INDEX "ix_leaver_reassignments_from_user_id" ON "leaver_reassignments"("from_user_id");

-- CreateIndex
CREATE INDEX "ix_leaver_reassignments_to_user_id" ON "leaver_reassignments"("to_user_id");

-- CreateIndex
CREATE UNIQUE INDEX "uq_leaver_reassignments_item" ON "leaver_reassignments"("employee_event_id", "kind", "entity_type", "entity_id");

-- CreateIndex
CREATE UNIQUE INDEX "uq_attachments_storage_key" ON "attachments"("storage_key");

-- CreateIndex
CREATE INDEX "ix_attachments_owner_type_owner_id" ON "attachments"("owner_type", "owner_id");

-- CreateIndex
CREATE INDEX "ix_attachments_uploaded_by_id" ON "attachments"("uploaded_by_id");

-- CreateIndex
CREATE UNIQUE INDEX "uq_notifications_user_id_dedupe_key" ON "notifications"("user_id", "dedupe_key");

-- CreateIndex
CREATE UNIQUE INDEX "uq_audit_logs_sequence" ON "audit_logs"("sequence");

-- CreateIndex
CREATE INDEX "ix_audit_logs_actor_id_created_at" ON "audit_logs"("actor_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "ix_audit_logs_entity_type_entity_id_created_at" ON "audit_logs"("entity_type", "entity_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "ix_audit_logs_correlation_id" ON "audit_logs"("correlation_id");

-- CreateIndex
CREATE INDEX "ix_audit_logs_action_created_at" ON "audit_logs"("action", "created_at" DESC);

-- CreateIndex
CREATE INDEX "ix_audit_logs_on_behalf_of_id" ON "audit_logs"("on_behalf_of_id");

-- CreateIndex
CREATE INDEX "ix_pending_admin_changes_decided_by_id" ON "pending_admin_changes"("decided_by_id");

-- CreateIndex
CREATE INDEX "ix_pending_admin_changes_requested_by_id" ON "pending_admin_changes"("requested_by_id");

-- CreateIndex
CREATE INDEX "ix_pending_admin_changes_target_user_id" ON "pending_admin_changes"("target_user_id");

-- CreateIndex
CREATE INDEX "ix_job_runs_job_name_started_at" ON "job_runs"("job_name", "started_at" DESC);

-- CreateIndex
CREATE INDEX "ix_job_runs_triggered_by_id" ON "job_runs"("triggered_by_id");

-- CreateIndex
CREATE INDEX "ix_settings_category_id" ON "settings"("category_id");

-- CreateIndex
CREATE INDEX "ix_settings_updated_by_id" ON "settings"("updated_by_id");

-- CreateIndex
CREATE UNIQUE INDEX "uq_tag_sequences_prefix" ON "tag_sequences"("prefix");

-- CreateIndex
CREATE INDEX "ix_import_batches_entity_status_created_at" ON "import_batches"("entity", "status", "created_at" DESC);

-- CreateIndex
CREATE INDEX "ix_import_batches_file_hash" ON "import_batches"("file_hash");

-- CreateIndex
CREATE INDEX "ix_import_batches_applied_by_id" ON "import_batches"("applied_by_id");

-- CreateIndex
CREATE INDEX "ix_import_batches_attachment_id" ON "import_batches"("attachment_id");

-- CreateIndex
CREATE INDEX "ix_import_batches_source_batch_id" ON "import_batches"("source_batch_id");

-- CreateIndex
CREATE INDEX "ix_import_batches_uploaded_by_id" ON "import_batches"("uploaded_by_id");

-- CreateIndex
CREATE INDEX "ix_import_row_errors_import_batch_id_row_number" ON "import_row_errors"("import_batch_id", "row_number");

-- CreateIndex
CREATE INDEX "ix_year_end_snapshots_generated_by_id" ON "year_end_snapshots"("generated_by_id");

-- CreateIndex
CREATE UNIQUE INDEX "uq_year_end_snapshots_year" ON "year_end_snapshots"("fiscal_year_start");

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_manager_id_fkey" FOREIGN KEY ("manager_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_floor_location_id_fkey" FOREIGN KEY ("floor_location_id") REFERENCES "locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_desk_location_id_fkey" FOREIGN KEY ("desk_location_id") REFERENCES "locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_unlocked_by_id_fkey" FOREIGN KEY ("unlocked_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_temp_password_issued_by_id_fkey" FOREIGN KEY ("temp_password_issued_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_permission_id_fkey" FOREIGN KEY ("permission_id") REFERENCES "permissions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_assigned_by_id_fkey" FOREIGN KEY ("assigned_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refresh_tokens" ADD CONSTRAINT "refresh_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refresh_tokens" ADD CONSTRAINT "refresh_tokens_revoked_by_id_fkey" FOREIGN KEY ("revoked_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refresh_tokens" ADD CONSTRAINT "refresh_tokens_replaced_by_id_fkey" FOREIGN KEY ("replaced_by_id") REFERENCES "refresh_tokens"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "password_reset_tokens" ADD CONSTRAINT "password_reset_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "password_reset_tokens" ADD CONSTRAINT "password_reset_tokens_issued_by_id_fkey" FOREIGN KEY ("issued_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "departments" ADD CONSTRAINT "departments_head_id_fkey" FOREIGN KEY ("head_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "departments" ADD CONSTRAINT "departments_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "departments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "departments" ADD CONSTRAINT "departments_default_kit_id_fkey" FOREIGN KEY ("default_kit_id") REFERENCES "kits"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "locations" ADD CONSTRAINT "locations_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "categories" ADD CONSTRAINT "categories_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "categories" ADD CONSTRAINT "categories_managed_by_role_id_fkey" FOREIGN KEY ("managed_by_role_id") REFERENCES "roles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "custom_field_definitions" ADD CONSTRAINT "custom_field_definitions_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "item_models" ADD CONSTRAINT "item_models_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "item_models" ADD CONSTRAINT "item_models_preferred_vendor_id_fkey" FOREIGN KEY ("preferred_vendor_id") REFERENCES "vendors"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "kits" ADD CONSTRAINT "kits_base_kit_id_fkey" FOREIGN KEY ("base_kit_id") REFERENCES "kits"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "kits" ADD CONSTRAINT "kits_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "kits" ADD CONSTRAINT "kits_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "kit_items" ADD CONSTRAINT "kit_items_kit_id_fkey" FOREIGN KEY ("kit_id") REFERENCES "kits"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "kit_items" ADD CONSTRAINT "kit_items_item_model_id_fkey" FOREIGN KEY ("item_model_id") REFERENCES "item_models"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "kit_items" ADD CONSTRAINT "kit_items_software_license_id_fkey" FOREIGN KEY ("software_license_id") REFERENCES "software_licenses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets" ADD CONSTRAINT "assets_item_model_id_fkey" FOREIGN KEY ("item_model_id") REFERENCES "item_models"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets" ADD CONSTRAINT "assets_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets" ADD CONSTRAINT "assets_current_holder_id_fkey" FOREIGN KEY ("current_holder_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets" ADD CONSTRAINT "assets_pending_disposal_id_fkey" FOREIGN KEY ("pending_disposal_id") REFERENCES "disposals"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets" ADD CONSTRAINT "assets_vendor_id_fkey" FOREIGN KEY ("vendor_id") REFERENCES "vendors"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets" ADD CONSTRAINT "assets_purchase_order_line_id_fkey" FOREIGN KEY ("purchase_order_line_id") REFERENCES "purchase_order_lines"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets" ADD CONSTRAINT "assets_goods_receipt_line_id_fkey" FOREIGN KEY ("goods_receipt_line_id") REFERENCES "goods_receipt_lines"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asset_history" ADD CONSTRAINT "asset_history_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "assets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asset_history" ADD CONSTRAINT "asset_history_from_holder_id_fkey" FOREIGN KEY ("from_holder_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asset_history" ADD CONSTRAINT "asset_history_to_holder_id_fkey" FOREIGN KEY ("to_holder_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asset_history" ADD CONSTRAINT "asset_history_from_location_id_fkey" FOREIGN KEY ("from_location_id") REFERENCES "locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asset_history" ADD CONSTRAINT "asset_history_to_location_id_fkey" FOREIGN KEY ("to_location_id") REFERENCES "locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asset_history" ADD CONSTRAINT "asset_history_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asset_audits" ADD CONSTRAINT "asset_audits_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asset_audits" ADD CONSTRAINT "asset_audits_started_by_id_fkey" FOREIGN KEY ("started_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asset_audits" ADD CONSTRAINT "asset_audits_closed_by_id_fkey" FOREIGN KEY ("closed_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asset_audit_scans" ADD CONSTRAINT "asset_audit_scans_asset_audit_id_fkey" FOREIGN KEY ("asset_audit_id") REFERENCES "asset_audits"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asset_audit_scans" ADD CONSTRAINT "asset_audit_scans_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "assets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asset_audit_scans" ADD CONSTRAINT "asset_audit_scans_scanned_location_id_fkey" FOREIGN KEY ("scanned_location_id") REFERENCES "locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asset_audit_scans" ADD CONSTRAINT "asset_audit_scans_scanned_by_id_fkey" FOREIGN KEY ("scanned_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assignments" ADD CONSTRAINT "assignments_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "assets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assignments" ADD CONSTRAINT "assignments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assignments" ADD CONSTRAINT "assignments_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assignments" ADD CONSTRAINT "assignments_assigned_by_id_fkey" FOREIGN KEY ("assigned_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assignments" ADD CONSTRAINT "assignments_received_by_id_fkey" FOREIGN KEY ("received_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assignments" ADD CONSTRAINT "assignments_wiped_by_id_fkey" FOREIGN KEY ("wiped_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assignments" ADD CONSTRAINT "assignments_voided_by_id_fkey" FOREIGN KEY ("voided_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assignments" ADD CONSTRAINT "assignments_opened_by_transfer_id_fkey" FOREIGN KEY ("opened_by_transfer_id") REFERENCES "asset_transfers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assignments" ADD CONSTRAINT "assignments_closed_by_transfer_id_fkey" FOREIGN KEY ("closed_by_transfer_id") REFERENCES "asset_transfers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assignments" ADD CONSTRAINT "assignments_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assignments" ADD CONSTRAINT "assignments_loaner_for_ticket_id_fkey" FOREIGN KEY ("loaner_for_ticket_id") REFERENCES "maintenance_tickets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asset_transfers" ADD CONSTRAINT "asset_transfers_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "assets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asset_transfers" ADD CONSTRAINT "asset_transfers_from_user_id_fkey" FOREIGN KEY ("from_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asset_transfers" ADD CONSTRAINT "asset_transfers_to_user_id_fkey" FOREIGN KEY ("to_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asset_transfers" ADD CONSTRAINT "asset_transfers_from_location_id_fkey" FOREIGN KEY ("from_location_id") REFERENCES "locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asset_transfers" ADD CONSTRAINT "asset_transfers_to_location_id_fkey" FOREIGN KEY ("to_location_id") REFERENCES "locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asset_transfers" ADD CONSTRAINT "asset_transfers_performed_by_id_fkey" FOREIGN KEY ("performed_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asset_transfers" ADD CONSTRAINT "asset_transfers_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loans" ADD CONSTRAINT "loans_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "assets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loans" ADD CONSTRAINT "loans_borrower_id_fkey" FOREIGN KEY ("borrower_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loans" ADD CONSTRAINT "loans_wiped_by_id_fkey" FOREIGN KEY ("wiped_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loans" ADD CONSTRAINT "loans_lost_confirmed_by_id_fkey" FOREIGN KEY ("lost_confirmed_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loans" ADD CONSTRAINT "loans_issued_by_id_fkey" FOREIGN KEY ("issued_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loans" ADD CONSTRAINT "loans_received_by_id_fkey" FOREIGN KEY ("received_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loans" ADD CONSTRAINT "loans_reservation_id_fkey" FOREIGN KEY ("reservation_id") REFERENCES "loan_reservations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loans" ADD CONSTRAINT "loans_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loan_reservations" ADD CONSTRAINT "loan_reservations_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loan_reservations" ADD CONSTRAINT "loan_reservations_item_model_id_fkey" FOREIGN KEY ("item_model_id") REFERENCES "item_models"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loan_reservations" ADD CONSTRAINT "loan_reservations_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_locations" ADD CONSTRAINT "stock_locations_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_locations" ADD CONSTRAINT "stock_locations_responsible_person_id_fkey" FOREIGN KEY ("responsible_person_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_levels" ADD CONSTRAINT "stock_levels_item_model_id_fkey" FOREIGN KEY ("item_model_id") REFERENCES "item_models"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_levels" ADD CONSTRAINT "stock_levels_stock_location_id_fkey" FOREIGN KEY ("stock_location_id") REFERENCES "stock_locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_item_model_id_fkey" FOREIGN KEY ("item_model_id") REFERENCES "item_models"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_stock_location_id_fkey" FOREIGN KEY ("stock_location_id") REFERENCES "stock_locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_counterpart_id_fkey" FOREIGN KEY ("counterpart_id") REFERENCES "stock_movements"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_reverses_movement_id_fkey" FOREIGN KEY ("reverses_movement_id") REFERENCES "stock_movements"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_goods_receipt_line_id_fkey" FOREIGN KEY ("goods_receipt_line_id") REFERENCES "goods_receipt_lines"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_stock_count_line_id_fkey" FOREIGN KEY ("stock_count_line_id") REFERENCES "stock_count_lines"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_stock_adjustment_id_fkey" FOREIGN KEY ("stock_adjustment_id") REFERENCES "stock_adjustments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_approval_id_fkey" FOREIGN KEY ("approval_id") REFERENCES "approvals"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_performed_by_id_fkey" FOREIGN KEY ("performed_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_recipient_user_id_fkey" FOREIGN KEY ("recipient_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_counts" ADD CONSTRAINT "stock_counts_stock_location_id_fkey" FOREIGN KEY ("stock_location_id") REFERENCES "stock_locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_counts" ADD CONSTRAINT "stock_counts_counted_by_id_fkey" FOREIGN KEY ("counted_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_count_lines" ADD CONSTRAINT "stock_count_lines_stock_count_id_fkey" FOREIGN KEY ("stock_count_id") REFERENCES "stock_counts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_count_lines" ADD CONSTRAINT "stock_count_lines_item_model_id_fkey" FOREIGN KEY ("item_model_id") REFERENCES "item_models"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_adjustments" ADD CONSTRAINT "stock_adjustments_stock_location_id_fkey" FOREIGN KEY ("stock_location_id") REFERENCES "stock_locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_adjustments" ADD CONSTRAINT "stock_adjustments_item_model_id_fkey" FOREIGN KEY ("item_model_id") REFERENCES "item_models"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_adjustments" ADD CONSTRAINT "stock_adjustments_reverses_movement_id_fkey" FOREIGN KEY ("reverses_movement_id") REFERENCES "stock_movements"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_adjustments" ADD CONSTRAINT "stock_adjustments_requested_by_id_fkey" FOREIGN KEY ("requested_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_adjustments" ADD CONSTRAINT "stock_adjustments_decided_by_id_fkey" FOREIGN KEY ("decided_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_adjustments" ADD CONSTRAINT "stock_adjustments_stock_count_line_id_fkey" FOREIGN KEY ("stock_count_line_id") REFERENCES "stock_count_lines"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "software_licenses" ADD CONSTRAINT "software_licenses_vendor_id_fkey" FOREIGN KEY ("vendor_id") REFERENCES "vendors"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "software_licenses" ADD CONSTRAINT "software_licenses_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "software_licenses" ADD CONSTRAINT "software_licenses_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "software_licenses" ADD CONSTRAINT "software_licenses_cost_department_id_fkey" FOREIGN KEY ("cost_department_id") REFERENCES "departments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "license_seats" ADD CONSTRAINT "license_seats_license_id_fkey" FOREIGN KEY ("license_id") REFERENCES "software_licenses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "license_seats" ADD CONSTRAINT "license_seats_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "license_seats" ADD CONSTRAINT "license_seats_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "license_seats" ADD CONSTRAINT "license_seats_assigned_by_id_fkey" FOREIGN KEY ("assigned_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "license_seats" ADD CONSTRAINT "license_seats_revoked_by_id_fkey" FOREIGN KEY ("revoked_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "license_seats" ADD CONSTRAINT "license_seats_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "license_renewals" ADD CONSTRAINT "license_renewals_license_id_fkey" FOREIGN KEY ("license_id") REFERENCES "software_licenses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "license_renewals" ADD CONSTRAINT "license_renewals_requested_by_id_fkey" FOREIGN KEY ("requested_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "license_renewals" ADD CONSTRAINT "license_renewals_decided_by_id_fkey" FOREIGN KEY ("decided_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "license_renewals" ADD CONSTRAINT "license_renewals_reviewed_by_id_fkey" FOREIGN KEY ("reviewed_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "request_types" ADD CONSTRAINT "request_types_approval_rule_id_fkey" FOREIGN KEY ("approval_rule_id") REFERENCES "approval_rules"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "requests" ADD CONSTRAINT "requests_request_type_id_fkey" FOREIGN KEY ("request_type_id") REFERENCES "request_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "requests" ADD CONSTRAINT "requests_requester_id_fkey" FOREIGN KEY ("requester_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "requests" ADD CONSTRAINT "requests_beneficiary_id_fkey" FOREIGN KEY ("beneficiary_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "requests" ADD CONSTRAINT "requests_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "requests" ADD CONSTRAINT "requests_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "assets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "requests" ADD CONSTRAINT "requests_employee_event_id_fkey" FOREIGN KEY ("employee_event_id") REFERENCES "employee_events"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "requests" ADD CONSTRAINT "requests_cancelled_by_id_fkey" FOREIGN KEY ("cancelled_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "requests" ADD CONSTRAINT "requests_overridden_by_id_fkey" FOREIGN KEY ("overridden_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "request_lines" ADD CONSTRAINT "request_lines_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "request_lines" ADD CONSTRAINT "request_lines_item_model_id_fkey" FOREIGN KEY ("item_model_id") REFERENCES "item_models"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "request_lines" ADD CONSTRAINT "request_lines_software_license_id_fkey" FOREIGN KEY ("software_license_id") REFERENCES "software_licenses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "request_lines" ADD CONSTRAINT "request_lines_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "assets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comments" ADD CONSTRAINT "comments_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comments" ADD CONSTRAINT "comments_ticket_id_fkey" FOREIGN KEY ("ticket_id") REFERENCES "maintenance_tickets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comments" ADD CONSTRAINT "comments_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_rules" ADD CONSTRAINT "approval_rules_request_type_id_fkey" FOREIGN KEY ("request_type_id") REFERENCES "request_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_rules" ADD CONSTRAINT "approval_rules_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_rules" ADD CONSTRAINT "approval_rules_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_rule_steps" ADD CONSTRAINT "approval_rule_steps_rule_id_fkey" FOREIGN KEY ("rule_id") REFERENCES "approval_rules"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_rule_steps" ADD CONSTRAINT "approval_rule_steps_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_rule_steps" ADD CONSTRAINT "approval_rule_steps_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approvals" ADD CONSTRAINT "approvals_rule_id_fkey" FOREIGN KEY ("rule_id") REFERENCES "approval_rules"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approvals" ADD CONSTRAINT "approvals_approver_id_fkey" FOREIGN KEY ("approver_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approvals" ADD CONSTRAINT "approvals_decided_by_id_fkey" FOREIGN KEY ("decided_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approvals" ADD CONSTRAINT "approvals_delegation_id_fkey" FOREIGN KEY ("delegation_id") REFERENCES "delegations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approvals" ADD CONSTRAINT "approvals_escalated_from_id_fkey" FOREIGN KEY ("escalated_from_id") REFERENCES "approvals"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approvals" ADD CONSTRAINT "approvals_overridden_by_id_fkey" FOREIGN KEY ("overridden_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approvals" ADD CONSTRAINT "approvals_override_approval_id_fkey" FOREIGN KEY ("override_approval_id") REFERENCES "approvals"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "delegations" ADD CONSTRAINT "delegations_delegator_id_fkey" FOREIGN KEY ("delegator_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "delegations" ADD CONSTRAINT "delegations_delegate_id_fkey" FOREIGN KEY ("delegate_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "maintenance_tickets" ADD CONSTRAINT "maintenance_tickets_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "assets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "maintenance_tickets" ADD CONSTRAINT "maintenance_tickets_reported_by_id_fkey" FOREIGN KEY ("reported_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "maintenance_tickets" ADD CONSTRAINT "maintenance_tickets_assignee_id_fkey" FOREIGN KEY ("assignee_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "maintenance_tickets" ADD CONSTRAINT "maintenance_tickets_vendor_id_fkey" FOREIGN KEY ("vendor_id") REFERENCES "vendors"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "maintenance_tickets" ADD CONSTRAINT "maintenance_tickets_loaner_asset_id_fkey" FOREIGN KEY ("loaner_asset_id") REFERENCES "assets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "maintenance_tickets" ADD CONSTRAINT "maintenance_tickets_retire_declined_by_id_fkey" FOREIGN KEY ("retire_declined_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "maintenance_tickets" ADD CONSTRAINT "maintenance_tickets_schedule_id_fkey" FOREIGN KEY ("schedule_id") REFERENCES "maintenance_schedules"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "maintenance_tickets" ADD CONSTRAINT "maintenance_tickets_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "maintenance_schedules" ADD CONSTRAINT "maintenance_schedules_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "assets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "maintenance_schedules" ADD CONSTRAINT "maintenance_schedules_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "maintenance_schedules" ADD CONSTRAINT "maintenance_schedules_assignee_id_fkey" FOREIGN KEY ("assignee_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "maintenance_schedules" ADD CONSTRAINT "maintenance_schedules_vendor_id_fkey" FOREIGN KEY ("vendor_id") REFERENCES "vendors"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_requests" ADD CONSTRAINT "purchase_requests_requester_id_fkey" FOREIGN KEY ("requester_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_requests" ADD CONSTRAINT "purchase_requests_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_requests" ADD CONSTRAINT "purchase_requests_vendor_id_fkey" FOREIGN KEY ("vendor_id") REFERENCES "vendors"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_requests" ADD CONSTRAINT "purchase_requests_selected_quote_id_fkey" FOREIGN KEY ("selected_quote_id") REFERENCES "purchase_quotes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_requests" ADD CONSTRAINT "purchase_requests_source_stock_level_id_fkey" FOREIGN KEY ("source_stock_level_id") REFERENCES "stock_levels"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_requests" ADD CONSTRAINT "purchase_requests_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_request_lines" ADD CONSTRAINT "purchase_request_lines_purchase_request_id_fkey" FOREIGN KEY ("purchase_request_id") REFERENCES "purchase_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_request_lines" ADD CONSTRAINT "purchase_request_lines_item_model_id_fkey" FOREIGN KEY ("item_model_id") REFERENCES "item_models"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_request_lines" ADD CONSTRAINT "purchase_request_lines_software_license_id_fkey" FOREIGN KEY ("software_license_id") REFERENCES "software_licenses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_quotes" ADD CONSTRAINT "purchase_quotes_purchase_request_id_fkey" FOREIGN KEY ("purchase_request_id") REFERENCES "purchase_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_quotes" ADD CONSTRAINT "purchase_quotes_vendor_id_fkey" FOREIGN KEY ("vendor_id") REFERENCES "vendors"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_quotes" ADD CONSTRAINT "purchase_quotes_attachment_id_fkey" FOREIGN KEY ("attachment_id") REFERENCES "attachments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_purchase_request_id_fkey" FOREIGN KEY ("purchase_request_id") REFERENCES "purchase_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_vendor_id_fkey" FOREIGN KEY ("vendor_id") REFERENCES "vendors"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_issued_by_id_fkey" FOREIGN KEY ("issued_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_closed_short_by_id_fkey" FOREIGN KEY ("closed_short_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_order_lines" ADD CONSTRAINT "purchase_order_lines_purchase_order_id_fkey" FOREIGN KEY ("purchase_order_id") REFERENCES "purchase_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_order_lines" ADD CONSTRAINT "purchase_order_lines_purchase_request_line_id_fkey" FOREIGN KEY ("purchase_request_line_id") REFERENCES "purchase_request_lines"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_order_lines" ADD CONSTRAINT "purchase_order_lines_item_model_id_fkey" FOREIGN KEY ("item_model_id") REFERENCES "item_models"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_order_lines" ADD CONSTRAINT "purchase_order_lines_software_license_id_fkey" FOREIGN KEY ("software_license_id") REFERENCES "software_licenses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "goods_receipts" ADD CONSTRAINT "goods_receipts_purchase_order_id_fkey" FOREIGN KEY ("purchase_order_id") REFERENCES "purchase_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "goods_receipts" ADD CONSTRAINT "goods_receipts_received_by_id_fkey" FOREIGN KEY ("received_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "goods_receipts" ADD CONSTRAINT "goods_receipts_stock_location_id_fkey" FOREIGN KEY ("stock_location_id") REFERENCES "stock_locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "goods_receipts" ADD CONSTRAINT "goods_receipts_reversed_by_id_fkey" FOREIGN KEY ("reversed_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "goods_receipt_lines" ADD CONSTRAINT "goods_receipt_lines_goods_receipt_id_fkey" FOREIGN KEY ("goods_receipt_id") REFERENCES "goods_receipts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "goods_receipt_lines" ADD CONSTRAINT "goods_receipt_lines_purchase_order_line_id_fkey" FOREIGN KEY ("purchase_order_line_id") REFERENCES "purchase_order_lines"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "goods_receipt_lines" ADD CONSTRAINT "goods_receipt_lines_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vendor_returns" ADD CONSTRAINT "vendor_returns_goods_receipt_line_id_fkey" FOREIGN KEY ("goods_receipt_line_id") REFERENCES "goods_receipt_lines"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vendor_returns" ADD CONSTRAINT "vendor_returns_vendor_id_fkey" FOREIGN KEY ("vendor_id") REFERENCES "vendors"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vendor_returns" ADD CONSTRAINT "vendor_returns_debit_note_attachment_id_fkey" FOREIGN KEY ("debit_note_attachment_id") REFERENCES "attachments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vendor_returns" ADD CONSTRAINT "vendor_returns_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "disposals" ADD CONSTRAINT "disposals_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "assets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "disposals" ADD CONSTRAINT "disposals_proposed_by_id_fkey" FOREIGN KEY ("proposed_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "disposals" ADD CONSTRAINT "disposals_approved_by_id_fkey" FOREIGN KEY ("approved_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "disposals" ADD CONSTRAINT "disposals_wipe_done_by_id_fkey" FOREIGN KEY ("wipe_done_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "disposals" ADD CONSTRAINT "disposals_certificate_attachment_id_fkey" FOREIGN KEY ("certificate_attachment_id") REFERENCES "attachments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_events" ADD CONSTRAINT "employee_events_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_events" ADD CONSTRAINT "employee_events_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_events" ADD CONSTRAINT "employee_events_from_department_id_fkey" FOREIGN KEY ("from_department_id") REFERENCES "departments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_events" ADD CONSTRAINT "employee_events_to_department_id_fkey" FOREIGN KEY ("to_department_id") REFERENCES "departments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_events" ADD CONSTRAINT "employee_events_from_manager_id_fkey" FOREIGN KEY ("from_manager_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_events" ADD CONSTRAINT "employee_events_to_manager_id_fkey" FOREIGN KEY ("to_manager_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_events" ADD CONSTRAINT "employee_events_from_floor_location_id_fkey" FOREIGN KEY ("from_floor_location_id") REFERENCES "locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_events" ADD CONSTRAINT "employee_events_to_floor_location_id_fkey" FOREIGN KEY ("to_floor_location_id") REFERENCES "locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_events" ADD CONSTRAINT "employee_events_to_desk_location_id_fkey" FOREIGN KEY ("to_desk_location_id") REFERENCES "locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_events" ADD CONSTRAINT "employee_events_kit_id_fkey" FOREIGN KEY ("kit_id") REFERENCES "kits"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_events" ADD CONSTRAINT "employee_events_it_signed_by_id_fkey" FOREIGN KEY ("it_signed_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_events" ADD CONSTRAINT "employee_events_admin_signed_by_id_fkey" FOREIGN KEY ("admin_signed_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clearance_lines" ADD CONSTRAINT "clearance_lines_employee_event_id_fkey" FOREIGN KEY ("employee_event_id") REFERENCES "employee_events"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clearance_lines" ADD CONSTRAINT "clearance_lines_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "assets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clearance_lines" ADD CONSTRAINT "clearance_lines_license_seat_id_fkey" FOREIGN KEY ("license_seat_id") REFERENCES "license_seats"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clearance_lines" ADD CONSTRAINT "clearance_lines_loan_id_fkey" FOREIGN KEY ("loan_id") REFERENCES "loans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clearance_lines" ADD CONSTRAINT "clearance_lines_closed_by_id_fkey" FOREIGN KEY ("closed_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leaver_reassignments" ADD CONSTRAINT "leaver_reassignments_employee_event_id_fkey" FOREIGN KEY ("employee_event_id") REFERENCES "employee_events"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leaver_reassignments" ADD CONSTRAINT "leaver_reassignments_from_user_id_fkey" FOREIGN KEY ("from_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leaver_reassignments" ADD CONSTRAINT "leaver_reassignments_to_user_id_fkey" FOREIGN KEY ("to_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leaver_reassignments" ADD CONSTRAINT "leaver_reassignments_done_by_id_fkey" FOREIGN KEY ("done_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attachments" ADD CONSTRAINT "attachments_uploaded_by_id_fkey" FOREIGN KEY ("uploaded_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_on_behalf_of_id_fkey" FOREIGN KEY ("on_behalf_of_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pending_admin_changes" ADD CONSTRAINT "pending_admin_changes_target_user_id_fkey" FOREIGN KEY ("target_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pending_admin_changes" ADD CONSTRAINT "pending_admin_changes_requested_by_id_fkey" FOREIGN KEY ("requested_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pending_admin_changes" ADD CONSTRAINT "pending_admin_changes_decided_by_id_fkey" FOREIGN KEY ("decided_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_runs" ADD CONSTRAINT "job_runs_triggered_by_id_fkey" FOREIGN KEY ("triggered_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "settings" ADD CONSTRAINT "settings_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "settings" ADD CONSTRAINT "settings_updated_by_id_fkey" FOREIGN KEY ("updated_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "import_batches" ADD CONSTRAINT "import_batches_source_batch_id_fkey" FOREIGN KEY ("source_batch_id") REFERENCES "import_batches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "import_batches" ADD CONSTRAINT "import_batches_attachment_id_fkey" FOREIGN KEY ("attachment_id") REFERENCES "attachments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "import_batches" ADD CONSTRAINT "import_batches_uploaded_by_id_fkey" FOREIGN KEY ("uploaded_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "import_batches" ADD CONSTRAINT "import_batches_applied_by_id_fkey" FOREIGN KEY ("applied_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "import_row_errors" ADD CONSTRAINT "import_row_errors_import_batch_id_fkey" FOREIGN KEY ("import_batch_id") REFERENCES "import_batches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "year_end_snapshots" ADD CONSTRAINT "year_end_snapshots_generated_by_id_fkey" FOREIGN KEY ("generated_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

