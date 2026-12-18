'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { MenuEntry } from '@/lib/api/types';
import { cn } from '@/lib/utils';
import { Tooltip } from '@/components/ui';
import { FALLBACK_ICON, NAV_ICONS } from './nav-icons';

/** Active entry: the longest menu path that prefixes the current path, so /employees/contracts does not light up Employees. */
export function activeKey(menu: MenuEntry[], pathname: string): string | null {
  let best: MenuEntry | null = null;
  for (const m of menu) if ((pathname === m.path || pathname.startsWith(`${m.path}/`)) && (!best || m.path.length > best.path.length)) best = m;
  return best?.key ?? null;
}

/** Menu from GET /auth/me (UI-001, UI-005). Labels show on desktop and in the drawer, icons only on tablet. */
export function NavList({ menu, compact, onNavigate }: { menu: MenuEntry[]; compact?: boolean; onNavigate?: () => void }) {
  const pathname = usePathname();
  const active = activeKey(menu, pathname);
  return (
    <nav aria-label="Main" className="flex flex-col gap-0.5 p-2">
      {menu.map((m) => {
        const Icon = NAV_ICONS[m.key] ?? FALLBACK_ICON;
        const link = (
          <Link
            key={m.key}
            href={m.path}
            onClick={onNavigate}
            aria-current={active === m.key ? 'page' : undefined}
            aria-label={compact ? m.label : undefined}
            className={cn(
              'flex h-8 items-center gap-2.5 rounded-control px-2.5 text-[13px] font-medium text-fg-muted transition-colors duration-100 hover:bg-surface-2 hover:text-fg',
              'aria-[current=page]:bg-accent-soft aria-[current=page]:text-fg',
              compact && 'justify-center px-0',
            )}
          >
            <Icon className="size-4 shrink-0" aria-hidden />
            <span className={cn('truncate', compact && 'sr-only')}>{m.label}</span>
          </Link>
        );
        return compact ? (
          <Tooltip key={m.key} label={m.label} side="right">
            {link}
          </Tooltip>
        ) : (
          link
        );
      })}
    </nav>
  );
}

export function Brand({ compact }: { compact?: boolean }) {
  return (
    <Link href="/dashboard" className="flex h-12 items-center gap-2 px-4 font-semibold tracking-tight" aria-label="Outfitted IMS, dashboard">
      <span className="flex size-6 shrink-0 items-center justify-center rounded-[6px] bg-accent text-xs text-accent-fg">O</span>
      <span className={cn(compact && 'sr-only')}>Outfitted</span>
    </Link>
  );
}
