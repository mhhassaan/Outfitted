'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useCan } from '@/lib/session';
import { cn } from '@/lib/utils';

const LINKS = [
  { href: '/stock', label: 'Levels', perm: 'stock.read' },
  { href: '/stock/movements', label: 'Movements', perm: 'stock.read' },
  { href: '/stock/adjustments', label: 'Adjustments', perm: ['stock.adjust', 'stock.approve'] },
  { href: '/stock/counts', label: 'Counts', perm: 'stock.count' },
];

function Item({ href, label, perm, active }: { href: string; label: string; perm: string | string[]; active: boolean }) {
  const ok = useCan(perm);
  if (!ok) return null;
  return (
    <Link
      href={href}
      aria-current={active ? 'page' : undefined}
      className={cn('rounded-control px-2.5 py-1 text-[13px] font-medium text-fg-muted transition-colors duration-100 hover:bg-surface-2 hover:text-fg', active && 'bg-accent-soft text-fg')}
    >
      {label}
    </Link>
  );
}

/** Sub navigation of the stock area, shown only for the parts the user may open. */
export function StockNav() {
  const path = usePathname();
  const active = [...LINKS].sort((a, b) => b.href.length - a.href.length).find((l) => path === l.href || path.startsWith(`${l.href}/`))?.href;
  return (
    <nav aria-label="Stock" className="mb-4 flex flex-wrap gap-1">
      {LINKS.map((l) => (
        <Item key={l.href} {...l} active={active === l.href} />
      ))}
    </nav>
  );
}
