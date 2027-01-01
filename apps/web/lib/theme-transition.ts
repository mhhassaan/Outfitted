import { flushSync } from 'react-dom';

/**
 * Changes the theme with a short crossfade (View Transitions API). The browser takes a picture of the old page, the theme
 * changes at once, and the picture fades out over the live page on the compositor: no per-element colour transitions,
 * so nothing janks and nothing needs `transition: all`. Browsers without the API change the theme instantly.
 * Reduced motion keeps the fade (opacity only), see `::view-transition-*` in globals.css.
 */
export function changeTheme(apply: () => void): void {
  const start = (document as Document & { startViewTransition?: (cb: () => void) => unknown }).startViewTransition;
  if (typeof start !== 'function') {
    apply();
    return;
  }
  start.call(document, () => flushSync(apply));
}
