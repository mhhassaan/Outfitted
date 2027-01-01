/**
 * Audit event catalogue, SRS 3.14.1. Fixed list in code (FR-AUD-031): a mutating endpoint whose action is
 * not here fails the coverage test (FR-AUD-028, T-26).
 *
 * Each entry is [action, reason]: 'Y' reason required (FR-AUD-013), 'N' not required, 'C' required
 * under a condition stated in the catalogue (the caller decides and passes `reason` then).
 * Groups written with a star in the catalogue ("license.*", "ticket.*") are expanded with the names
 * the notes column lists. Denied attempts (`<action>.denied`) are derived by `deniedOf` and
 * `isCatalogueAction` accepts `<catalogue action>.denied` as well as the explicit ones below.
 */
type Reason = 'Y' | 'N' | 'C';

const CATALOGUE = [
  // Access and sessions
  ['auth.login.success', 'N'],
  ['auth.login.failed', 'N'],
  ['auth.logout', 'N'],
  ['auth.password.change', 'N'],
  ['auth.password.reset', 'N'],
  ['auth.password.reset.admin', 'Y'],
  ['auth.password.first_change', 'N'],
  ['auth.session.revoke', 'C'], // Y for admin
  ['auth.account.lock', 'N'],
  ['auth.account.unlock', 'Y'],
  ['access.denied', 'N'],
  ['user.create', 'N'],
  ['user.update', 'N'],
  ['user.deactivate', 'Y'],
  ['user.bulk_department', 'Y'],
  ['user.employment.update', 'Y'],
  ['user.role.change', 'Y'],
  ['superadmin.role.grant', 'Y'],
  ['superadmin.role.revoke', 'Y'],
  ['role.permission.change', 'Y'],
  ['admin.change.request', 'Y'],
  ['admin.change.confirm', 'N'],
  ['admin.change.reject', 'Y'],
  // Assets, custody and licenses
  ['asset.create', 'N'],
  ['asset.update', 'N'],
  ['asset.acknowledge', 'N'],
  ['asset.cost.update', 'Y'],
  ['asset.status.change', 'Y'],
  ['asset.correction', 'Y'],
  ['asset.move', 'Y'],
  ['asset.move.bulk', 'Y'],
  ['asset.label.print', 'C'], // Y for a reprint
  ['assignment.create', 'N'],
  ['assignment.return', 'N'],
  ['assignment.transfer', 'Y'],
  ['assignment.void', 'Y'],
  ['loan.checkout', 'N'],
  ['loan.extend', 'Y'],
  ['loan.return', 'N'],
  ['loan.mark_lost', 'Y'],
  ['loan.resolve_lost', 'Y'],
  ['loan.overdue', 'N'],
  ['loan.wipe', 'N'],
  ['loan.reservation.create', 'N'],
  ['loan.reservation.offer', 'N'],
  ['loan.reservation.cancel', 'C'], // Y when IT cancels for someone else
  ['loan.reservation.expire', 'N'],
  ['loan.reservation.fulfil', 'N'],
  ['license.seat.assign', 'N'],
  ['license.seat.revoke', 'Y'],
  ['license.seat.lastused', 'N'],
  ['license.seat.reclaim.notice', 'N'],
  ['license.seat.reclaim.reply', 'N'],
  ['license.create', 'N'],
  ['license.update', 'N'],
  ['license.renew', 'C'], // Y for renew over limit
  ['license.renew.approve', 'N'],
  ['license.renew.reject', 'Y'],
  ['license.renew.auto', 'N'],
  ['license.archive', 'Y'],
  ['attachment.upload', 'N'],
  ['attachment.remove', 'Y'],
  ['assetaudit.open', 'N'],
  ['assetaudit.scan', 'N'],
  ['assetaudit.close', 'N'],
  // Requests, approvals and delegation
  ['request.create', 'N'],
  ['request.update', 'N'],
  ['request.submit', 'N'],
  ['request.comment', 'N'],
  ['request.cancel', 'C'], // Y when cancelled by a fulfiller from IN_FULFILMENT
  ['request.fulfil', 'N'],
  ['request.line.cancel', 'Y'],
  ['request.reserve', 'N'],
  ['request.reserve.release', 'N'],
  ['request.estimate.update', 'Y'],
  ['approval.approve', 'N'],
  ['approval.approve.executive', 'N'],
  ['approval.override', 'Y'],
  ['approval.reject', 'Y'],
  ['approval.escalate', 'N'],
  ['approval.supersede', 'N'],
  ['approval.reassign', 'N'],
  ['approval.skip', 'N'],
  ['delegation.create', 'Y'],
  ['delegation.end', 'Y'],
  // Stock
  ['stock.receive', 'N'],
  ['stock.issue', 'N'],
  ['stock.bulk_issue', 'N'],
  ['stock.transfer', 'N'],
  ['stock.reverse', 'Y'],
  ['stock.adjust.request', 'Y'],
  ['stock.adjust.apply', 'Y'],
  ['stock.adjust.reject', 'Y'],
  ['stockcount.submit', 'N'],
  ['stockcount.apply', 'Y'],
  // Maintenance, purchasing and disposal
  ['ticket.create', 'N'],
  ['ticket.status.change', 'C'], // Y for IT status changes
  ['ticket.reopen', 'Y'],
  ['ticket.autoclose', 'N'],
  ['ticket.assign', 'N'],
  ['ticket.comment', 'N'],
  ['ticket.resolve', 'N'],
  ['purchase.request.create', 'N'],
  ['purchase.request.update', 'N'],
  ['purchase.request.cancel', 'Y'],
  ['purchase.request.submit', 'N'],
  ['purchase.approve', 'N'],
  ['purchase.reject', 'Y'],
  ['purchase.order.create', 'N'],
  ['purchase.order.update', 'N'],
  ['purchase.order.issue', 'N'],
  ['purchase.order.cancel', 'Y'],
  ['purchase.quote.add', 'N'],
  ['purchase.quote.remove', 'Y'],
  ['purchase.quote.select', 'C'], // Y when not the lowest quote
  ['purchase.order.shortclose', 'Y'],
  ['purchase.order.shortclose.approve', 'N'],
  ['purchase.order.shortclose.reject', 'Y'],
  ['receipt.post', 'N'],
  ['receipt.reverse', 'Y'],
  ['vendorreturn.create', 'N'],
  ['vendorreturn.update', 'N'],
  ['vendorreturn.close', 'N'],
  ['disposal.propose', 'Y'],
  ['disposal.approve', 'N'],
  ['disposal.reject', 'Y'],
  ['disposal.wipe', 'N'],
  ['disposal.complete', 'Y'],
  ['writeoff.approve', 'Y'],
  ['writeoff.request', 'Y'],
  ['writeoff.reject', 'Y'],
  // People events
  ['employee.joiner', 'N'],
  ['employee.leaver', 'N'],
  ['employee.mover', 'N'],
  ['employee.reassign.report', 'Y'],
  ['employee.reassign.head', 'Y'],
  ['employee.reassign.ticket', 'Y'],
  ['employee.reassign.approval', 'Y'],
  ['employee.reassign.request', 'Y'],
  ['employee.reassign.reservation', 'Y'],
  ['employee.contract.expire', 'N'],
  ['clearance.signoff', 'N'],
  ['employee.anonymise', 'N'],
  // Configuration
  ['setting.update', 'Y'],
  ['customfield.create', 'N'],
  ['customfield.update', 'N'],
  ['customfield.archive', 'Y'],
  ['approvalrule.create', 'Y'],
  ['approvalrule.update', 'Y'],
  ['approvalrule.archive', 'Y'],
  ['approvalrule.step.update', 'Y'],
  ['kit.create', 'N'],
  ['kit.update', 'N'],
  ['kit.archive', 'N'],
  ['kit.item.update', 'N'],
  ['master.create', 'N'],
  ['master.update', 'N'],
  ['master.archive', 'Y'],
  ['import.dryrun', 'N'],
  ['import.run', 'N'],
  ['demo.reset', 'Y'],
  // Notification inbox
  ['notification.read', 'N'],
  ['notification.unread', 'N'],
  ['notification.read_all', 'N'],
  ['notification.unread_all', 'N'],
  ['notification.dismiss', 'N'],
  ['notification.preferences.update', 'N'],
  // Sensitive reads, exports and jobs
  ['export.csv', 'N'],
  ['report.view.sensitive', 'N'],
  ['report.year_end_snapshot', 'N'],
  ['export.pdf', 'N'],
  ['attachment.view.invoice', 'N'],
  ['employee.view.personal', 'N'],
  ['audit.view', 'N'],
  ['audit.export', 'Y'],
  ['audit.verify', 'N'],
  ['audit.anchor.export', 'N'],
  ['audit.purge', 'N'],
  ['job.run', 'N'],
  // Denied attempts listed by name in the catalogue
  ['stock.issue.denied', 'N'],
  ['license.seat.assign.denied', 'N'],
  ['approval.decide.denied', 'N'],
  ['approval.override.denied', 'N'],
  ['user.role.change.denied', 'N'],
  ['asset.status.change.denied', 'N'],
  ['assignment.create.denied', 'N'],
  ['loan.checkout.denied', 'N'],
  ['disposal.propose.denied', 'N'],
  ['admin.change.confirm.denied', 'N'],
  ['user.create.denied', 'N'],
  ['auth.password.reset.denied', 'N'],
  ['assignment.transfer.denied', 'N'],
  ['assignment.void.denied', 'N'],
  ['asset.move.denied', 'N'],
  ['receipt.reverse.denied', 'N'],
  ['stock.reverse.denied', 'N'],
  ['employee.departure.denied', 'N'],
] as const satisfies readonly (readonly [string, Reason])[];

