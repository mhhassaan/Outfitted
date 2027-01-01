import { Prisma } from '@prisma/client';
import { ApiError } from './api-error';
import { ErrorCode } from './error-codes';

/**
 * mapDbError (SRS 4.6.14): turns a database error into an ApiError by CONSTRAINT NAME, never by a custom
 * SQLSTATE. The name comes from the driver meta when present, otherwise from the message text
 * (`constraint "name"`). Unknown names return 500 and are reported through `onUnknown`.
 *
 * Details that need a read (holder, available, ...) are added by the caller: after a failed statement the
 * transaction is dead (25P02), so this helper only decides code, status and the static detail keys.
 */
export interface MappedDbError {
  error: ApiError;
  constraint: string | null;
  /** Operational alert to raise, for example AUDIT_CHAIN_BROKEN. */
  alert?: 'APPEND_ONLY_VIOLATION' | 'AUDIT_CHAIN_BROKEN';
}

interface Rule {
  code: ErrorCode;
  /** Static detail keys: field, rule, expected, ... */
  details?: Record<string, unknown>;
  /** Detail keys the caller fills in after reading in a fresh transaction. */
  needs?: string[];
}

/** Fixed field map for the 409 CONFLICT group of the table in 4.6.14. */
const CONFLICT_FIELDS: Record<string, string> = {
  uq_license_seats_open_user: 'userId',
  uq_license_seats_open_dept: 'departmentId',
  uq_loan_reservations_waiting: 'itemModelId',
  uq_employee_events_leaver: 'userId',
  uq_stock_counts_open: 'stockLocationId',
  uq_stock_counts_month: 'stockLocationId',
  uq_asset_audits_open: 'locationId',
  uq_license_renewals_pending: 'licenseId',
  uq_stock_movements_reverses: 'reversesMovementId',
  uq_stock_adjustments_reverses: 'reversesMovementId',
  uq_purchase_quotes_selected: 'purchaseRequestId',
  uq_import_batches_applied_file: 'fileHash',
  uq_approvals_one_override: 'subjectId',
  uq_assets_model_serial: 'serial',
  uq_item_models_sku: 'sku',
  uq_categories_tag_prefix: 'tagPrefix',
  uq_roles_code: 'code',
  uq_settings_global: 'key',
  uq_settings_category: 'key',
};

/** Fixed map from ck_* constraints to a BR id (or null: plain VALIDATION_FAILED). */
const CHECK_RULES: Record<string, string | null> = {
  ck_purchase_quotes_max3: 'BR-QUOTES-MAX3',
  ck_asset_transfers_reason: 'BR-162',
  ck_loans_extension: 'BR-031',
  ck_assignments_return: 'BR-ASSIGN-RETURN',
  ck_assignments_target: null,
  ck_po_lines_received_le_ordered: 'BR-RECEIPT-EXCEEDS-ORDER',
};

const STATIC_RULES: Record<string, Rule> = {
  uq_assignments_open_per_asset: { code: 'CONFLICT', needs: ['holder'] },
  uq_assignment_vs_loan: { code: 'CONFLICT', needs: ['holder'] },
  uq_loans_live_per_asset: { code: 'CONFLICT', needs: ['holder'] },
  uq_loan_vs_assignment: { code: 'CONFLICT', needs: ['holder'] },
  uq_loans_reservation: { code: 'CONFLICT', needs: ['reservationId'] },
  ck_disposal_pending_block: { code: 'DISPOSAL_PENDING', needs: ['disposalId'] },
  uq_disposals_open_per_asset: { code: 'DISPOSAL_PENDING', needs: ['disposalId'] },
  ck_stock_levels_quantity_nonneg: { code: 'INSUFFICIENT_STOCK', needs: ['available', 'requested'] },
  ck_stock_movements_qty: { code: 'INSUFFICIENT_STOCK', needs: ['available', 'requested'] },
  ck_licenses_seats: { code: 'NO_FREE_SEAT', needs: ['seatsBought', 'seatsAssigned'] },
};

const CONSTRAINT_IN_MESSAGE = /constraint "([a-z0-9_]+)"/;
/** Column uniques declared by Prisma (P2002) that map to 409 CONFLICT with `field` from meta.target. */
const PRISMA_UNIQUE_FIELDS: Record<string, string> = {
  uq_users_email: 'email',
  uq_users_employee_code: 'employeeCode',
  uq_assets_tag: 'tag',
};

export function extractConstraintName(err: unknown): string | null {
  const e = err as { meta?: { constraint?: unknown; target?: unknown; driverAdapterError?: unknown }; message?: string; code?: string };
  const m = e?.meta;
  if (m && typeof m.constraint === 'string') return m.constraint;
  const text = [e?.message, JSON.stringify(m ?? {})].filter(Boolean).join(' ');
  const hit = CONSTRAINT_IN_MESSAGE.exec(text);
  if (hit) return hit[1];
  // Prisma raw query errors: meta.message holds "... violates unique constraint \"name\""
  const alt = /(?:unique|check|foreign key|exclusion) constraint \\?"([a-z0-9_]+)\\?"/.exec(text);
  if (alt) return alt[1];
  // Unique violation on an index: "Unique constraint failed on the constraint: `name`"
  const idx = /constraint: `([a-z0-9_]+)`/.exec(text);
  if (idx) return idx[1];
  return null;
}

