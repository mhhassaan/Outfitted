import { Prisma } from '@prisma/client';
import { ApiError } from './api-error';
import { mapDbError } from './map-db-error';

function pgError(constraint: string, extra: Record<string, unknown> = {}) {
  return Object.assign(new Error(`ERROR: duplicate key value violates unique constraint "${constraint}"`), extra);
}
function triggerError(constraint: string, msg = '') {
  return Object.assign(new Error(`constraint "${constraint}": ${msg}`), { meta: { code: '23505' } });
}

type Row = [name: string, err: unknown, status: number, code: string, details?: Record<string, unknown>];

const table: Row[] = [
  ['open assignment', pgError('uq_assignments_open_per_asset'), 409, 'CONFLICT', { holder: null }],
  ['assignment vs loan trigger', triggerError('uq_assignment_vs_loan'), 409, 'CONFLICT', { holder: null }],
  ['live loan', pgError('uq_loans_live_per_asset'), 409, 'CONFLICT', { holder: null }],
  ['loan vs assignment trigger', triggerError('uq_loan_vs_assignment'), 409, 'CONFLICT'],
  ['loan reservation', pgError('uq_loans_reservation'), 409, 'CONFLICT', { reservationId: null }],
  ['disposal pending trigger', triggerError('ck_disposal_pending_block'), 409, 'DISPOSAL_PENDING', { disposalId: null }],
  ['open disposal', pgError('uq_disposals_open_per_asset'), 409, 'DISPOSAL_PENDING'],
  ['stock level below zero', pgError('ck_stock_levels_quantity_nonneg'), 409, 'INSUFFICIENT_STOCK', { available: null, requested: null }],
  ['stock movement qty', pgError('ck_stock_movements_qty'), 409, 'INSUFFICIENT_STOCK'],
  ['no free seat', pgError('ck_licenses_seats'), 409, 'NO_FREE_SEAT', { seatsBought: null, seatsAssigned: null }],
  ['seat user', pgError('uq_license_seats_open_user'), 409, 'CONFLICT', { field: 'userId' }],
  ['seat dept', pgError('uq_license_seats_open_dept'), 409, 'CONFLICT', { field: 'departmentId' }],
  ['reservation waiting', pgError('uq_loan_reservations_waiting'), 409, 'CONFLICT', { field: 'itemModelId' }],
  ['leaver event', pgError('uq_employee_events_leaver'), 409, 'CONFLICT', { field: 'userId' }],
  ['stock count open', pgError('uq_stock_counts_open'), 409, 'CONFLICT', { field: 'stockLocationId' }],
  ['stock count month', pgError('uq_stock_counts_month'), 409, 'CONFLICT', { field: 'stockLocationId' }],
  ['asset audit open', pgError('uq_asset_audits_open'), 409, 'CONFLICT', { field: 'locationId' }],
  ['license renewal pending', pgError('uq_license_renewals_pending'), 409, 'CONFLICT', { field: 'licenseId' }],
  ['movement reversed', pgError('uq_stock_movements_reverses'), 409, 'CONFLICT', { field: 'reversesMovementId' }],
  ['adjustment reversed', pgError('uq_stock_adjustments_reverses'), 409, 'CONFLICT', { field: 'reversesMovementId' }],
  ['selected quote', pgError('uq_purchase_quotes_selected'), 409, 'CONFLICT', { field: 'purchaseRequestId' }],
  ['applied import file', pgError('uq_import_batches_applied_file'), 409, 'CONFLICT', { field: 'fileHash' }],
  ['one override', pgError('uq_approvals_one_override'), 409, 'CONFLICT', { field: 'subjectId' }],
  ['department name', pgError('uq_departments_name'), 409, 'CONFLICT', { field: 'name' }],
  ['role code', pgError('uq_roles_code'), 409, 'CONFLICT', { field: 'code' }],
  ['prisma P2002 expression index', Object.assign(new Error('Unique constraint failed'), { code: 'P2002', meta: { target: ['lower(name::text)'] } }), 409, 'CONFLICT', { field: 'name' }],
  ['vendor name', pgError('uq_vendors_name'), 409, 'CONFLICT', { field: 'name' }],
  ['tag prefix', pgError('uq_categories_tag_prefix'), 409, 'CONFLICT', { field: 'tagPrefix' }],
  ['sku', pgError('uq_item_models_sku'), 409, 'CONFLICT', { field: 'sku' }],
  ['serial', pgError('uq_assets_model_serial'), 409, 'CONFLICT', { field: 'serial' }],
  ['setting', pgError('uq_settings_global'), 409, 'CONFLICT', { field: 'key' }],
  ['unknown unique', pgError('uq_something_new'), 409, 'CONFLICT'],
  ['quotes max 3', pgError('ck_purchase_quotes_max3'), 422, 'BUSINESS_RULE', { rule: 'BR-QUOTES-MAX3' }],
  ['other check', new Error('new row violates check constraint "ck_assets_money"'), 400, 'VALIDATION_FAILED', { constraint: 'ck_assets_money' }],
  ['append only', triggerError('trg_append_only'), 500, 'INTERNAL_ERROR'],
  ['chain order', triggerError('trg_audit_chain_order', 'audit chain out of order (expected 42 after abc)'), 500, 'INTERNAL_ERROR', { expected: '42' }],
  ['lock timeout', Object.assign(new Error('canceling statement due to lock timeout'), { meta: { code: '55P03' } }), 503, 'SERVICE_BUSY'],
  ['prisma tx expired', Object.assign(new Error('Transaction API error: Transaction already closed'), { code: 'P2028' }), 503, 'SERVICE_BUSY'],
  ['prisma P2002 email', Object.assign(new Error('Unique constraint failed'), { code: 'P2002', meta: { target: ['email'] } }), 409, 'CONFLICT', { field: 'email' }],
  ['prisma P2002 employee_code', Object.assign(new Error('Unique constraint failed'), { code: 'P2002', meta: { target: ['employee_code'] } }), 409, 'CONFLICT', { field: 'employeeCode' }],
  ['prisma P2025', Object.assign(new Error('not found'), { code: 'P2025' }), 404, 'NOT_FOUND'],
];