export type AuditActionName = (typeof CATALOGUE)[number][0];

type KeyOf<S extends string> = S extends `${infer A}.${infer B}` ? `${Uppercase<A>}_${KeyOf<B>}` : Uppercase<S>;

/** `AuditAction.STOCK_ISSUE === 'stock.issue'`, `AuditAction.AUTH_LOGIN_SUCCESS === 'auth.login.success'`. */
export const AuditAction = Object.fromEntries(CATALOGUE.map(([name]) => [name.toUpperCase().replace(/\./g, '_'), name])) as { readonly [K in AuditActionName as KeyOf<K>]: K };

export const AUDIT_ACTIONS: ReadonlySet<string> = new Set(CATALOGUE.map(([n]) => n));
const REASON: ReadonlyMap<string, Reason> = new Map(CATALOGUE.map(([n, r]) => [n, r]));

export const DENIED_SUFFIX = '.denied';

/** `stock.issue` -> `stock.issue.denied`. Already denied names are returned unchanged. */
export function deniedOf(action: string): string {
  return action.endsWith(DENIED_SUFFIX) ? action : `${action}${DENIED_SUFFIX}`;
}

/** True when the action is in the catalogue, or is `<catalogue action>.denied` (the `*.denied` rule). */
export function isCatalogueAction(action: string): boolean {
  if (AUDIT_ACTIONS.has(action)) return true;
  return action.endsWith(DENIED_SUFFIX) && AUDIT_ACTIONS.has(action.slice(0, -DENIED_SUFFIX.length));
}

/** 'Y' | 'N' | 'C' for a catalogue action, undefined for an unknown one. */
export function reasonRule(action: string): Reason | undefined {
  return REASON.get(action);
}

/** True when the API must refuse the call without a reason (FR-AUD-013). Conditional actions return false. */
export function reasonRequired(action: string): boolean {
  return REASON.get(action) === 'Y';
}
