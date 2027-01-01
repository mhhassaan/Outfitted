import type { Principal } from '../common/permissions';
import type { WorkCalendar } from '../approvals/working-days';

/** The nine sources of "Waiting for me" (FR-NTF-021, UI-022). The key is the property name of the response. */
export const WAITING_KEYS = ['approvals', 'fulfilments', 'acknowledgements', 'clearances', 'reservationOffers', 'reclaimNotices', 'vendorReturns', 'contractsEnding', 'lossReviews'] as const;
export type WaitingKey = (typeof WAITING_KEYS)[number];

/** One thing that needs the caller's action. */
export interface WaitingItem {
  /** Id of the underlying record (approval step, request, assignment, ...), stable across calls. */
  id: string;
  kind: WaitingKey;
  label: string;
  detail: string | null;
  /** Where the SPA opens it, or null when no screen exists. */
  href: string | null;
  /** Since when it waits (ISO), null when it has no start (a contract end date is a deadline, not a wait). */
  since: string | null;
  /** Working days it has waited, null for deadlines. */
  ageDays: number | null;
  /** Older than the escalation threshold, or past its deadline: the screen highlights it (FR-NTF-021). */
  overdue: boolean;
  /** An approval step that already escalated. */
  escalated: boolean;
}

export interface WaitingContext {
  principal: Principal;
  now: Date;
  calendar: WorkCalendar;
  /** Setting approval.escalationDays: working days after which a waiting item is highlighted. */
  escalationDays: number;
}

/** One service per source. Each reads only what concerns the caller and never writes. */
export interface WaitingSource {
  readonly key: WaitingKey;
  collect(ctx: WaitingContext): Promise<WaitingItem[]>;
}

/** Most items one source returns; the response still says how many there are. */
export const SOURCE_LIMIT = 100;

export interface WaitingResponse extends Record<WaitingKey, WaitingItem[]> {
  /** Items per source, before the limit. */
  counts: Record<WaitingKey, number>;
  total: number;
  /** Items older than the escalation threshold. */
  overdueCount: number;
  escalationDays: number;
  /** Approval steps the caller holds that are past the threshold (FR-NTF-022). */
  overdueApprovals: number;
  /** Setting ntf.showBanner. */
  showBanner: boolean;
}

/** GET /me/waiting/banner: the three values the page banner needs (FR-NTF-022). */
export interface WaitingBanner {
  showBanner: boolean;
  escalationDays: number;
  /** Setting approval.reminderDays: the banner shows once a step waited this long. */
  reminderDays: number;
  /** Steps waiting at least `reminderDays` that have not escalated yet. */
  overdueApprovals: number;
  /** Steps that already went to the next approver and still wait for the caller. */
  escalatedApprovals: number;
}
