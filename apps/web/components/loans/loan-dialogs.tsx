'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { z } from 'zod';
import { DialogForm, optionsOf } from '@/components/assets/dialog-form';
import { UserField } from '@/components/assets/pickers';
import { DATE_RE, reason } from '@/components/assets/schema-parts';
import { ReportLostDialog } from '@/components/disposals/report-lost-dialog';
import { SelectField, TextField, TextareaField } from '@/components/forms/form';
import { notify } from '@/components/ui';
import { CONDITIONS, WIPE_METHODS, loansApi, type Loan, type PoolModel } from '@/lib/api/loans';

const refresh = (qc: ReturnType<typeof useQueryClient>) => Promise.all([qc.invalidateQueries({ queryKey: ['loans'] }), qc.invalidateQueries({ queryKey: ['my-items'] })]);
const optionalDate = z.string().regex(DATE_RE, 'Use a date').or(z.literal('')).optional();

export function usePool() {
  return useQuery({ queryKey: ['loans', 'pool'], queryFn: loansApi.pool, staleTime: 15_000 });
}

// ---- checkout ------------------------------------------------------------------------------------------------

const checkoutSchema = z.object({
  assetId: z.string().min(1, 'Choose the asset'),
  borrowerId: z.string().min(1, 'Choose the borrower'),
  conditionOut: z.enum(CONDITIONS),
  dueAt: optionalDate,
  note: z.string().max(1000).optional(),
});

export function CheckoutDialog({ open, onOpenChange, models, itemModelId }: { open: boolean; onOpenChange: (o: boolean) => void; models: PoolModel[]; itemModelId?: string }) {
  const qc = useQueryClient();
  const assets = models
    .filter((m) => !itemModelId || m.itemModelId === itemModelId)
    .flatMap((m) => m.availableAssets.map((a) => ({ value: a.id, label: `${a.tag}  ${m.name}`, condition: a.condition })));
  return (
    <DialogForm
      open={open}
      onOpenChange={onOpenChange}
      title="Check out a pool asset"
      description="The due date follows the loan period unless you set one. The borrower stays accountable until it is checked in."
      schema={checkoutSchema}
      defaultValues={{ assetId: assets[0]?.value ?? '', borrowerId: '', conditionOut: 'GOOD', dueAt: '', note: '' }}
      submitLabel="Check out"
      successMessage="Asset checked out"
      onSubmit={async (v) => {
        await loansApi.checkout({ assetId: v.assetId, borrowerId: v.borrowerId, conditionOut: v.conditionOut, dueAt: v.dueAt || undefined, note: v.note || undefined });
        await refresh(qc);
      }}
    >
      <SelectField name="assetId" label="Asset" required placeholder="Choose a free pool asset" options={assets} />
      <UserField name="borrowerId" label="Borrower" required />
      <SelectField name="conditionOut" label="Condition out" required options={optionsOf(CONDITIONS)} />
      <TextField name="dueAt" label="Due date" type="date" className="max-w-48" hint="Leave empty for the standard loan period." />
      <TextareaField name="note" label="Note" rows={2} maxLength={1000} />
    </DialogForm>
  );
}

// ---- return ----------------------------------------------------------------------------------------------------

const returnSchema = z.object({
  conditionIn: z.enum(CONDITIONS),
  dataWipeMethod: z.enum(['', ...WIPE_METHODS]).optional(),
  note: z.string().max(1000).optional(),
});

export function ReturnLoanDialog({ loan, onClose }: { loan: Loan | null; onClose: () => void }) {
  const qc = useQueryClient();
  const router = useRouter();
  return (
    <DialogForm
      open={!!loan}
      onOpenChange={(o) => !o && onClose()}
      title={loan ? `Check in ${loan.assetTag}` : 'Check in'}
      description={loan ? `${loan.itemModel.name}, borrowed by ${loan.borrower.name}. A damaged device goes to repair and a ticket opens.` : undefined}
      schema={returnSchema}
      defaultValues={{ conditionIn: 'GOOD', dataWipeMethod: '', note: '' }}
      submitLabel="Check in"
      onSubmit={async (v, form) => {
        if (!loan) return;
        const damaged = v.conditionIn === 'DAMAGED' || v.conditionIn === 'MISSING_PARTS';
        if (loan.requiresDataWipe && !damaged && !v.dataWipeMethod) {
          form.setError('dataWipeMethod', { message: 'Record how the device was wiped' });
          throw new Error('wipe record missing');
        }
        const r = await loansApi.returnLoan(loan.id, {
          conditionIn: v.conditionIn,
          lineStatus: damaged ? 'RETURNED_DAMAGED' : 'RETURNED',
          note: v.note || undefined,
          dataWipeMethod: v.dataWipeMethod || undefined,
        });
        if (r.offeredReservations.length) notify.success(`Offered to ${r.offeredReservations.length === 1 ? 'the first person' : 'the queue'} waiting`);
        else notify.success(r.maintenanceTicket ? 'Asset checked in and repair ticket opened' : 'Asset checked in');
        await refresh(qc);
        if (r.maintenanceTicket) router.push(`/tickets/${r.maintenanceTicket.id}`);
      }}
    >
      <SelectField name="conditionIn" label="Condition in" required options={optionsOf(CONDITIONS)} />
      {loan?.requiresDataWipe && (
        <SelectField
          name="dataWipeMethod"
          label="Data wipe"
          placeholder="Choose the wipe method"
          options={optionsOf(WIPE_METHODS.filter((m) => m !== 'NOT_APPLICABLE'))}
          hint="Required before the asset can go back to the pool, unless it is damaged. It can also be recorded afterwards."
        />
      )}
      <TextareaField name="note" label="Note" rows={2} maxLength={1000} hint="Required when parts are missing." />
    </DialogForm>
  );
}

