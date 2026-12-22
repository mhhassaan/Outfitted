'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useCallback, useMemo, type ReactNode } from 'react';
import { authApi } from '@/lib/api/auth';
import { startAuthTransition } from '@/lib/auth-transition';
import type { Me, Scope } from '@/lib/api/types';

export const ME_KEY = ['auth', 'me'] as const;

/** Session from GET /auth/me. A 401 is handled by the API client (refresh once, then redirect to /login). */
export function useSession() {
  const q = useQuery({ queryKey: ME_KEY, queryFn: ({ signal }) => authApi.me(signal), staleTime: 60_000, retry: false });
  return { me: q.data as Me | undefined, isLoading: q.isLoading, error: q.error, refetch: q.refetch };
}

const RANK: Record<Scope, number> = { OWN: 1, TEAM: 2, ALL: 3 };

/** Pure check, usable outside components. `scope` is the minimum scope required (default: any). */
export function can(me: Pick<Me, 'permissions'> | undefined, code: string | string[], scope?: Scope): boolean {
  if (!me) return false;
  const codes = Array.isArray(code) ? code : [code];
  return me.permissions.some((p) => codes.includes(p.code) && (!scope || RANK[p.scope] >= RANK[scope]));
}

/** `useCan('assets.read')`, `useCan(['a','b'])` for any-of, `useCan('assets.update', 'TEAM')` for a minimum scope. UI hint only: the API decides (UI-004). */
export function useCan(code: string | string[], scope?: Scope): boolean {
  const { me } = useSession();
  return useMemo(() => can(me, code, scope), [me, code, scope]);
}

/** Hides children without the permission. Pass `fallback` to show something else (for example a disabled button). */
export function Can({ perm, scope, children, fallback = null }: { perm: string | string[]; scope?: Scope; children: ReactNode; fallback?: ReactNode }) {
  return useCan(perm, scope) ? <>{children}</> : <>{fallback}</>;
}

export function useSignOut() {
  const qc = useQueryClient();
  const router = useRouter();
  return useCallback(async () => {
    startAuthTransition('out'); // the screen stays up until /login is in place
    try {
      await authApi.logout();
    } finally {
      qc.clear();
      router.replace('/login');
      router.refresh();
    }
  }, [qc, router]);
}
