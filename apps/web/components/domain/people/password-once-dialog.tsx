'use client';

import { Check, Copy, Eye, EyeOff, Mail } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button, Dialog } from '@/components/ui';
import { notify } from '@/components/ui/toaster';

/**
 * SCR-101 / UI-027: a temporary password is shown once, masked until revealed, with a Copy button. It lives only in
 * this component's props: not in storage, not in the URL. Without a password the dialog says it was sent by email.
 */
export function PasswordOnceDialog({ open, onClose, name, password }: { open: boolean; onClose: () => void; name: string; password?: string }) {
  const [shown, setShown] = useState(false);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!open) {
      setShown(false);
      setCopied(false);
    }
  }, [open]);
  const copy = async () => {
    if (!password) return;
    try {
      await navigator.clipboard.writeText(password);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      notify.error(new Error('Could not copy. Reveal the password and copy it by hand.'));
    }
  };
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={password ? `Temporary password for ${name}` : `${name} was created`}
      description={password ? 'This is shown once. Close this dialog and it cannot be shown again.' : undefined}
      footer={
        <Button variant="primary" onClick={onClose}>
          {password ? 'I have handed it over' : 'Done'}
        </Button>
      }
    >
      {password ? (
        <div className="flex flex-col gap-3">
          <div className="flex items-center gap-2 rounded-control border border-border-strong bg-surface-2 px-3 py-2">
            <output aria-label="Temporary password" className="min-w-0 flex-1 font-mono text-[15px] tracking-wide break-all select-all">
              {shown ? password : '•'.repeat(Math.min(password.length, 20))}
            </output>
            <Button size="sm" variant="ghost" onClick={() => setShown((v) => !v)} leftIcon={shown ? <EyeOff className="size-3.5" aria-hidden /> : <Eye className="size-3.5" aria-hidden />}>
              {shown ? 'Hide' : 'Reveal'}
            </Button>
            <Button size="sm" onClick={() => void copy()} leftIcon={copied ? <Check className="size-3.5" aria-hidden /> : <Copy className="size-3.5" aria-hidden />}>
              {copied ? 'Copied' : 'Copy'}
            </Button>
          </div>
          <p className="text-[13px] text-fg-muted">The person must choose a new password at first sign-in.</p>
        </div>
      ) : (
        <p className="flex items-start gap-2 text-[13px] text-fg-muted">
          <Mail className="mt-0.5 size-4 shrink-0" aria-hidden />
          Sent by email. No password is shown here.
        </p>
      )}
    </Dialog>
  );
}
