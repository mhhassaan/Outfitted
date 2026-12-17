/** Permission codes of the asset register (SRS 5.5). */
export const AssetPerm = {
  READ: 'assets.read',
  CREATE: 'assets.create',
  UPDATE: 'assets.update',
  ASSIGN: 'assets.assign',
  LABEL: 'assets.label',
  COST_READ: 'assets.cost.read',
  AUDIT: 'assets.audit',
  IMPORT: 'assets.import',
  REPORTS_FINANCE: 'reports.finance',
} as const;

/** Cost, tax, salvage, book value and depreciation are visible with assets.cost.read or reports.finance (SRS 5.2.1). */
export function canReadCost(permissions: ReadonlySet<string>): boolean {
  return permissions.has(AssetPerm.COST_READ) || permissions.has(AssetPerm.REPORTS_FINANCE);
}
