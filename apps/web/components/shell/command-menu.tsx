'use client';

import { Dialog as BaseDialog } from '@base-ui/react/dialog';
import { Command } from 'cmdk';
import { Search } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import type { MenuEntry } from '@/lib/api/types';
import { FALLBACK_ICON, NAV_ICONS } from './nav-icons';

const TAG = /^[A-Za-z]{2,5}(-[A-Za-z0-9]{2,8}){1,3}$/;

/** Cmd/Ctrl+K. Opens with no animation (used hundreds of times a day). Jumps to any screen in the menu, or to an asset tag. */
export function CommandMenu({ menu, open, onOpenChange }: { menu: MenuEntry[]; open: boolean; onOpenChange: (o: boolean) => void }) {
  const router = useRouter();
  const [query, setQuery] = useState('');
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
    if (!open) setQuery('');
  }, [open]);

  const go = (href: string) => {
    onOpenChange(false);
    router.push(href);
  };
  const q = query.trim();
  return (
    <BaseDialog.Root open={open} onOpenChange={onOpenChange}>
      <BaseDialog.Portal>
        <BaseDialog.Backdrop className="fixed inset-0 z-50 bg-[var(--overlay)]" />
        <BaseDialog.Popup
          aria-label="Command menu"
          className="fixed top-[15vh] left-1/2 z-50 w-[calc(100vw-2rem)] max-w-xl -translate-x-1/2 overflow-hidden rounded-card border border-border bg-surface shadow-[var(--shadow-float)] outline-none"
        >
          <BaseDialog.Title className="sr-only">Command menu</BaseDialog.Title>
          <Command label="Command menu" loop>
            <div className="flex items-center gap-2 border-b border-border px-3">
              <Search className="size-4 shrink-0 text-fg-subtle" aria-hidden />
              <Command.Input
                value={query}
                onValueChange={setQuery}
                placeholder="Go to a screen or type an asset tag…"
                className="h-11 w-full bg-transparent text-sm outline-none placeholder:text-fg-subtle"
              />
              <kbd className="rounded border border-border px-1.5 text-[11px] text-fg-subtle">Esc</kbd>
            </div>
            <Command.List className="max-h-80 overflow-y-auto p-1">
              <Command.Empty className="px-3 py-6 text-center text-[13px] text-fg-muted">No matching screen.</Command.Empty>
              {TAG.test(q) && (
                <Command.Group heading="Asset">
                  <Command.Item value={`asset ${q}`} onSelect={() => go(`/assets?q=${encodeURIComponent(q)}`)} className="cmd-item">
                    <Search className="size-4" aria-hidden />
                    Find asset <span className="font-mono">{q.toUpperCase()}</span>
                  </Command.Item>
                </Command.Group>
              )}
              <Command.Group heading="Go to">
                {menu.map((m) => {
                  const Icon = NAV_ICONS[m.key] ?? FALLBACK_ICON;
                  return (
                    <Command.Item key={m.key} value={m.label} onSelect={() => go(m.path)} className="cmd-item">
                      <Icon className="size-4 text-fg-subtle" aria-hidden />
                      {m.label}
                    </Command.Item>
                  );
                })}
                <Command.Item value="profile my account" onSelect={() => go('/profile')} className="cmd-item">
                  <FALLBACK_ICON className="size-4 text-fg-subtle" aria-hidden />
                  My profile
                </Command.Item>
              </Command.Group>
            </Command.List>
          </Command>
        </BaseDialog.Popup>
      </BaseDialog.Portal>
    </BaseDialog.Root>
  );
}