describe('mapDbError (SRS 4.6.14)', () => {
  it.each(table.map(([name, err, status, code, details]) => ({ name, err, status, code, details })))('$name', ({ err, status, code, details }) => {
    const { error } = mapDbError(err);
    expect(error).toBeInstanceOf(ApiError);
    expect(error.getStatus()).toBe(status);
    expect(error.code).toBe(code);
    if (details) expect(error.details).toMatchObject(details);
  });

  it('reads the constraint name from the driver meta before the message', () => {
    const { constraint, error } = mapDbError(Object.assign(new Error('boom'), { meta: { constraint: 'uq_assignments_open_per_asset' } }));
    expect(constraint).toBe('uq_assignments_open_per_asset');
    expect(error.code).toBe('CONFLICT');
  });

  it('raises alerts for append-only violations and chain order errors', () => {
    expect(mapDbError(triggerError('trg_append_only')).alert).toBe('APPEND_ONLY_VIOLATION');
    expect(mapDbError(triggerError('trg_audit_chain_order')).alert).toBe('AUDIT_CHAIN_BROKEN');
  });

  it('answers 500 and reports the name for an unknown constraint', () => {
    const seen: (string | null)[] = [];
    const { error } = mapDbError(new Error('violates exclusion constraint "xx_unknown"'), (n) => seen.push(n));
    expect(error.getStatus()).toBe(500);
    expect(error.code).toBe('INTERNAL_ERROR');
    expect(seen).toEqual(['xx_unknown']);
  });

  it('answers 500 for an error with no constraint at all and leaks nothing', () => {
    const { error } = mapDbError(new Error('connection refused to 10.1.2.3'));
    expect(error.code).toBe('INTERNAL_ERROR');
    expect(error.message).toBe('Unexpected error');
  });

  it('maps a real PrismaClientKnownRequestError P2002', () => {
    const e = new Prisma.PrismaClientKnownRequestError('x', { code: 'P2002', clientVersion: '6', meta: { target: ['tag'] } });
    expect(mapDbError(e).error.details).toMatchObject({ field: 'tag' });
  });
});
