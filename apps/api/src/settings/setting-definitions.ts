import { z } from 'zod';

/** Setting.valueType (SRS 4.3 Setting). */
export type SettingValueType = 'number' | 'money' | 'boolean' | 'string' | 'userId' | 'json';

export interface SettingDefinition {
  key: string;
  valueType: SettingValueType;
  /** Settings screen section (Setting.group). */
  group: string;
  description: string;
  /** Default value. Null means "no default: set by the seed" (approver positions). */
  default: unknown;
  /** Returned by GET /settings/public. */
  public: boolean;
  /** May be overridden per category (categoryId). */
  categoryOverride: boolean;
  /** Extra validation on top of the type, for lists and bounds. Defaults to the type's schema. */
  schema?: z.ZodType;
}

const uuid = z.string().uuid();
/** Money: a non-negative number with at most two decimals, stored as a JSON number (PKR unless stated). */
const money = z
  .number()
  .finite()
  .min(0)
  .refine((n) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-6, 'at most two decimal places');
const nonNegInt = z.number().int().min(0);
const posInt = z.number().int().min(1);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'YYYY-MM-DD');
const weekday = z.enum(['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN']);

export function typeSchema(t: SettingValueType): z.ZodType {
  switch (t) {
    case 'number':
      return z.number().finite();
    case 'money':
      return money;
    case 'boolean':
      return z.boolean();
    case 'string':
      return z.string().max(500);
    case 'userId':
      return uuid;
    case 'json':
      return z.union([z.array(z.unknown()), z.record(z.string(), z.unknown())]);
  }
}

const d = (
  key: string,
  valueType: SettingValueType,
  group: string,
  def: unknown,
  description: string,
  o: Partial<Pick<SettingDefinition, 'public' | 'categoryOverride' | 'schema'>> = {},
): SettingDefinition => ({
  key,
  valueType,
  group,
  default: def,
  description,
  public: o.public ?? false,
  categoryOverride: o.categoryOverride ?? false,
  schema: o.schema,
});

const dayList = z.array(posInt.or(nonNegInt)).min(1).max(20);

/**
 * Every key the application reads (SRS 4.3 Setting keys) with its default. Services read these keys and
 * never hold the numbers as constants (NFR-MNT-10). The seed writes the defaults through SettingsService.
 * Category overrides are enabled for the keys the SRS names plus the per-asset policy keys.
 */