/** SQLSTATE of the underlying error, when the driver exposes it. */
export function extractSqlState(err: unknown): string | null {
  const e = err as { code?: string; meta?: { code?: string; driverAdapterError?: { cause?: { originalCode?: string } } }; message?: string };
  if (typeof e?.meta?.code === 'string' && /^[0-9A-Z]{5}$/.test(e.meta.code)) return e.meta.code;
  const m = /SQLSTATE\)?:? ?\(?([0-9A-Z]{5})\)?|code: "([0-9A-Z]{5})"/.exec(e?.message ?? '');
  return m ? (m[1] ?? m[2] ?? null) : null;
}

export function isLockOrTxTimeout(err: unknown): boolean {
  const e = err as { code?: string; message?: string };
  if (e?.code === 'P2028') return true; // transaction API error: expired, timed out, not found
  if (e?.code === 'P2034') return false; // write conflict / deadlock: retryable, not a timeout
  const state = extractSqlState(err);
  if (state === '55P03' || state === '57014') return true; // lock_not_available, query_canceled
  return /canceling statement due to lock timeout|could not obtain lock|Transaction already closed|Unable to start a transaction in the given time/i.test(e?.message ?? '');
}

export function mapDbError(err: unknown, onUnknown?: (name: string | null, err: unknown) => void): MappedDbError {
  if (isLockOrTxTimeout(err)) {
    return { error: ApiError.busy(), constraint: null };
  }

  const e = err as { code?: string; meta?: { target?: unknown } };
  const name = extractConstraintName(err);

  if (name === 'trg_append_only') {
    return { error: ApiError.internal(), constraint: name, alert: 'APPEND_ONLY_VIOLATION' };
  }
  if (name === 'trg_audit_chain_order') {
    const m = /expected (\d+) after/.exec((err as Error)?.message ?? '');
    const details = m ? { expected: m[1] } : {};
    return {
      error: new ApiError('INTERNAL_ERROR', 'Unexpected error', details),
      constraint: name,
      alert: 'AUDIT_CHAIN_BROKEN',
    };
  }

  if (name) {
    const rule = STATIC_RULES[name];
    if (rule) {
      const details: Record<string, unknown> = { constraint: name, ...rule.details };
      for (const k of rule.needs ?? []) details[k] = null;
      return { error: new ApiError(rule.code, messageFor(rule.code), details), constraint: name };
    }
    if (name in CONFLICT_FIELDS) {
      return conflict(name, CONFLICT_FIELDS[name]);
    }
    if (/^uq_.*_(name|code)$/.test(name) || name in PRISMA_UNIQUE_FIELDS) {
      const field = PRISMA_UNIQUE_FIELDS[name] ?? /^uq_.*_(name|code)$/.exec(name)![1];
      return conflict(name, field);
    }
    if (name.startsWith('uq_')) return conflict(name, null);
    if (name.startsWith('ck_')) {
      const br = CHECK_RULES[name];
      if (br) return { error: ApiError.businessRule(br, 'A business rule was violated', { constraint: name }), constraint: name };
      return { error: new ApiError('VALIDATION_FAILED', 'A value is outside its allowed range', { constraint: name }), constraint: name };
    }
  }

  // Prisma P2002 on a column unique: field from meta.target
  if (e?.code === 'P2002') {
    const target = e.meta?.target;
    // An expression index reports its expression, e.g. "lower(name::text)": show the plain column name instead.
    const plain = (c: string) => /^lower\(\(?"?([a-z0-9_]+)"?(?:::[a-z ]+)?\)?\)$/i.exec(c)?.[1] ?? c;
    const cols = (Array.isArray(target) ? target.map(String) : typeof target === 'string' ? [target] : []).map(plain);
    return {
      error: new ApiError('CONFLICT', 'A record with the same unique value already exists', {
        field: cols.length === 1 ? camel(cols[0]) : undefined,
        fields: cols.map(camel),
      }),
      constraint: name,
    };
  }
  if (e?.code === 'P2025') return { error: ApiError.notFound(), constraint: null };

  onUnknown?.(name, err);
  return { error: ApiError.internal(), constraint: name };
}

function conflict(name: string, field: string | null): MappedDbError {
  return {
    error: new ApiError('CONFLICT', 'A record with the same unique value already exists', { constraint: name, ...(field ? { field } : {}) }),
    constraint: name,
  };
}

function messageFor(code: ErrorCode): string {
  switch (code) {
    case 'CONFLICT':
      return 'The record is already taken';
    case 'DISPOSAL_PENDING':
      return 'The asset has a pending disposal';
    case 'INSUFFICIENT_STOCK':
      return 'Not enough stock on hand';
    case 'NO_FREE_SEAT':
      return 'No free license seat';
    default:
      return code;
  }
}

function camel(s: string): string {
  return s.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());
}

export function isPrismaKnownError(err: unknown): err is Prisma.PrismaClientKnownRequestError {
  return err instanceof Prisma.PrismaClientKnownRequestError;
}
