'use client';

import { useEffect } from 'react';

/**
 * Warns before the tab is closed or reloaded while a form is dirty (UI-018). In-app navigation is guarded by
 * `<UnsavedChangesGuard>` (components/forms), which intercepts link clicks and asks with a dialog.
 */
export function useBeforeUnload(dirty: boolean): void {
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [dirty]);
}
