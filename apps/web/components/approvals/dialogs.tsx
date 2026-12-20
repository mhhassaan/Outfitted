'use client';

import { useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { UserField } from '@/components/assets/pickers';
import { DialogForm } from '@/components/assets/dialog-form';
import { TextField, TextareaField } from '@/components/forms/form';
import { clean, reason } from '@/components/assets/schema-parts';
import { approvalsApi } from '@/lib/api/requests';
import { plural } from '@/lib/utils';
import { DateText } from '@/components/ui';

/** A decision changes the inbox, the request, the dashboard counts and (for adjustments) stock. */
export function useRefreshWorkflow() {
  const qc = useQueryClient();
  return () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: ['approvals'] }),
      qc.invalidateQueries({ queryKey: ['requests'] }),
      qc.invalidateQueries({ queryKey: ['stock'] }),
      ...['purchases', '/purchase-requests', '/purchase-orders', 'purchase-requests', 'purchase-orders', 'disposals', 'assets', 'loans', 'tickets'].map((key) =>
        qc.invalidateQueries({ queryKey: [key] }),
      ),
      qc.invalidateQueries({ queryKey: ['waiting'] }),
    ]);
}

export interface StepRef {
  id: string;
  stepOrder: number;
  approverName: string | null;
}

interface Base {
  approvalId: string;
  /** "Request 123" or similar, for the title. */
  subject: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDone?: () => void;
}

const approveSchema = z.object({ comment: z.string().max(1000, 'At most 1,000 characters').optional() });

export function ApproveDialog({ approvalId, subject, open, onOpenChange, onDone, inPlaceOf, writeOff }: Base & { writeOff?: boolean; inPlaceOf?: string | null }) {
  const refresh = useRefreshWorkflow();
  return (
    <DialogForm
      open={open}
      onOpenChange={onOpenChange}
      title={`Approve ${subject}`}
      description={inPlaceOf ? `You are deciding in place of ${inPlaceOf}. This is recorded in the audit log.` : undefined}
      schema={writeOff ? z.object({ comment: reason() }) : approveSchema}
      defaultValues={{ comment: '' }}
      submitLabel="Approve"
      successMessage="Approved"
      onSubmit={async (v) => {
        await approvalsApi.approve(approvalId, v.comment?.trim() || undefined);
        await refresh();
        onDone?.();
      }}
    >
      <TextareaField name="comment" label={writeOff ? 'Reason' : 'Comment'} rows={3} maxLength={1000} hint={writeOff ? 'Explain the write-off in at least 10 characters.' : 'Optional.'} />
    </DialogForm>
  );
}

const rejectSchema = z.object({ comment: reason() });

export function RejectDialog({ approvalId, subject, open, onOpenChange, onDone }: Base) {
  const refresh = useRefreshWorkflow();
  return (
    <DialogForm
      open={open}
      onOpenChange={onOpenChange}
      title={`Reject ${subject}`}
      description="The requester sees this reason."
      schema={rejectSchema}
      defaultValues={{ comment: '' }}
      submitLabel="Reject"
      destructive
      successMessage="Rejected"
      onSubmit={async (v) => {
        await approvalsApi.reject(approvalId, v.comment);
        await refresh();
        onDone?.();
      }}
    >
      <TextareaField name="comment" label="Reason" required rows={3} maxLength={1000} hint="At least 10 characters." />
    </DialogForm>
  );
}

const delegateSchema = z.object({ delegateId: z.string().min(1, 'Choose who should decide'), endsAt: z.string().optional() });

export function DelegateDialog({ approvalId, subject, open, onOpenChange, onDone }: Base) {
  const refresh = useRefreshWorkflow();
  return (
    <DialogForm
      open={open}
      onOpenChange={onOpenChange}
      title={`Delegate ${subject}`}
      description="The delegate can decide this step until the end date. Leave it empty for the end of the next working day."
      schema={delegateSchema}
      defaultValues={{ delegateId: '', endsAt: '' }}
      submitLabel="Delegate"
      successMessage="Delegated"
      onSubmit={async (v) => {
        await approvalsApi.delegate(approvalId, { delegateId: v.delegateId, ...clean({ endsAt: v.endsAt ? new Date(`${v.endsAt}T23:59:59+05:00`).toISOString() : undefined }) });
        await refresh();
        onDone?.();
      }}
    >
      <UserField name="delegateId" label="Delegate to" required />
      <TextField name="endsAt" label="Until" type="date" hint="Optional." className="max-w-48" />
    </DialogForm>
  );
}

const overrideSchema = z.object({ reason: z.string().trim().min(10, 'Give a reason of at least 10 characters').max(1000, 'At most 1,000 characters') });

/** SCR-81. The step list shows what will be skipped, the counter keeps the reason within 10 to 1,000 characters. */
export function OverrideDialog({ approvalId, subject, open, onOpenChange, onDone, skipped = [], requester }: Base & { skipped?: StepRef[]; requester?: string | null }) {
  const refresh = useRefreshWorkflow();
  return (
    <DialogForm
      open={open}
      onOpenChange={onOpenChange}
      title={`Executive override of ${subject}`}
      description={
        <>The request is approved now and the remaining steps are skipped. {requester ? `${requester} and the` : 'The'} skipped approvers are told, and the override is recorded in the audit log.</>
      }
      banner={
        skipped.length > 0 ? (
          <div className="rounded-control border border-warning-border bg-warning-bg px-3 py-2 text-[13px] text-warning-fg">
            <p className="font-medium">{plural(skipped.length, 'step')} will be skipped</p>
            <ul className="mt-1 list-disc pl-4">
              {skipped.map((s) => (
                <li key={s.id}>
                  Step {s.stepOrder}: {s.approverName ?? 'Approver'}
                </li>
              ))}
            </ul>
          </div>
        ) : undefined
      }
      schema={overrideSchema}
      defaultValues={{ reason: '' }}
      submitLabel="Confirm override"
      destructive
      successMessage="Override recorded"
      onSubmit={async (v) => {
        await approvalsApi.override(approvalId, v.reason);
        await refresh();
        onDone?.();
      }}
    >
      <TextareaField name="reason" label="Reason" required rows={4} maxLength={1000} hint="10 to 1,000 characters." />
    </DialogForm>
  );
}

export function StepWhen({ iso }: { iso: string | null }) {
  return iso ? <DateText value={iso} withTime /> : <span className="text-fg-subtle">-</span>;
}
