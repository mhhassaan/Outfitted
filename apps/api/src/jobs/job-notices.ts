import type { NotificationType, Prisma } from '@prisma/client';

/** Preferences are a flat map of notification types to opt-out flags (SRS 4.3, FR-NTF-017). */
export function optedOut(prefs: Prisma.JsonValue, type: NotificationType): boolean {
  return prefs !== null && typeof prefs === 'object' && !Array.isArray(prefs) && prefs[type] === false;
}