export function WipeDialog({ loan, onClose }: { loan: Loan | null; onClose: () => void }) {
  const qc = useQueryClient();
  return (
    <DialogForm
      open={!!loan}
      onOpenChange={(o) => !o && onClose()}
      title={loan ? `Record the wipe of ${loan.assetTag}` : 'Record wipe'}
      description="The next loan of this asset waits for the record."
      schema={z.object({ dataWipeMethod: z.enum(WIPE_METHODS) })}
      defaultValues={{ dataWipeMethod: 'CLEAR' }}
      submitLabel="Record wipe"
      successMessage="Wipe recorded"
      onSubmit={async (v) => {
        if (!loan) return;
        await loansApi.recordWipe(loan.id, v);
        await refresh(qc);
      }}
    >
      <SelectField name="dataWipeMethod" label="Method" required options={optionsOf(WIPE_METHODS.filter((m) => m !== 'NOT_APPLICABLE'))} />
    </DialogForm>
  );
}

// ---- extend, lost -----------------------------------------------------------------------------------------------

export function ExtendDialog({ loan, onClose }: { loan: Loan | null; onClose: () => void }) {
  const qc = useQueryClient();
  return (
    <DialogForm
      open={!!loan}
      onOpenChange={(o) => !o && onClose()}
      title={loan ? `Extend ${loan.assetTag}` : 'Extend'}
      description="One extension is allowed, and only when nobody is waiting for this model."
      schema={z.object({ reason: reason(500) })}
      defaultValues={{ reason: '' }}
      submitLabel="Extend loan"
      successMessage="Loan extended"
      onSubmit={async (v) => {
        if (!loan) return;
        await loansApi.extend(loan.id, v.reason);
        await refresh(qc);
      }}
    >
      <TextareaField name="reason" label="Reason" required rows={3} maxLength={500} hint="At least 10 characters." />
    </DialogForm>
  );
}

