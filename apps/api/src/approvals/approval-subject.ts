import { Injectable } from '@nestjs/common';
import type { ApprovalStatus, ApprovalSubject, ApproverType } from '@prisma/client';

/**
 * Plugging a subject into the approval engine (SRS 3.7 FR-REQ-031, FR-REQ-048).
 *
 * The engine (ApprovalEngine) is generic: it builds and saves the chain, decides, escalates and overrides. It knows
 * nothing about purchases, adjustments or requests. A subject module (requests, purchases, disposals, stock
 * adjustments, write-offs, license renewals, PO short close) provides one `ApprovalSubjectHandler` and registers it:
 *
 *   @Injectable()
 *   export class StockAdjustmentApprovalHandler implements ApprovalSubjectHandler, OnModuleInit {
 *     readonly subject = 'STOCK_ADJUSTMENT' as const;
 *     readonly approveCode = 'stock.approve';
 *     constructor(private readonly registry: ApprovalSubjectRegistry, ...) {}
 *     onModuleInit() { this.registry.register(this); }
 *     async load(id) { ... return { subject, id, number, status, pending: status === 'PENDING_APPROVAL', requesterId, amount, ... } }
 *     async onSubmitted(info, step) { ...set the subject PENDING_APPROVAL ... }
 *     async onApproved(info, ctx) { ...apply the adjustment, write the subject's audit and notification rows... }
 *     async onRejected(info, ctx) { ... }
 *   }
 *
 * and imports ApprovalsModule. To start a chain the subject service calls, inside its own transaction,
 * `engine.submit('STOCK_ADJUSTMENT', id)`. Every handler callback runs inside the engine's transaction, so the
 * subject's own writes, its audit rows and its notifications commit or roll back with the decision (FR-AUD-002).
 * `ctx.override` is true when a Super Admin approved ahead (FR-REQ-044): the side effects are the same as for a
 * normal final approval, all other checks stay in force (BR-190), so handle both in `onApproved`.
 *
 * The engine decides who may decide, never what happens afterwards. Throwing from a callback rolls the decision back.
 */
export interface ApprovalSubjectInfo {
  subject: ApprovalSubject;
  id: string;
  /** Human number shown in messages, for example the request number. */
  number: number | string | null;
  status: string;
  /** True while the subject waits for its chain (REQUEST and PURCHASE: PENDING_APPROVAL). */
  pending: boolean;
  requesterId: string;
  /** Matched against ApprovalRule.departmentId and used by DEPT_HEAD (the purchasing department for purchases). */
  departmentId: string | null;
  /** Matched against ApprovalRule.categoryId or one of its ancestors. */
  categoryId: string | null;
  categoryIds?: readonly string[];
  /** For a loss the holder's manager reviews the report, even when IT filed it. */
  managerSubjectId?: string | null;
  /** Matched against ApprovalRule.requestTypeId. */
  requestTypeId: string | null;
  /** Amount the rule bands are compared with: gross for purchases, estimated value for requests. */
  amount: number;
  /** One line for notifications and the inbox, for example "2 x Dell U2723 monitor". */
  summary: string;
  /** Front end link of the subject. */
  link: string;
}

export interface StepRef {
  approvalId: string;
  stepOrder: number;
  approverId: string;
  approverType: ApproverType;
}

export interface DecisionContext {
  approval: StepRef;
  /** The user who made the decision (a delegate, or the Super Admin on an executive decision). */
  decidedById: string;
  /** The assigned approver a delegate acted for. */
  onBehalfOfId: string | null;
  comment: string | null;
  executive: boolean;
  /** True when the subject was approved ahead by `approvals.override`. */
  override: boolean;
  now: Date;
}

export interface ApprovalSubjectHandler {
  readonly subject: ApprovalSubject;
  /** Permission needed on top of `requests.approve` to decide this subject (for example `purchases.approve`). */
  readonly approveCode?: string;
  approveCodeFor?(type: ApproverType): string | undefined;
  /** The subject as the engine needs it, or null when it does not exist. Read-only, never locks. */
  load(subjectId: string): Promise<ApprovalSubjectInfo | null>;
  /**
   * Takes the row lock of the subject (`SELECT ... FOR UPDATE`) before the engine touches its approval rows. The subject
   * service takes the same lock first when it cancels or changes the subject, so a decision and a cancel never deadlock;
   * whichever comes second sees the result of the first (optional, but a subject that can be cancelled should implement it).
   */
  lock?(subjectId: string): Promise<void>;
  /** The chain is saved: put the subject in its pending state and remember the current step. */
  onSubmitted(info: ApprovalSubjectInfo, currentStep: number): Promise<void>;
  /** Another step became the current one (optional bookkeeping, for example `Request.currentStep`). */
  onStepActivated?(info: ApprovalSubjectInfo, stepOrder: number): Promise<void>;
  /** Last step approved, or an executive override. Set the subject APPROVED and apply its side effects. */
  onApproved(info: ApprovalSubjectInfo, ctx: DecisionContext): Promise<void>;
  /** A step was rejected. Set the subject REJECTED, store the reason, notify the requester. */
  onRejected(info: ApprovalSubjectInfo, ctx: DecisionContext): Promise<void>;
}

/** One registry per application: subject modules register their handler in `onModuleInit`. */
@Injectable()
export class ApprovalSubjectRegistry {
  private readonly handlers = new Map<ApprovalSubject, ApprovalSubjectHandler>();

  register(handler: ApprovalSubjectHandler): void {
    this.handlers.set(handler.subject, handler);
  }

  /** The handler of a subject, or undefined when its module is not loaded. */
  find(subject: ApprovalSubject): ApprovalSubjectHandler | undefined {
    return this.handlers.get(subject);
  }

  get(subject: ApprovalSubject): ApprovalSubjectHandler {
    const h = this.handlers.get(subject);
    if (!h) throw new Error(`no ApprovalSubjectHandler registered for ${subject}`);
    return h;
  }

  subjects(): ApprovalSubject[] {
    return [...this.handlers.keys()];
  }
}

export const LIVE_STATUSES: readonly ApprovalStatus[] = ['PENDING', 'ESCALATED'];
