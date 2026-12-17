export type PendingChangeKind = 'ROLE' | 'PASSWORD_RESET' | 'SETTING' | 'APPROVAL_RULE';

export interface ProposeAdminChangeInput {
  type: PendingChangeKind;
  /** ROLE and PASSWORD_RESET: the user concerned. SETTING: the user the value points at. APPROVAL_RULE: the proposer. */
  targetUserId: string;
  /** ROLE changes: the role code and the direction. */
  roleCode?: string;
  change?: 'GRANT' | 'REVOKE';
  /** Free structured detail of the change (never a password or a token). SETTING: `{ key, value, categoryId? }`. */
  payload?: Record<string, unknown>;
  /** Mandatory reason, 10 to 1,000 characters (FR-AUD-026). */
  reason: string;
  /** The proposer. */
  requestedById: string;
}

export interface ProposedAdminChange {
  id: string;
  /** PENDING until a second person confirms; CONFIRMED when the rule was skipped and the change applied at once. */
  status: 'PENDING' | 'CONFIRMED';
  type: PendingChangeKind;
  targetUserId: string;
  expiresAt: string;
  /** True when fewer than two eligible people exist or `security.twoPersonAdminChange` is off (FR-AUD-026). */
  twoPersonSkipped: boolean;
}

/**
 * Two-person admin change (FR-AUD-026, FR-AUTH-023/029, BR-186/188). The token that UsersService and
 * SettingsService depend on; the implementation lives in the rbac module (TwoPersonAdminChangeService) and is
 * bound globally there. `propose` runs inside the caller's transaction (it joins through PrismaService.runInTx).
 */
export abstract class PendingAdminChangeService {
  abstract propose(input: ProposeAdminChangeInput): Promise<ProposedAdminChange>;
}
