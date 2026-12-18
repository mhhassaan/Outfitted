'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';
import { useCan } from '@/lib/session';

const TABS = [
  { href: '/audit', label: 'Audit log', exact: true },
  { href: '/audit/custody', label: 'Custody lookup' },
  { href: '/audit/verify', label: 'Chain verification' },
  { href: '/settings/admin-changes', label: 'Admin changes', perm: 'users.manage' },
];

/** Links between the audit screens (SCR-56, 77, 78, 82). */
export function AuditNav() {
  const path = usePathname();
  const admin = useCan('users.manage');
  return (
    <nav aria-label="Audit screens" className="-mt-2 mb-4 flex gap-1 overflow-x-auto border-b border-border">
      {TABS.filter((t) => !t.perm || admin).map((t) => {
        const active = t.exact ? path === t.href : path.startsWith(t.href);
        return (
          <Link
            key={t.href}
            href={t.href}
            aria-current={active ? 'page' : undefined}
            className={cn(
              '-mb-px h-9 shrink-0 border-b-2 border-transparent px-3 text-[13px] leading-9 font-medium text-fg-muted hover:text-fg',
              'aria-[current=page]:border-accent aria-[current=page]:text-fg',
            )}
          >
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
