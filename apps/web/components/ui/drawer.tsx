'use client';

import { Dialog as BaseDialog } from '@base-ui/react/dialog';
import { X } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { IconButton } from './button';

export interface DrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: ReactNode;
  side?: 'right' | 'left' | 'bottom';
  children?: ReactNode;
  footer?: ReactNode;
  className?: string;
  /** Hide the visual title (still announced). Used by the navigation drawer. */
  hideTitle?: boolean;
}

const sideClass = {
  right: 'inset-y-0 right-0 w-[min(28rem,100vw)] border-l',
  left: 'inset-y-0 left-0 w-[min(18rem,85vw)] border-r',
  bottom: 'inset-x-0 bottom-0 max-h-[85dvh] rounded-t-card border-t',
} as const;

/** Side sheet (bottom sheet on phones when `side="bottom"`). 200 ms ease-out slide, interruptible. */
export function Drawer({ open, onOpenChange, title, description, side = 'right', children, footer, className, hideTitle }: DrawerProps) {
  return (
    <BaseDialog.Root open={open} onOpenChange={onOpenChange}>
      <BaseDialog.Portal>
        <BaseDialog.Backdrop className="overlay-backdrop fixed inset-0 z-50" />
        <BaseDialog.Popup data-side={side} className={cn('sheet-popup fixed z-50 flex flex-col border-border bg-surface shadow-[var(--shadow-float)] outline-none', sideClass[side], className)}>
          <div className={cn('flex items-start justify-between gap-3 border-b border-border px-4 py-3', hideTitle && 'sr-only')}>
            <div className="min-w-0">
              <BaseDialog.Title className="text-base font-semibold">{title}</BaseDialog.Title>
              {description && <BaseDialog.Description className="mt-0.5 text-[13px] text-fg-muted">{description}</BaseDialog.Description>}
            </div>
            <BaseDialog.Close render={<IconButton label="Close" size="sm" />}>
              <X className="size-4" aria-hidden />
            </BaseDialog.Close>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
          {footer && <div className="flex justify-end gap-2 border-t border-border px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">{footer}</div>}
        </BaseDialog.Popup>
      </BaseDialog.Portal>
    </BaseDialog.Root>
  );
}
