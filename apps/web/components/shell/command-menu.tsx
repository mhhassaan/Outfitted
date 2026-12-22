'use client';

import { Dialog as BaseDialog } from '@base-ui/react/dialog';
import { Command } from 'cmdk';
import { CornerDownLeft, History, LogOut, Moon, PackagePlus, PlusCircle, ScanLine, Search, Sun, User, KeyRound, type LucideIcon } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useTheme } from 'next-themes';
import { useEffect, useMemo, useState } from 'react';
import type { Me, MenuEntry } from '@/lib/api/types';
import { can, useSignOut } from '@/lib/session';
import { changeTheme } from '@/lib/theme-transition';
import { groupMenu } from './nav-groups';
import { FALLBACK_ICON, NAV_ICONS } from './nav-icons';

const TAG = /^[A-Za-z]{2,5}(-[A-Za-z0-9]{2,8}){1,3}$/;
const RECENT = 'outfitted.cmd.recent';

/** Words people type for a screen that its label does not hold. */
const KEYWORDS: Record<string, string[]> = {
  waiting: ['inbox', 'todo', 'tasks', 'pending'],
  'my-items': ['laptop', 'devices', 'equipment', 'assigned', 'mine'],
  'my-requests': ['request status', 'orders'],
  approvals: ['approve', 'sign off', 'reject'],
  fulfilment: ['queue', 'issue items', 'fulfil'],
  assets: ['inventory', 'equipment', 'devices', 'tag', 'serial', 'monitor', 'laptop'],
  loans: ['borrow', 'lend', 'loaner', 'reservation'],
  employees: ['staff', 'people', 'team', 'onboarding', 'offboarding'],
  contracts: ['expiring', 'renewal'],
  clearances: ['exit', 'leaving', 'offboarding'],
  licenses: ['software', 'subscription', 'seats'],
  stock: ['consumables', 'stationery', 'supplies', 'receive', 'count'],
  tickets: ['repair', 'maintenance', 'broken', 'fix', 'support'],
  purchases: ['buy', 'orders', 'vendor', 'procurement', 'spend'],
  disposals: ['dispose', 'scrap', 'write off', 'retire'],
  imports: ['csv', 'upload', 'bulk'],
  reports: ['export', 'summary', 'analytics'],
  notifications: ['alerts', 'bell'],
  audit: ['history', 'log', 'custody', 'who changed'],
  settings: ['config', 'categories', 'users', 'roles', 'locations', 'vendors'],
  system: ['status', 'jobs', 'health'],
  dashboard: ['home', 'overview'],
};

interface Action {
  id: string;
  label: string;
  hint: string;
  icon: LucideIcon;
  keywords: string[];
  run: () => void;
}

function readRecent(): string[] {
  try {
    const v = JSON.parse(window.localStorage.getItem(RECENT) ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, 4) : [];
  } catch {
    return [];
  }
}

/**
 * Cmd/Ctrl+K. Opens with no animation (used hundreds of times a day). Shows the user's recent screens and quick actions
 * first, then every screen in the same sections as the sidebar. Typing an asset tag offers a direct search.
 */
