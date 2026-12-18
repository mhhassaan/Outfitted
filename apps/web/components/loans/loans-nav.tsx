'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';

const LINKS = [
  { href: '/loans', label: 'Pool' },
  { href: '/loans/reservations', label: 'Reservations' },
  { href: '/loans/calendar', label: 'Calendar' },
  { href: '/loans/lost-review', label: 'Lost review' },
];

/** Sub navigation of the loans area (SCR-22, 23, 106, 110). */
export function LoansNav() {
  const path = usePathname();
  const active = [...LINKS].sort((a, b) => b.href.length - a.href.length).find((l) => path === l.href || path.startsWith(`${l.href}/`))?.href;
  return (
    <nav aria-label="Loans" className="mb-4 flex flex-wrap gap-1">
      {LINKS.map((l) => (
        <Link
          key={l.href}
          href={l.href}
          aria-current={active === l.href ? 'page' : undefined}
          className={cn(
            'rounded-control px-2.5 py-1 text-[13px] font-medium text-fg-muted transition-colors duration-100 hover:bg-surface-2 hover:text-fg',
            active === l.href && 'bg-accent-soft text-fg',
          )}
        >
          {l.label}
        </Link>
      ))}
    </nav>
  );
}
