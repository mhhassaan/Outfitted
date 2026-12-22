'use client';

import { Dialog as BaseDialog } from '@base-ui/react/dialog';
import { X } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { cn } from '@/lib/utils';
import { Button, IconButton } from './button';
import { Field } from './field';
import { Textarea } from './input';

export interface DialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  /** Element that gets focus on open. Default: the first focusable element. */
  initialFocus?: RefObject<HTMLElement | null>;
  className?: string;
}

const popupClass =
  'dialog-popup fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 flex-col rounded-card border border-border bg-surface p-5 shadow-[var(--shadow-float)] outline-none max-sm:top-auto max-sm:bottom-0 max-sm:left-0 max-sm:w-full max-sm:max-w-none max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-b-none max-sm:border-x-0 max-sm:border-b-0 max-sm:pb-[max(1.25rem,env(safe-area-inset-bottom))]';

/** Modal dialog: traps focus, closes with Esc, 200 ms ease-out scale+fade. */
export function Dialog({ open, onOpenChange, title, description, children, footer, initialFocus, className }: DialogProps) {
  return (
    <BaseDialog.Root open={open} onOpenChange={onOpenChange}>
      <BaseDialog.Portal>
        <BaseDialog.Backdrop className="overlay-backdrop fixed inset-0 z-50" />
        <BaseDialog.Popup initialFocus={initialFocus} className={cn(popupClass, className)}>
          <div className="flex shrink-0 items-start justify-between gap-3">
            <div className="min-w-0">
              <BaseDialog.Title className="text-base font-semibold">{title}</BaseDialog.Title>
              {description && <BaseDialog.Description className="mt-1 max-w-[65ch] text-[13px] text-fg-muted">{description}</BaseDialog.Description>}
            </div>
            <BaseDialog.Close render={<IconButton label="Close" size="sm" />}>
              <X className="size-4" aria-hidden />
            </BaseDialog.Close>
          </div>
          {children && <div className="-mx-1 mt-4 min-h-0 overflow-y-auto overscroll-contain px-1">{children}</div>}
          {footer && <div className="mt-5 flex shrink-0 flex-wrap justify-end gap-2">{footer}</div>}
        </BaseDialog.Popup>
      </BaseDialog.Portal>
    </BaseDialog.Root>
  );
}

export const REASON_MIN = 10;

export interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Names the record: "Void assignment of OFT-LAP-00012?" (UI-010). */
  title: string;
  description?: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  destructive?: boolean;
  /** Show the reason field with counter; confirm stays disabled under `reasonMin` characters (UI-010, UI-026). */
  reason?: boolean;
  reasonLabel?: string;
  reasonMin?: number;
  loading?: boolean;
  onConfirm: (reason: string) => void | Promise<void>;
}

/** Confirmation. Focus starts on Cancel (UI-010). With `reason`, the field is required and counted. */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  cancelLabel = 'Cancel',
  destructive,
  reason,
  reasonLabel = 'Reason',
  reasonMin = REASON_MIN,
  loading,
  onConfirm,
}: ConfirmDialogProps) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  const [text, setText] = useState('');
  useEffect(() => {
    if (!open) setText('');
  }, [open]);
  const trimmed = text.trim();
  const short = reason && trimmed.length < reasonMin;
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      description={description}
      initialFocus={cancelRef}
      footer={
        <>
          <Button ref={cancelRef} onClick={() => onOpenChange(false)} disabled={loading}>
            {cancelLabel}
          </Button>
          <Button variant={destructive ? 'danger' : 'primary'} loading={loading} disabled={!!short} onClick={() => void onConfirm(trimmed)}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      {reason && (
        <Field label={reasonLabel} required hint={`At least ${reasonMin} characters.`}>
          {({ id, describedBy }) => (
            <>
              <Textarea id={id} aria-describedby={describedBy} value={text} onChange={(e) => setText(e.target.value)} maxLength={500} rows={3} />
              <p className="-mt-1 text-right text-xs text-fg-subtle tnum" aria-live="polite">
                <span className={cn(short ? 'text-warning-fg' : 'text-success-fg')}>{trimmed.length}</span> of {reasonMin} characters
              </p>
            </>
          )}
        </Field>
      )}
    </Dialog>
  );
}

/** Shortcut: a destructive ConfirmDialog that always asks for a written reason (reject, void, dispose, write off…). */
export function ReasonDialog(props: Omit<ConfirmDialogProps, 'reason' | 'destructive'> & { destructive?: boolean }) {
  return <ConfirmDialog destructive reason {...props} />;
}
