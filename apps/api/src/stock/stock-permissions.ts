/** Permission codes of consumable stock (SRS 5.5). */
export const StockPerm = {
  READ: 'stock.read',
  ISSUE: 'stock.issue',
  ADJUST: 'stock.adjust',
  APPROVE: 'stock.approve',
  COUNT: 'stock.count',
  SETTINGS_MANAGE: 'settings.manage',
  REPORTS_VIEW: 'reports.view',
  JOBS_RUN: 'jobs.run',
} as const;

export const ADJUSTMENT_REASONS = ['COUNT_CORRECTION', 'DAMAGED', 'EXPIRED', 'WASTAGE', 'RECEIPT_ERROR', 'ISSUE_ERROR', 'THEFT', 'VENDOR_RETURN'] as const;
export type AdjustmentReasonCode = (typeof ADJUSTMENT_REASONS)[number];
/** Reasons that need a proof attachment above the approval limits (FR-STK-029). */
export const PROOF_REASONS: readonly AdjustmentReasonCode[] = ['EXPIRED', 'DAMAGED'];
export const MOVEMENT_TYPES = ['RECEIVE', 'ISSUE', 'BULK_ISSUE', 'TRANSFER_OUT', 'TRANSFER_IN', 'ADJUST', 'RETURN'] as const;
export const ADJUSTMENT_STATUSES = ['PENDING_APPROVAL', 'APPLIED', 'REJECTED', 'CANCELLED'] as const;
export const COUNT_STATUSES = ['OPEN', 'SUBMITTED', 'APPLIED', 'CANCELLED'] as const;
