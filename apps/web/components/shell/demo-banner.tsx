'use client';

import { useQuery } from '@tanstack/react-query';
import { FlaskConical } from 'lucide-react';
import { authApi } from '@/lib/api/auth';

/** Demo accounts exist only when the API runs with DEMO_MODE outside production (UI-023). */
export function useDemoAccounts() {
  return useQuery({ queryKey: ['auth', 'demo-accounts'], queryFn: () => authApi.demoAccounts(), staleTime: Infinity, retry: false });
}

export function DemoBanner() {
  const { data } = useDemoAccounts();
  if (!data) return null;
  return (
    <div role="status" className="flex items-center justify-center gap-2 border-b border-warning-border bg-warning-bg px-3 py-1 text-xs font-medium text-warning-fg">
      <FlaskConical className="size-3.5" aria-hidden />
      Demo data. Everything here is synthetic.
    </div>
  );
}
