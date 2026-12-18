'use client';

import { useQuery } from '@tanstack/react-query';
import { ShieldAlert } from 'lucide-react';
import Link from 'next/link';
import { auditApi } from '@/lib/api/audit';
import { useCan } from '@/lib/session';

/** Red banner while the audit hash chain has an open break (SCR-78, BR-174). Renders nothing for people who cannot read it, or while the chain is intact. */
export function ChainBanner() {
  const can = useCan('audit.read');
  const q = useQuery({ queryKey: ['audit', 'verify'], queryFn: () => auditApi.verifyStatus(), enabled: can, staleTime: 60_000, retry: false });
  if (!can || q.data?.status !== 'BROKEN') return null;
  return (
    <div role="alert" className="mb-4 flex flex-wrap items-center gap-2 rounded-control border border-danger bg-danger-bg px-3 py-2 text-[13px] text-danger-fg">
      <ShieldAlert className="size-4 shrink-0" aria-hidden />
      <span className="font-semibold">The audit trail failed its tamper check.</span>
      <span>{q.data.breaks[0] ? `First break at sequence ${q.data.breaks[0].sequence}.` : 'A break is open.'}</span>
      <Link href="/audit/verify" className="font-medium underline">
        See the verification result
      </Link>
    </div>
  );
}
