'use client';

import { usePathname, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

/**
 * Thin bar at the top of the window while a page loads. Next.js has no router events, so the bar starts on a click on an
 * in-app link and ends when the address changes. It also ends after 10 seconds, so it can never get stuck.
 */
export function NavigationProgress() {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const [phase, setPhase] = useState<'idle' | 'loading' | 'done'>('idle');
  const timers = useRef<number[]>([]);
  const clear = () => {
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
  };

  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const anchor = (event.target as Element | null)?.closest?.('a');
      if (!anchor || anchor.target === '_blank' || anchor.hasAttribute('download')) return;
      const url = new URL(anchor.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      if (url.pathname === window.location.pathname && url.search === window.location.search) return;
      clear();
      setPhase('loading');
      timers.current.push(window.setTimeout(() => setPhase('idle'), 10_000));
    };
    document.addEventListener('click', onClick, true);
    return () => {
      document.removeEventListener('click', onClick, true);
      clear();
    };
  }, []);

  useEffect(() => {
    setPhase((p) => {
      if (p !== 'loading') return p;
      clear();
      timers.current.push(window.setTimeout(() => setPhase('idle'), 300));
      return 'done';
    });
  }, [pathname, search]);

  if (phase === 'idle') return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 top-0 z-[80] h-0.5" role="progressbar" aria-label="Loading page">
      <div className={phase === 'loading' ? 'nav-progress h-full bg-accent' : 'h-full w-full bg-accent opacity-0 transition-opacity duration-300'} />
    </div>
  );
}