export const SETTING_DEFINITIONS: readonly SettingDefinition[] = [
  // Approver positions (user ids; defaults are set by the seed from the demo roster)
  d('approver.financeHead', 'userId', 'approvals', null, 'Finance head approver position (POSITION FINANCE_HEAD).'),
  d('approver.cto', 'userId', 'approvals', null, 'CTO approver position.'),
  d('approver.ceo', 'userId', 'approvals', null, 'CEO approver position.'),
  d('approver.fallback', 'userId', 'approvals', null, 'Fallback approver when no rule matches or an approver is unavailable (BR-013).'),
  d('asset.threshold', 'money', 'assets', 10000, 'Value above which an item is an asset, or it has a serial (BR-109). PKR.', { public: true, categoryOverride: true }),
  d('approval.reminderDays', 'number', 'approvals', 2, 'Working days before the first approval reminder (BR-011).', { schema: nonNegInt }),
  d('approval.escalationDays', 'number', 'approvals', 4, 'Working days before escalation (BR-012).', { schema: posInt }),
  d('ntf.showBanner', 'boolean', 'approvals', true, 'Show approvers a banner on every page while they hold an approval step older than the escalation threshold (FR-NTF-022).'),
  d('approval.rejectMinChars', 'number', 'approvals', 10, 'Minimum length of a rejection reason (BR-016).', { schema: z.number().int().min(10).max(1000) }),
  d('delegation.maxDays', 'number', 'approvals', 90, 'Longest delegation window in days.', { schema: posInt }),
  d('urgent.maxValue', 'money', 'approvals', 50000, 'Urgent requests under this value may be fulfilled before approval (BR-025). PKR.'),
  d('urgent.flagCount', 'number', 'approvals', 3, 'Urgent requests in the window above which a requester is highlighted (BR-028).', { schema: posInt }),
  d('urgent.flagDays', 'number', 'approvals', 30, 'Window in days for urgent.flagCount.', { schema: posInt }),
  d('loan.periodWorkingDays', 'number', 'loans', 5, 'Loan period in working days (BR-030).', { public: true, categoryOverride: true, schema: posInt }),
  d('loan.maxExtensions', 'number', 'loans', 1, 'Extensions allowed per loan (BR-031).', { schema: z.number().int().min(0).max(3) }),
  d('loan.extensionWorkingDays', 'number', 'loans', 5, 'Length of one extension in working days.', { schema: posInt }),
  d('loan.overdueLadder', 'json', 'loans', [1, 3, 7, 14], 'Overdue working days that trigger borrower, manager, Admin and lost-review actions (BR-037 to BR-040).', {
    schema: z.array(posInt).length(4),
  }),
  d('kit.default', 'string', 'employees', '', 'Id of the kit used when a joiner has no department or role kit (FR-CFG-021). Leave empty for none.', {
    schema: z.union([z.literal(''), z.string().uuid()]),
  }),
  d('loan.holdWorkingDays', 'number', 'loans', 2, 'Days a returned pool asset is held for the first person in the queue (BR-033).', { schema: nonNegInt }),
  d('loan.maxActivePerUser', 'number', 'loans', 1, 'Active loans one person may hold (BR-035).', { schema: posInt }),
  d('loan.ackReminderDays', 'number', 'loans', 2, 'Working days before a handover acknowledgement reminder (BR-044, BR-048).', { schema: posInt }),
  d('stock.adjustApprovalAmount', 'money', 'stock', 5000, 'Adjustment value above which approval is needed (BR-086). PKR.'),
  d('stock.adjustApprovalPercent', 'number', 'stock', 10, 'Adjustment percent of stock above which approval is needed.', { schema: z.number().min(0).max(100) }),
  d('stock.reverseWindowDays', 'number', 'stock', 30, 'Days after a receipt or issue within which it can be reversed (FR-STK-027).', { schema: posInt }),
  d('stock.expiryAlertDays', 'number', 'stock', 30, 'Days before expiry that expiring stock is listed (BR-094).', { schema: posInt }),
  d('alert.warrantyDays', 'number', 'alerts', 30, 'Days before warranty end for the alert (BR-116).', { categoryOverride: true, schema: posInt }),
  d('alert.renewalDays', 'json', 'alerts', [30, 7], 'Days before renewal for license alerts (BR-104).', { schema: dayList }),
  d('license.renewalApprovalAmount', 'money', 'licenses', 500000, 'Annual license cost, converted to PKR, at or above which a renewal needs the Finance head (FR-LIC-016).'),
  d('license.reclaimDays', 'number', 'licenses', 60, 'Days without use after which a seat is listed as a reclaim candidate.', { schema: posInt }),
  d('license.reclaimNoticeDays', 'number', 'licenses', 7, 'Days the holder has to answer a reclaim notice before IT gets a revoke task.', { schema: posInt }),
  d('repair.replaceRatio', 'number', 'maintenance', 0.5, 'Repair cost to book value ratio above which retirement is recommended.', { schema: z.number().min(0).max(10) }),
  d('ticket.autoCloseDays', 'number', 'maintenance', 3, 'Days after RESOLVED before a ticket closes by itself (FR-MNT-021).', { schema: nonNegInt }),
  d('ticket.reopenDays', 'number', 'maintenance', 7, 'Days after RESOLVED or CLOSED within which a ticket can be reopened (FR-MNT-022).', { schema: posInt }),
  d('loss.reportHours', 'number', 'loss', 24, 'Hours within which a loss or damage report is on time (BR-074).', { schema: posInt }),
  d('loss.hrReviewCount', 'number', 'loss', 2, 'Losses by one employee in the window that go to HR review (BR-078).', { schema: posInt }),
  d('loss.hrReviewMonths', 'number', 'loss', 12, 'Window in months for loss.hrReviewCount.', { schema: posInt }),
  d('clearance.reminderDaysBefore', 'number', 'people', 5, 'Working days before the last working day for the first clearance alert (BR-063).', { schema: posInt }),
  d('clearance.signoffRoles', 'json', 'people', ['IT_ASSET_MANAGER', 'ADMIN_STORE'], 'Roles that sign off clearance (BR-058).', { schema: z.array(z.string().min(1).max(40)).min(1) }),
  d('retention.auditYears', 'number', 'retention', 7, 'Years the audit log is kept (BR-154).', { schema: z.number().int().min(1).max(50) }),
  d('security.twoPersonAdminChange', 'boolean', 'security', true, 'A change to the SYSTEM_ADMIN or SUPER_ADMIN role needs a second, different person to confirm (BR-165, BR-186).'),
  d('audit.reasonMinLength', 'number', 'security', 10, 'Minimum characters of a mandatory reason (BR-163).', { schema: z.number().int().min(10).max(1000) }),
  d('database.planLimitGb', 'number', 'system', 0.5, 'Storage limit of the database plan, in GB, for a managed cloud database. The status screen shows the size against it. 0 means no limit.', {
    schema: z.number().min(0).max(100000),
  }),
  d('audit.breakResponseWorkingDays', 'number', 'security', 1, 'Working days to explain a broken audit chain (BR-174).', { schema: posInt }),
  d('retention.leaverAnonymiseYears', 'number', 'retention', 3, 'Years after the last working day before anonymisation (BR-152).', { schema: posInt }),
  d('retention.notificationReadDays', 'number', 'retention', 180, 'Days after reading before a notification is deleted. Unread ones go after 365 days.', { schema: posInt }),
  d('retention.jobRunMonths', 'number', 'retention', 12, 'Months a JobRun row is kept.', { schema: posInt }),
  d('fx.usdToPkr', 'number', 'finance', 280, 'Default USD to PKR rate offered on new USD licenses (BR-106).', { schema: z.number().positive() }),
  d('calendar.weekend', 'json', 'calendar', ['SAT', 'SUN'], 'Non-working weekdays.', { public: true, schema: z.array(weekday).max(7) }),
  d('calendar.holidays', 'json', 'calendar', [], 'List of holiday dates (YYYY-MM-DD) excluded from working days.', { public: true, schema: z.array(date) }),
  // Keys the SRS reads outside the table in 4.3 (defaults from the places that mention them)
  d('attach.maxPerOwner', 'number', 'attachments', 20, 'Attachments allowed per owner record.', { schema: posInt }),
  d('auth.refreshGraceSeconds', 'number', 'security', 10, 'Seconds a rotated refresh token is still accepted (parallel tabs).', { schema: z.number().int().min(0).max(60) }),
  d('security.loginMaxPerEmail', 'number', 'security', 5, 'Failed logins per 15 minutes per email and IP pair before 429 (NFR-SEC-06).', { schema: posInt }),
  d('security.loginMaxPerIp', 'number', 'security', 20, 'Failed logins per 15 minutes per IP before 429 (NFR-SEC-06).', { schema: posInt }),
  d('security.lockoutFailures', 'number', 'security', 10, 'Failed logins in 30 minutes that lock the account (NFR-SEC-07).', { schema: z.number().int().min(2) }),
  d('security.lockoutMinutes', 'number', 'security', 15, 'Length of the account lockout in minutes (admin accounts use an increasing delay up to this value).', { schema: posInt }),
  d('security.resetTokenMinutes', 'number', 'security', 30, 'Life of a password reset link in minutes (NFR-SEC-09).', { schema: posInt }),
  d('security.tempPasswordHours', 'number', 'security', 72, 'Life of a generated temporary password in hours.', { schema: posInt }),
  d('session.idleMinutes', 'number', 'security', 30, 'Idle minutes after which a refresh is refused.', { schema: posInt }),
  d('import.maxRows', 'number', 'import', 5000, 'Rows allowed in one CSV import.', { schema: posInt }),
  d('import.retentionDays', 'number', 'import', 14, 'Days an import batch file is kept by import-cleanup.', { schema: posInt }),
  d('po.priceTolerancePercent', 'number', 'purchasing', 5, 'Allowed percentage above the approved gross total before a new approval is required.', { schema: z.number().min(0).max(100) }),
  d('contract.alertDays', 'number', 'alerts', 14, 'Days before a contract ends to alert HR and the manager.', { schema: posInt }),
  d('purchase.quotesRequiredAbove', 'money', 'purchasing', 100000, 'Gross amount at or above which 3 quotes are required (PKR).'),
  d('purchase.shortCloseApprovalAmount', 'money', 'purchasing', 50000, 'Short-close value above which the Finance head must approve (PKR).'),
  d('assignment.voidWindowHours', 'number', 'assets', 24, 'Hours in which an assignment may be voided.', { schema: posInt }),
  // FR-MDS-014: default currency and company time zone, read from Setting (key names chosen here)
  d('company.currency', 'string', 'company', 'PKR', 'Default currency (ISO 4217).', { public: true, schema: z.string().regex(/^[A-Z]{3}$/) }),
  d('company.timeZone', 'string', 'company', 'Asia/Karachi', 'Company time zone (IANA).', { public: true, schema: z.string().min(1).max(60) }),
];

const BY_KEY = new Map(SETTING_DEFINITIONS.map((s) => [s.key, s]));

export function findDefinition(key: string): SettingDefinition | undefined {
  return BY_KEY.get(key);
}

/** Validates a value against the key's schema (FR-MDS-012). Returns the parsed value or the issues. */
export function validateSettingValue(def: SettingDefinition, value: unknown): { ok: true; value: unknown } | { ok: false; message: string } {
  const type = typeSchema(def.valueType).safeParse(value);
  if (!type.success) return { ok: false, message: `${def.key} must be a ${def.valueType}: ${type.error.issues[0]?.message ?? 'invalid'}` };
  if (def.schema) {
    const extra = def.schema.safeParse(value);
    if (!extra.success) return { ok: false, message: `${def.key}: ${extra.error.issues.map((i) => i.message).join('; ')}` };
    return { ok: true, value: extra.data };
  }
  return { ok: true, value: type.data };
}