export function CommandMenu({ me, menu, open, onOpenChange }: { me: Me; menu: MenuEntry[]; open: boolean; onOpenChange: (o: boolean) => void }) {
  const router = useRouter();
  const signOut = useSignOut();
  const { resolvedTheme, setTheme } = useTheme();
  const [query, setQuery] = useState('');
  const [recent, setRecent] = useState<string[]>([]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        onOpenChange(!open);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onOpenChange]);
  useEffect(() => {
    if (open) setRecent(readRecent());
    else setQuery('');
  }, [open]);

  const go = (href: string, key?: string) => {
    if (key) {
      try {
        window.localStorage.setItem(RECENT, JSON.stringify([key, ...readRecent().filter((k) => k !== key)].slice(0, 4)));
      } catch {
        /* storage is optional */
      }
    }
    onOpenChange(false);
    router.push(href);
  };

  const { sections } = useMemo(() => groupMenu(menu), [menu]);
  const dashboard = menu.find((m) => m.key === 'dashboard');
  const byKey = useMemo(() => new Map(menu.map((m) => [m.key, m])), [menu]);
  const recentEntries = recent.map((k) => byKey.get(k)).filter((m): m is MenuEntry => !!m);

  // Only actions the user may use appear (the API still checks every call).
  const actions: Action[] = [
    { id: 'new-request', label: 'New request', hint: 'Ask for equipment or supplies', icon: PlusCircle, keywords: ['create', 'order', 'need', 'ask'], run: () => go('/requests/new') },
    ...(can(me, 'assets.write') ? [{ id: 'new-asset', label: 'Add an asset', hint: 'Register new equipment', icon: PackagePlus, keywords: ['create', 'register'], run: () => go('/assets/new') }] : []),
    { id: 'scan', label: 'Scan a label', hint: 'Open the QR scanner', icon: ScanLine, keywords: ['qr', 'camera', 'barcode'], run: () => go('/scan') },
    ...(can(me, 'stock.issue')
      ? [{ id: 'issue-stock', label: 'Issue stock', hint: 'Give consumables to an employee', icon: PackagePlus, keywords: ['give', 'hand out', 'stationery'], run: () => go('/stock/issue') }]
      : []),
    { id: 'password', label: 'Change my password', hint: 'Account', icon: KeyRound, keywords: ['security'], run: () => go('/profile/password') },
    { id: 'profile', label: 'My profile', hint: 'Account', icon: User, keywords: ['account', 'sessions', 'notification settings'], run: () => go('/profile') },
    {
      id: 'theme',
      label: resolvedTheme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme',
      hint: 'Appearance',
      icon: resolvedTheme === 'dark' ? Sun : Moon,
      keywords: ['dark mode', 'light mode', 'appearance'],
      run: () => {
        changeTheme(() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark'));
        onOpenChange(false);
      },
    },
    {
      id: 'signout',
      label: 'Sign out',
      hint: 'Account',
      icon: LogOut,
      keywords: ['logout', 'log out'],
      run: () => {
        onOpenChange(false);
        void signOut();
      },
    },
  ];

  const q = query.trim();
  const screen = (m: MenuEntry, prefix = '') => {
    const Icon = NAV_ICONS[m.key] ?? FALLBACK_ICON;
    return (
      <Command.Item key={prefix + m.key} value={`${prefix}${m.label}`} keywords={KEYWORDS[m.key]} onSelect={() => go(m.path, m.key)} className="cmd-item">
        <span className="cmd-icon">
          <Icon className="size-4" aria-hidden />
        </span>
        <span className="truncate">{m.label}</span>
      </Command.Item>
    );
  };
  return (
    <BaseDialog.Root open={open} onOpenChange={onOpenChange}>
      <BaseDialog.Portal>
        <BaseDialog.Backdrop className="fixed inset-0 z-50 bg-[var(--overlay)]" />
        <BaseDialog.Popup
          aria-label="Command menu"
          className="cmd-popup fixed top-[11vh] left-1/2 z-50 w-[calc(100vw-2rem)] max-w-[44rem] -translate-x-1/2 overflow-hidden rounded-card border border-border bg-surface outline-none"
        >
          <BaseDialog.Title className="sr-only">Command menu</BaseDialog.Title>
          <Command label="Command menu" loop>
            <div className="flex items-center gap-3 border-b border-border px-4">
              <Search className="size-5 shrink-0 text-accent" aria-hidden />
              <Command.Input
                value={query}
                onValueChange={setQuery}
                placeholder="Search screens and actions, or type an asset tag…"
                className="h-14 w-full bg-transparent text-base outline-none placeholder:text-fg-subtle"
              />
              <kbd className="cmd-kbd">Esc</kbd>
            </div>
            <Command.List className="max-h-[min(30rem,62vh)] overflow-y-auto p-2">
              <Command.Empty className="px-3 py-6 text-center text-[13px] text-fg-muted">
                Nothing found for “{q}”.
                {can(me, 'assets.read') && <span className="mt-1 block text-fg-subtle">Press Enter on an asset tag to search assets.</span>}
              </Command.Empty>
              {q && (
                <Command.Group heading="Search">
                  <Command.Item forceMount value={`search-assets ${q}`} onSelect={() => go(`/assets?q=${encodeURIComponent(q)}`)} className="cmd-item">
                    <span className="cmd-icon">
                      <Search className="size-4" aria-hidden />
                    </span>
                    <span className="truncate">
                      {TAG.test(q) ? 'Find asset ' : 'Search assets for '}
                      <span className="font-mono">{TAG.test(q) ? q.toUpperCase() : `“${q}”`}</span>
                    </span>
                  </Command.Item>
                </Command.Group>
              )}
              {!q && recentEntries.length > 0 && (
                <Command.Group heading="Recent">
                  {recentEntries.map((m) => (
                    <Command.Item key={`recent-${m.key}`} value={`recent ${m.label}`} onSelect={() => go(m.path, m.key)} className="cmd-item">
                      <span className="cmd-icon">
                        <History className="size-4" aria-hidden />
                      </span>
                      <span className="truncate">{m.label}</span>
                    </Command.Item>
                  ))}
                </Command.Group>
              )}
              <Command.Group heading="Quick actions">
                {actions.map((a) => (
                  <Command.Item key={a.id} value={a.label} keywords={[...a.keywords, a.hint]} onSelect={a.run} className="cmd-item">
                    <span className="cmd-icon">
                      <a.icon className="size-4" aria-hidden />
                    </span>
                    <span className="truncate">{a.label}</span>
                    <span className="ml-auto hidden truncate text-xs text-fg-subtle sm:inline">{a.hint}</span>
                  </Command.Item>
                ))}
              </Command.Group>
              {dashboard && <Command.Group heading="Home">{screen(dashboard)}</Command.Group>}
              {sections.map((s) => (
                <Command.Group key={s.id} heading={s.label}>
                  {s.entries.map((m) => screen(m))}
                </Command.Group>
              ))}
            </Command.List>
            <div className="flex items-center gap-4 border-t border-border bg-surface-2 px-4 py-2.5 text-xs text-fg-muted" aria-hidden>
              <span className="flex items-center gap-1">
                <kbd className="cmd-kbd">↑</kbd>
                <kbd className="cmd-kbd">↓</kbd> move
              </span>
              <span className="flex items-center gap-1">
                <kbd className="cmd-kbd">
                  <CornerDownLeft className="size-3" />
                </kbd>{' '}
                open
              </span>
              <span className="ml-auto">Press / to search assets</span>
            </div>
          </Command>
        </BaseDialog.Popup>
      </BaseDialog.Portal>
    </BaseDialog.Root>
  );
}
