import { Injectable } from '@nestjs/common';

/** What an applier receives when a pending change is confirmed (or applied at once when the rule is skipped). */
export interface AdminChangeToApply {
  id: string;
  type: 'APPROVAL_RULE';
  /** The proposer, and the person whose confirmation applies the change (null when the two-person rule was skipped). */
  requestedById: string;
  confirmedById: string | null;
  reason: string;
  /** Whatever the proposing endpoint stored, for example `{ operation: 'create', rule: {...} }`. */
  payload: Record<string, unknown>;
}

/**
 * Hook for change types owned by later modules. The approval-rules module registers an applier for
 * APPROVAL_RULE at start-up (`registry.register('APPROVAL_RULE', applier)`), proposes through
 * `PendingAdminChangeService.propose({ type: 'APPROVAL_RULE', ... })` and receives `apply` inside the confirm
 * transaction: it writes the rule and its own audit row (`approvalrule.*`) using PrismaService.client.
 */
export interface AdminChangeApplier {
  apply(change: AdminChangeToApply): Promise<void>;
}

@Injectable()
export class AdminChangeApplierRegistry {
  private readonly appliers = new Map<string, AdminChangeApplier>();

  register(type: 'APPROVAL_RULE', applier: AdminChangeApplier): void {
    this.appliers.set(type, applier);
  }

  get(type: string): AdminChangeApplier | undefined {
    return this.appliers.get(type);
  }
}
