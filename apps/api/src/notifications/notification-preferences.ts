import { NotificationType, Prisma } from '@prisma/client';

/**
 * Types that a user cannot switch off (SRS FR-NTF-017: "Critical types ignore it").
 * Keep this list equal to the array in migration 20261222140000_notification_opt_out.
 */
export const CRITICAL_NOTIFICATION_TYPES: readonly NotificationType[] = [
  'APPROVAL_NEEDED',
  'APPROVAL_REMINDER',
  'APPROVAL_OVERRIDDEN',
  'ESCALATION',
  'ACCOUNT_SECURITY',
  'ACCOUNT_LOCKED',
  'ACCOUNT_UNLOCKED',
  'PASSWORD_RESET_BY_ADMIN',
  'AUDIT_CHAIN_BROKEN',
  'JOB_FAILED',
  'BACKUP_FAILED',
  'ADMIN_CHANGE_PENDING',
  'DISPOSAL_PENDING',
  'STOCK_ADJUST_PENDING',
  'LOAN_LOST_REVIEW',
  'LOSS_REVIEW_HR',
  'CLEARANCE_PENDING',
  'REASSIGNMENT_NEEDED',
  'SEAT_RECLAIM_NOTICE',
];

export const OPTIONAL_NOTIFICATION_TYPES: readonly NotificationType[] = (Object.values(NotificationType) as NotificationType[]).filter((t) => !CRITICAL_NOTIFICATION_TYPES.includes(t));

/** The types the user switched off. Unknown keys and critical types in stored JSON are ignored. */
export function optedOutTypes(prefs: Prisma.JsonValue): NotificationType[] {
  if (prefs === null || typeof prefs !== 'object' || Array.isArray(prefs)) return [];
  return OPTIONAL_NOTIFICATION_TYPES.filter((t) => prefs[t] === false);
}
