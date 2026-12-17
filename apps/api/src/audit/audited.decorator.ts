import { SetMetadata } from '@nestjs/common';
import { AuditActionName, isCatalogueAction } from './audit-actions';

export const AUDITED_KEY = 'audit.action';

/**
 * Marks a mutating route (POST, PUT, PATCH, DELETE) with its catalogue action (FR-AUD-028). A name outside
 * the catalogue throws when the class is loaded, so the app (and the route inventory test) fails at once.
 * The service still writes the row itself; this is the declaration the CI inventory test reads.
 */
export const Audited = (action: AuditActionName) => {
  if (!isCatalogueAction(action)) throw new Error(`@Audited("${action}"): not in the audit catalogue (SRS 3.14.1)`);
  return SetMetadata(AUDITED_KEY, action);
};
