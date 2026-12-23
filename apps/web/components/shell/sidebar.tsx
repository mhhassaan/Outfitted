'use client';

import { LogoMark } from '@/components/brand/logo';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ChevronRight } from 'lucide-react';
import { useState } from 'react';
import type { MenuEntry } from '@/lib/api/types';
import { cn } from '@/lib/utils';
import { Tooltip } from '@/components/ui';
import { FALLBACK_ICON, NAV_ICONS } from './nav-icons';
import { groupMenu } from './nav-groups';

/** Active entry: the longest menu path that prefixes the current path, so /employees/contracts does not light up Employees. */
export function activeKey(menu: MenuEntry[], pathname: string): string | null {
  let best: MenuEntry | null = null;
  for (const m of menu) if ((pathname === m.path || pathname.startsWith(`${m.path}/`)) && (!best || m.path.length > best.path.length)) best = m;
  return best?.key ?? null;
}

const STORAGE = 'outfitted.nav.open';

function readOpen(): string[] {
  if (typeof window === 'undefined') return ['work'];
  try {
    const v = JSON.parse(window.localStorage.getItem(STORAGE) ?? 'null');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : ['work'];
  } catch {
    return ['work'];
  }
}

/** Menu from GET /auth/me (UI-001, UI-005), in collapsible sections. Labels show on desktop and in the drawer, icons only on tablet. */
export function NavList({ menu, compact, onNavigate }: { menu: MenuEntry[]; compact?: boolean; onNavigate?: () => void }) {
  const pathname = usePathname();
  const active = activeKey(menu, pathname);
  const { top, sections } = groupMenu(menu);
  const [open, setOpen] = useState<string[]>(readOpen);
  const toggle = (id: string) =>
    setOpen((cur) => {
      const next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
      try {
        window.localStorage.setItem(STORAGE, JSON.stringify(next));
      } catch {
        /* storage is optional */
      }
      return next;
    });

  const item = (m: MenuEntry) => {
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
          'aria-[current=page]:bg-accent-soft aria-[current=page]:font-semibold aria-[current=page]:text-fg [&[aria-current=page]_svg]:text-accent',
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
  };

  return (
    <nav aria-label="Main" className="flex flex-col gap-0.5 p-2">
      {top.map(item)}
      {sections.map((s) => {
        const hasActive = s.entries.some((e) => e.key === active);
        // The section of the current page stays open, so the user always sees where they are.
        const expanded = compact || hasActive || open.includes(s.id);
        const panel = `nav-sec-${s.id}`;
        return (
          <div key={s.id} className={cn(compact ? 'mt-1 border-t border-border pt-1' : 'mt-3.5')}>
            {!compact && (
              <button
                type="button"
                aria-expanded={expanded}
                aria-controls={panel}
                disabled={hasActive}
                onClick={() => toggle(s.id)}
                className="press flex h-6 w-full items-center gap-2 rounded-control px-2.5 text-[11px] font-semibold tracking-wider text-fg-subtle uppercase hover:text-fg disabled:cursor-default disabled:hover:text-fg-subtle"
              >
                <span>{s.label}</span>
                <span className="h-px flex-1 bg-border" aria-hidden />
                <span className="font-medium tracking-normal tabular-nums" aria-label={`${s.entries.length} pages`}>
                  {s.entries.length}
                </span>
                <ChevronRight className={cn('size-3.5 shrink-0 transition-transform duration-150', expanded && 'rotate-90')} aria-hidden />
              </button>
            )}
            {expanded && (
              <div id={panel} className={cn('flex flex-col gap-0.5', !compact && 'mt-0.5')}>
                {s.entries.map(item)}
              </div>
            )}
          </div>
        );
      })}
    </nav>
  );
}

export function Brand({ compact }: { compact?: boolean }) {
  return (
    <Link href="/dashboard" className="flex h-12 items-center gap-2 px-4 font-semibold tracking-tight" aria-label="Outfitted IMS, dashboard">
      <LogoMark className="size-7 text-accent" />
      <span className={cn(compact && 'sr-only')}>Outfitted</span>
    </Link>
  );
}