/** BR-044: the borrower confirms receipt and the condition seen (a reminder follows after two working days). */
export function AcknowledgeLoanDialog({ loanId, tag, onClose }: { loanId: string; tag: string; onClose: () => void }) {
  const qc = useQueryClient();
  return (
    <DialogForm
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Acknowledge ${tag}`}
      description="Confirm you received the device and tell us the condition you saw."
      schema={z.object({ condition: z.enum(CONDITIONS), note: z.string().max(1000).optional() })}
      defaultValues={{ condition: 'GOOD' as (typeof CONDITIONS)[number], note: '' }}
      submitLabel="Acknowledge"
      successMessage={`${tag} acknowledged`}
      onSubmit={async (v) => {
        await loansApi.acknowledge(loanId, { condition: v.condition, ...(v.note ? { note: v.note } : {}) });
        await Promise.all([refresh(qc), qc.invalidateQueries({ queryKey: ['waiting'] })]);
        onClose();
      }}
    >
      <SelectField name="condition" label="Condition on receipt" options={optionsOf(CONDITIONS)} required />
      <TextareaField name="note" label="Note" rows={2} maxLength={1000} hint="Optional. For example a scratch or a missing charger." />
    </DialogForm>
  );
}

export function MarkLostDialog({ loan, onClose }: { loan: Loan | null; onClose: () => void }) {
  const qc = useQueryClient();
  return (
    <DialogForm
      open={!!loan}
      onOpenChange={(o) => !o && onClose()}
      title={loan ? `Report ${loan.assetTag} lost` : 'Report lost'}
      description="The loan moves to the lost review. The asset stays on loan until a reviewer confirms the loss."
      destructive
      schema={z.object({ reason: reason(500) })}
      defaultValues={{ reason: '' }}
      submitLabel="Report lost"
      successMessage="Sent to the lost review"
      onSubmit={async (v) => {
        if (!loan) return;
        await loansApi.markLost(loan.id, v.reason);
        await refresh(qc);
      }}
    >
      <TextareaField name="reason" label="What happened" required rows={3} maxLength={500} hint="At least 10 characters." />
    </DialogForm>
  );
}

// ---- lost review -----------------------------------------------------------------------------------------------

export function ResolveLostDialog({ loan, outcome, onClose }: { loan: Loan | null; outcome: 'FOUND' | 'WRITE_OFF'; onClose: () => void }) {
  const qc = useQueryClient();
  if (outcome === 'WRITE_OFF') {
    if (!loan) return null;
    return (
      <ReportLostDialog
        asset={{ id: loan.assetId, tag: loan.assetTag }}
        onClose={onClose}
        description="Confirm the loss to take the asset out of the loan pool and send the write-off to the borrower's line manager and Finance."
        submitLabel="Confirm loss and request write-off"
        submit={async ({ reason: note, ...details }) => {
          const result = await loansApi.resolveLost(loan.id, { outcome, note, ...details });
          if (result.pendingDisposalId) return { id: result.pendingDisposalId };
        }}
      />
    );
  }
  return (
    <DialogForm
      open={!!loan}
      onOpenChange={(o) => !o && onClose()}
      title={loan ? `Mark found: ${loan.assetTag}` : 'Mark found'}
      description="The loan closes and the asset returns to stock."
      schema={z.object({ note: reason(1000), conditionIn: z.enum(CONDITIONS) })}
      defaultValues={{ note: '', conditionIn: 'GOOD' }}
      submitLabel="Mark found"
      successMessage="Marked found"
      onSubmit={async (v) => {
        if (!loan) return;
        await loansApi.resolveLost(loan.id, { outcome, note: v.note, conditionIn: v.conditionIn });
        await refresh(qc);
      }}
    >
      <TextareaField name="note" label="Note" required rows={3} maxLength={1000} hint="At least 10 characters. Kept in the audit trail." />
      <SelectField name="conditionIn" label="Condition when found" required options={optionsOf(CONDITIONS)} />
    </DialogForm>
  );
}

// ---- reserve ---------------------------------------------------------------------------------------------------

const reserveSchema = z.object({
  itemModelId: z.string().min(1, 'Choose the asset model'),
  neededFrom: optionalDate,
  neededUntil: optionalDate,
  userId: z.string().optional(),
  note: z.string().max(1000).optional(),
});

export function ReserveDialog({ open, onOpenChange, models, itemModelId, manage }: { open: boolean; onOpenChange: (o: boolean) => void; models: PoolModel[]; itemModelId?: string; manage: boolean }) {
  const qc = useQueryClient();
  return (
    <DialogForm
      open={open}
      onOpenChange={onOpenChange}
      title="Reserve a pool asset"
      description="You join the queue for the model. When one is back and wiped, the first in the queue gets it held for two working days."
      schema={reserveSchema}
      defaultValues={{ itemModelId: itemModelId ?? models.find((m) => m.available === 0)?.itemModelId ?? models[0]?.itemModelId ?? '', neededFrom: '', neededUntil: '', userId: '', note: '' }}
      submitLabel="Join the queue"
      successMessage="You are in the queue"
      onSubmit={async (v) => {
        await loansApi.reserve({
          itemModelId: v.itemModelId,
          neededFrom: v.neededFrom || undefined,
          neededUntil: v.neededUntil || undefined,
          userId: v.userId || undefined,
          note: v.note || undefined,
        });
        await refresh(qc);
      }}
    >
      <SelectField
        name="itemModelId"
        label="Model"
        required
        options={models.map((m) => ({ value: m.itemModelId, label: `${[m.manufacturer, m.name].filter(Boolean).join(' ')} (${m.available} free, ${m.waiting} waiting)` }))}
      />
      {manage && <UserField name="userId" label="For someone else" hint="Leave empty to queue for yourself." />}
      <div className="grid grid-cols-2 gap-3">
        <TextField name="neededFrom" label="Needed from" type="date" hint="Optional. A later date books the asset ahead." />
        <TextField name="neededUntil" label="Needed until" type="date" />
      </div>
      <TextareaField name="note" label="Note" rows={2} maxLength={1000} />
    </DialogForm>
  );
}
