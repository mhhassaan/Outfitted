'use client';

import { Menu } from '@base-ui/react/menu';
import Link from 'next/link';
import type { ReactElement, ReactNode } from 'react';
import { cn } from '@/lib/utils';

export interface MenuAction {
  key: string;
  label: string;
  icon?: ReactNode;
  onSelect?: () => void;
  href?: string;
  danger?: boolean;
  disabled?: boolean;
}

export type MenuEntryDef = MenuAction | 'separator';

const itemClass =
  'flex min-h-8 cursor-default pointer-coarse:min-h-10 items-center gap-2 rounded-[5px] px-2 py-1.5 text-[13px] outline-none select-none data-[disabled]:opacity-50 data-[highlighted]:bg-accent-soft';

/** Dropdown menu of actions (row actions, user menu). Items can be links via `href`. */
export function DropdownMenu({ trigger, entries, align = 'end', className }: { trigger: ReactElement; entries: MenuEntryDef[]; align?: 'start' | 'center' | 'end'; className?: string }) {
  return (
    <Menu.Root>
      <Menu.Trigger render={trigger} />
      <Menu.Portal>
        <Menu.Positioner align={align} sideOffset={6} className="z-50 outline-none">
          <Menu.Popup className={cn('float-popup min-w-44 rounded-card border border-border bg-surface p-1 shadow-[var(--shadow-float)] outline-none', className)}>
            {entries.map((e, i) =>
              e === 'separator' ? (
                <Menu.Separator key={`sep-${i}`} className="my-1 h-px bg-border" />
              ) : (
                <Menu.Item key={e.key} disabled={e.disabled} onClick={e.onSelect} render={e.href ? <Link href={e.href} /> : undefined} className={cn(itemClass, e.danger && 'text-danger-fg')}>
                  {e.icon && <span className="text-fg-subtle [&_svg]:size-4">{e.icon}</span>}
                  {e.label}
                </Menu.Item>
              ),
            )}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
