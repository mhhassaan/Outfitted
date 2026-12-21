'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { RotateCcw } from 'lucide-react';
import { useRef, useState } from 'react';
import { Button, Checkbox, Dialog, Field, Input } from '@/components/ui';
import { ApiError } from '@/lib/api/errors';
import { operationsApi } from '@/lib/api/operations';

const CONFIRMATION = 'RESET DEMO';

export function DemoReset() {
  const queryClient = useQueryClient();
  const cancelRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState('');
  const [redate, setRedate] = useState(false);
  const reset = useMutation({
    mutationFn: () => operationsApi.resetDemo(confirm, redate),
    onSuccess: () => {
      queryClient.clear();
      window.location.replace('/login?reason=demo-reset');
    },
  });
  const setDialogOpen = (next: boolean) => {
    if (reset.isPending || reset.isSuccess) return;
    setConfirm('');
    setRedate(false);
    reset.reset();
    setOpen(next);
  };
  const requestId = reset.error instanceof ApiError ? reset.error.requestId : null;

  return (
    <>
      <Button variant="danger-ghost" onClick={() => setDialogOpen(true)} leftIcon={<RotateCcw className="size-3.5" aria-hidden />}>
        Reset demo data
      </Button>
      <Dialog
        open={open}
        onOpenChange={setDialogOpen}
        title="Reset demo data?"
        description="This replaces all current demo records with the original seed data and ends active sessions."
        initialFocus={cancelRef}
        footer={
          <>
            <Button ref={cancelRef} onClick={() => setDialogOpen(false)} disabled={reset.isPending || reset.isSuccess}>
              Cancel
            </Button>
            <Button type="submit" form="demo-reset" variant="danger" loading={reset.isPending || reset.isSuccess} disabled={confirm !== CONFIRMATION}>
              Reset demo data
            </Button>
          </>
        }
      >
        <form
          id="demo-reset"
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (confirm === CONFIRMATION && !reset.isPending && !reset.isSuccess) reset.mutate();
          }}
        >
          <Field
            label="Confirmation"
            hint={
              <>
                Type <strong className="font-mono">{CONFIRMATION}</strong> to continue.
              </>
            }
            required
          >
            {({ id, describedBy }) => (
              <Input id={id} aria-describedby={describedBy} autoComplete="off" spellCheck={false} value={confirm} onChange={(event) => setConfirm(event.target.value)} disabled={reset.isPending} />
            )}
          </Field>
          <Checkbox label="Shift seeded dates to today" checked={redate} onCheckedChange={setRedate} disabled={reset.isPending} />
          {reset.error && (
            <div role="alert" className="space-y-1 rounded-control bg-danger-bg p-3 text-xs text-danger-fg">
              <p>{reset.error.message}</p>
              {requestId && (
                <p>
                  Request id <code>{requestId}</code>
                </p>
              )}
            </div>
          )}
        </form>
      </Dialog>
    </>
  );
}
