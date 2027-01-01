'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { LogoMark } from '@/components/brand/logo';
import { endAuthTransition, useAuthTransition } from '@/lib/auth-transition';

const MIN_SHOWN_MS = 450; // never a flash: even a fast sign in shows the screen long enough to read
const GIVE_UP_MS = 12_000; // a failed navigation must not trap the user behind the overlay

/**
 * Full-screen branded screen between login and the app (both ways). It fades in over 160 ms, stays until the new page is
 * in place, then fades out over 240 ms. Opacity only, so reduced motion keeps it (the logo pulse stops).
 */
export function AuthTransition() {
  const { kind, startedAt, fromPath } = useAuthTransition();
  const path = usePathname();
  const last = useRef<'in' | 'out'>('in');
  if (kind) last.current = kind;
  const shown = kind !== null;

  useEffect(() => {
    if (!kind) return;
    const giveUp = setTimeout(endAuthTransition, GIVE_UP_MS);
    if (path === fromPath) return () => clearTimeout(giveUp);
    const wait = Math.max(0, MIN_SHOWN_MS - (Date.now() - startedAt));
    const done = setTimeout(endAuthTransition, wait);
    return () => {
      clearTimeout(giveUp);
      clearTimeout(done);
    };
  }, [kind, path, fromPath, startedAt]);

  return (
    <div role="status" aria-live="polite" data-show={shown || undefined} aria-hidden={!shown} className="auth-transition fixed inset-0 z-[90] flex flex-col items-center justify-center gap-5 bg-bg">
      <LogoMark className="auth-transition-mark size-12 text-accent" />
      <p className="text-sm text-fg-muted">{last.current === 'in' ? 'Signing you in…' : 'Signing you out…'}</p>
      <div className="h-0.5 w-40 overflow-hidden rounded-full bg-surface-2">
        <div className={shown ? 'nav-progress h-full rounded-full bg-accent' : 'h-full w-0'} />
      </div>
    </div>
  );
}
