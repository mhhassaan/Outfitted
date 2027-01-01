'use client';

import { Tabs as BaseTabs } from '@base-ui/react/tabs';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export interface TabItem {
  value: string;
  label: ReactNode;
  content?: ReactNode;
  disabled?: boolean;
}

/** Tabs. Controlled when `value` is given (keep it in the URL as `?tab=`, see SCR-16a). */
export function Tabs({ items, value, onValueChange, defaultValue, className }: { items: TabItem[]; value?: string; onValueChange?: (v: string) => void; defaultValue?: string; className?: string }) {
  return (
    <BaseTabs.Root value={value} defaultValue={defaultValue ?? items[0]?.value} onValueChange={(v) => onValueChange?.(v as string)} className={className}>
      <BaseTabs.List className="relative flex gap-1 overflow-x-auto border-b border-border">
        {items.map((t) => (
          <BaseTabs.Tab
            key={t.value}
            value={t.value}
            disabled={t.disabled}
            className={cn(
              'hit-slop relative -mb-px h-9 shrink-0 border-b-2 border-transparent px-3 text-[13px] font-medium text-fg-muted transition-colors duration-150 hover:text-fg',
              'data-[active]:border-accent data-[active]:text-fg disabled:opacity-50 rounded-t-control',
            )}
          >
            {t.label}
          </BaseTabs.Tab>
        ))}
      </BaseTabs.List>
      {items.map((t) =>
        t.content !== undefined ? (
          <BaseTabs.Panel key={t.value} value={t.value} className="pt-4 outline-none">
            {t.content}
          </BaseTabs.Panel>
        ) : null,
      )}
    </BaseTabs.Root>
  );
}
