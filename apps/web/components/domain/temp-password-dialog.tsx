'use client';

import { Check, Copy, ShieldAlert } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button, Dialog } from '@/components/ui';

/**
 * One-time temporary password (SCR-101, UI-027). The password lives only in the caller's state while the dialog is open;
 * it is never stored, never put in a URL and cleared when the dialog closes. Without `password` the dialog says it was sent by email.
 */
export function TempPasswordDialog({ open, onClose, name, password }: { open: boolean; onClose: () => void; name: string; password?: string | null }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!open) setCopied(false);
  }, [open]);
  const copy = async () => {
    if (!password) return;
    try {
      await navigator.clipboard.writeText(password);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={password ? `Temporary password for ${name}` : `Account ready for ${name}`}
      description={password ? 'Give this to the person in a secure way. They must change it when they first sign in.' : undefined}
      footer={
        <Button variant="primary" onClick={onClose}>
          Done
        </Button>
      }
    >
      {password ? (
        <div className="flex flex-col gap-3">
          <div className="flex items-center gap-2">
            <code data-testid="temp-password" className="min-w-0 flex-1 break-all rounded-control border border-border-strong bg-surface-2 px-3 py-2 font-mono text-sm select-all">
              {password}
            </code>
            <Button onClick={() => void copy()} leftIcon={copied ? <Check className="size-3.5" aria-hidden /> : <Copy className="size-3.5" aria-hidden />}>
              {copied ? 'Copied' : 'Copy'}
            </Button>
          </div>
          <p role="note" className="flex items-start gap-2 rounded-control bg-warning-bg p-2 text-[13px] text-warning-fg">
            <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>This is shown once. It is not stored and cannot be shown again. If it is lost, reset the password.</span>
          </p>
        </div>
      ) : (
        <p className="text-[13px] text-fg-muted">Sent by email. No password is shown here.</p>
      )}
    </Dialog>
  );
}
