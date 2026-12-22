'use client';

import { useRouter } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';
import { useSession } from '@/lib/session';

/**
 * A user whose only grant of `perm` is scope OWN (an employee) reaches their own records through My items, not through
 * the full register (SRS 5.1.3). The page does not render for them and the app opens My items instead.
 */
export function OwnScopeRedirect({ perm, to, children }: { perm: string; to: string; children: ReactNode }) {
  const { me } = useSession();
  const router = useRouter();
  const own = me?.permissions.find((p) => p.code === perm)?.scope === 'OWN';
  useEffect(() => {
    if (own) router.replace(to);
  }, [own, router, to]);
  return own ? null : <>{children}</>;
}
