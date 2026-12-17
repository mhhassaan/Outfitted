'use client';

import { Bell, LogOut, Menu as MenuIcon, Search, User } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { DropdownMenu, IconButton, Tooltip } from '@/components/ui';
import type { Me } from '@/lib/api/types';
import { can, useSignOut } from '@/lib/session';
import { ThemeToggle } from './theme-toggle';

export function initials(name: string): string {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase())
      .join('') || '?'
  );
}

/** Search with `/` to focus (UI-002). It goes to the asset list when the user may read assets, otherwise opens the command menu. */
export function TopBar({ me, onOpenNav, onOpenCommand }: { me: Me; onOpenNav: () => void; onOpenCommand: () => void }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState('');
  const signOut = useSignOut();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      e.preventDefault();
      input.current?.focus();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
  const canAssets = can(me, 'assets.read');
  return (
    <header className="sticky top-0 z-30 flex h-12 shrink-0 items-center gap-2 border-b border-border bg-surface px-3">
      <IconButton label="Open menu" className="sm:hidden" onClick={onOpenNav}>
        <MenuIcon className="size-4" aria-hidden />
      </IconButton>
      <form
        role="search"
        className="relative max-w-md flex-1"
        onSubmit={(e) => {
          e.preventDefault();
          if (!q.trim()) return;
          if (canAssets) router.push(`/assets?q=${encodeURIComponent(q.trim())}`);
          else onOpenCommand();
        }}
      >
        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-fg-subtle" aria-hidden />
        <input
          ref={input}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          aria-label="Search"
          placeholder={canAssets ? 'Search assets by tag, serial or name' : 'Search'}
          className="h-8 w-full rounded-control border border-border bg-surface-2 pr-8 pl-8 text-[13px] transition-colors placeholder:text-fg-subtle focus-visible:bg-surface"
        />
        <kbd className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 rounded border border-border px-1.5 text-[11px] text-fg-subtle" aria-hidden>
          /
        </kbd>
      </form>
      <div className="ml-auto flex items-center gap-1">
        <button
          type="button"
          onClick={onOpenCommand}
          className="press hidden h-8 items-center gap-1.5 rounded-control border border-border px-2 text-xs text-fg-muted hover:bg-surface-2 md:flex"
          aria-label="Open command menu"
        >
          Commands <kbd className="rounded border border-border px-1 text-[11px]">Ctrl K</kbd>
        </button>
        <Tooltip label="Notifications">
          <IconButton label="Notifications" onClick={() => router.push('/notifications')}>
            <Bell className="size-4" aria-hidden />
          </IconButton>
        </Tooltip>
        <ThemeToggle />
        <DropdownMenu
          trigger={
            <button
              type="button"
              aria-label={`Account menu for ${me.user.name}`}
              className="press ml-1 flex size-8 shrink-0 items-center justify-center rounded-full bg-accent-soft text-xs font-semibold text-fg"
            >
              {initials(me.user.name)}
            </button>
          }
          entries={[
            { key: 'profile', label: me.user.name, icon: <User />, href: '/profile' },
            { key: 'pw', label: 'Change password', href: '/profile/password' },
            'separator',
            { key: 'out', label: 'Sign out', icon: <LogOut />, onSelect: () => void signOut() },
          ]}
        />
      </div>
    </header>
  );
}
