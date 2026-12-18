import { sentenceCase } from './utils';

export type Tone = 'success' | 'warning' | 'danger' | 'info' | 'neutral';
export type StatusIcon = 'check' | 'clock' | 'alert' | 'x' | 'info' | 'dot' | 'minus' | 'progress' | 'box';

/**
 * Tone and icon for every enum value used by the API (Prisma enums). Values that appear in several enums
 * (OPEN, CANCELLED, EXPIRED…) share one look, so a badge never needs to know which enum it came from.
 * Colour is never the only signal (UI-012): every badge has an icon and sentence-case text.
 */
const MAP: Record<string, [Tone, StatusIcon]> = {
  // success
  IN_STOCK: ['success', 'box'],
  APPROVED: ['success', 'check'],
  COMPLETED: ['success', 'check'],
  RETURNED: ['success', 'check'],
  RECEIVED: ['success', 'check'],
  APPLIED: ['success', 'check'],
  FULFILLED: ['success', 'check'],
  SUCCESS: ['success', 'check'],
  POSTED: ['success', 'check'],
  CONFIRMED: ['success', 'check'],
  DONE: ['success', 'check'],
  FOUND_OK: ['success', 'check'],
  RESOLVED: ['success', 'check'],
  CREDITED: ['success', 'check'],
  REPLACED: ['success', 'check'],
  ACTIVE: ['success', 'check'],
  GOOD: ['success', 'check'],
  NEW: ['success', 'check'],
  LOW: ['neutral', 'minus'],
  // info
  ASSIGNED: ['info', 'info'],
  ON_LOAN: ['info', 'info'],
  IN_PROGRESS: ['info', 'progress'],
  IN_FULFILMENT: ['info', 'progress'],
  SUBMITTED: ['info', 'progress'],
  ORDERED: ['info', 'info'],
  ISSUED: ['info', 'info'],
  OFFERED: ['info', 'info'],
  EXTENDED: ['info', 'info'],
  SENT: ['info', 'info'],
  VALIDATED: ['info', 'info'],
  RUNNING: ['info', 'progress'],
  PROPOSED: ['info', 'info'],
  PLANNED: ['info', 'info'],
  OPEN: ['info', 'info'],
  MEDIUM: ['info', 'info'],
  // warning
  PENDING: ['warning', 'clock'],
  PENDING_APPROVAL: ['warning', 'clock'],
  IN_REPAIR: ['warning', 'alert'],
  PARTIALLY_RECEIVED: ['warning', 'clock'],
  NOTICE: ['warning', 'clock'],
  WAITING: ['warning', 'clock'],
  WAITING_VENDOR: ['warning', 'clock'],
  ESCALATED: ['warning', 'alert'],
  ESCALATED_HR: ['warning', 'alert'],
  WRONG_PLACE: ['warning', 'alert'],
  SHORT_CLOSED: ['warning', 'minus'],
  RESERVED: ['warning', 'clock'],
  EXPIRED: ['warning', 'clock'],
  FAIR: ['warning', 'alert'],
  HIGH: ['warning', 'alert'],
  MISSING_PARTS: ['warning', 'alert'],
  // danger
  REJECTED: ['danger', 'x'],
  LOST: ['danger', 'alert'],
  OVERDUE: ['danger', 'alert'],
  LOST_REVIEW: ['danger', 'alert'],
  ON_HOLD: ['warning', 'clock'],
  DAMAGED: ['danger', 'alert'],
  RETURNED_DAMAGED: ['danger', 'alert'],
  FAILED: ['danger', 'x'],
  MISSING: ['danger', 'alert'],
  DENIED: ['danger', 'x'],
  URGENT: ['danger', 'alert'],
  REVERSED: ['danger', 'x'],
  UNREGISTERED: ['danger', 'alert'],
  // neutral
  DRAFT: ['neutral', 'dot'],
  CANCELLED: ['neutral', 'minus'],
  RETIRED: ['neutral', 'minus'],
  DISPOSED: ['neutral', 'minus'],
  INACTIVE: ['neutral', 'minus'],
  SKIPPED: ['neutral', 'minus'],
  SKIPPED_BY_OVERRIDE: ['neutral', 'minus'],
  CLOSED: ['neutral', 'check'],
  NOT_NEEDED: ['neutral', 'minus'],
  NOT_APPLICABLE: ['neutral', 'minus'],
  WAIVED: ['neutral', 'minus'],
};

export function statusLook(value: string): { tone: Tone; icon: StatusIcon; label: string } {
  const [tone, icon] = MAP[value] ?? ['neutral', 'dot'];
  return { tone, icon, label: sentenceCase(value) };
}
