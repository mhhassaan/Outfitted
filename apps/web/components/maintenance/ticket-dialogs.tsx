'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { DialogForm, optionsOf } from '@/components/assets/dialog-form';
import { useLookup, VendorField } from '@/components/assets/pickers';
import { ComboboxField, SelectField, SwitchField, TextField, TextareaField } from '@/components/forms/form';
import { api } from '@/lib/api/client';
import { rec, str, text, toPage } from '@/lib/api/normalize';
import { PRIORITIES, ticketsApi, type TicketDetail, type UpdateTicketInput } from '@/lib/api/tickets';
import { sentenceCase } from '@/lib/utils';

const MONEY = /^\d{1,12}(\.\d{1,2})?$/;
const money = z.string().trim().regex(MONEY, 'Use digits with up to two decimals').or(z.literal(''));
const hours = z
  .string()
  .trim()
  .regex(/^\d{1,6}(\.\d{1,2})?$/, 'Use hours, for example 6.5')
  .or(z.literal(''));
const WIPE = ['CLEAR', 'PURGE', 'DESTROY', 'NOT_APPLICABLE'] as const;

export type TicketDialog = null | 'edit' | 'vendor' | 'resolve' | 'close' | 'loaner';

/** Refreshes the ticket page, the queue and the asset after a ticket action. */
export function useRefreshTicket(id: string) {
  const qc = useQueryClient();
  return async (data?: TicketDetail) => {
    if (data) qc.setQueryData(['tickets', 'detail', id], data);
    await Promise.all([qc.invalidateQueries({ queryKey: ['tickets'] }), qc.invalidateQueries({ queryKey: ['assets'] }), qc.invalidateQueries({ queryKey: ['my-items'] })]);
  };
}

const num = (v: string | undefined) => (v && v.trim() !== '' ? v.trim() : undefined);

// ---- triage: assignee, vendor, claim, costs ---------------------------------------------------------------------------

const editSchema = z.object({
  assigneeId: z.string(),
  priority: z.enum(PRIORITIES),
  diagnosis: z.string().trim().max(4000),
  warrantyClaim: z.boolean(),
  warrantyClaimRef: z.string().trim().max(80),
  partsCost: money,
  labourCost: money,
  downtimeHours: hours,
});

export function EditDialog({ t, open, onOpenChange }: { t: TicketDetail; open: boolean; onOpenChange: (o: boolean) => void }) {
  const refresh = useRefreshTicket(t.id);
  const assignees = useQuery({ queryKey: ['tickets', 'assignees'], queryFn: ticketsApi.assignees, staleTime: 60_000, enabled: open });
  return (
    <DialogForm
      open={open}
      onOpenChange={onOpenChange}
      title={`Update ${t.displayNumber}`}
      description="Diagnosis, assignee, warranty claim and the cost of the work."
      schema={editSchema}
      defaultValues={{
        assigneeId: t.assignee?.id ?? '',
        priority: t.priority,
        diagnosis: t.diagnosis ?? '',
        warrantyClaim: t.warrantyClaim,
        warrantyClaimRef: t.warrantyClaimRef ?? '',
        partsCost: t.partsCost && t.partsCost !== '0.00' ? t.partsCost : '',
        labourCost: t.labourCost && t.labourCost !== '0.00' ? t.labourCost : '',
        downtimeHours: t.downtimeHours ?? '',
      }}
      submitLabel="Save"
      successMessage="Ticket updated"
      onSubmit={async (v) => {
        const body: UpdateTicketInput = {
          assigneeId: v.assigneeId || null,
          priority: v.priority,
          diagnosis: v.diagnosis || null,
          warrantyClaim: v.warrantyClaim,
          warrantyClaimRef: v.warrantyClaim ? v.warrantyClaimRef || null : null,
          downtimeHours: v.downtimeHours || null,
        };
        if (!t.costMasked) {
          body.partsCost = num(v.partsCost) ?? '0.00';
          body.labourCost = num(v.labourCost) ?? '0.00';
        }
        await refresh(await ticketsApi.update(t.id, body));
      }}
    >
      <SelectField
        name="assigneeId"
        label="Assignee"
        placeholder="Unassigned"
        options={[{ value: '', label: 'Unassigned' }, ...(assignees.data?.items ?? []).map((u) => ({ value: u.id, label: u.name }))]}
      />
      <SelectField name="priority" label="Priority" required options={optionsOf(PRIORITIES)} className="max-w-48" />
      <TextareaField name="diagnosis" label="Diagnosis" rows={3} maxLength={4000} />
      <SwitchField
        name="warrantyClaim"
        label="Warranty claim"
        hint={t.warrantyEnd ? `Warranty ${t.warrantyActive ? 'runs until' : 'ended on'} ${t.warrantyEnd}.` : 'No warranty end date is recorded for this asset.'}
      />
      <TextField name="warrantyClaimRef" label="Claim reference" maxLength={80} hint="Needed before the item is sent to the vendor." />
      {!t.costMasked && (
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField name="partsCost" label={`Parts cost (${t.currency})`} inputMode="decimal" placeholder="0.00" />
          <TextField name="labourCost" label={`Labour cost (${t.currency})`} inputMode="decimal" placeholder="0.00" />
        </div>
      )}
      <TextField name="downtimeHours" label="Downtime (hours)" inputMode="decimal" className="max-w-40" />
    </DialogForm>
  );
}

// ---- send to vendor ---------------------------------------------------------------------------------------------------

const vendorSchema = z.object({ vendorId: z.string().min(1, 'Choose the vendor'), warrantyClaimRef: z.string().trim().max(80) });

export function VendorDialog({ t, open, onOpenChange }: { t: TicketDetail; open: boolean; onOpenChange: (o: boolean) => void }) {
  const refresh = useRefreshTicket(t.id);
  return (
    <DialogForm
      open={open}
      onOpenChange={onOpenChange}
      title="Send to the vendor"
      description={t.warrantyActive ? 'The asset is under warranty. Record the claim reference the vendor gives you.' : 'The item leaves for a paid repair. The vendor is kept on the ticket.'}
      schema={vendorSchema}
      defaultValues={{ vendorId: t.vendor?.id ?? '', warrantyClaimRef: t.warrantyClaimRef ?? '' }}
      submitLabel="Mark as waiting for vendor"
      successMessage="Ticket is waiting for the vendor"
      onSubmit={async (v) => {
        const claim = t.warrantyClaim || (t.warrantyActive && !!v.warrantyClaimRef);
        await refresh(
          await ticketsApi.update(t.id, {
            status: 'WAITING_VENDOR',
            vendorId: v.vendorId,
            ...(claim ? { warrantyClaim: true, warrantyClaimRef: v.warrantyClaimRef || t.warrantyClaimRef || undefined } : {}),
          }),
        );
      }}
    >
      <VendorField name="vendorId" label="Vendor" required selected={t.vendor ? { value: t.vendor.id, label: t.vendor.name } : undefined} />
      {(t.warrantyClaim || t.warrantyActive) && <TextField name="warrantyClaimRef" label="Warranty claim reference" maxLength={80} required={t.warrantyClaim} />}
    </DialogForm>
  );
}

// ---- resolve and close ------------------------------------------------------------------------------------------------

const resolveSchema = z.object({
  resolution: z.string().trim().min(5, 'Describe what was done').max(4000),
  partsCost: money,
  labourCost: money,
  downtimeHours: hours,
  returnTo: z.enum(['HOLDER', 'STOCK']),
  dataWipeMethod: z.string(),
});

export function ResolveDialog({ t, open, onOpenChange, closing }: { t: TicketDetail; open: boolean; onOpenChange: (o: boolean) => void; closing?: boolean }) {
  const refresh = useRefreshTicket(t.id);
  const hasHolder = !!t.asset.holder;
  return (
    <DialogForm
      open={open}
      onOpenChange={onOpenChange}
      title={closing ? `Resolve and close ${t.displayNumber}` : `Mark ${t.displayNumber} as repaired`}
      description="The repair-or-replace check runs on the total repair cost of this asset. If it advises retirement, the asset stays in repair until you propose a disposal or keep it."
      schema={resolveSchema}
      defaultValues={{
        resolution: t.resolution ?? '',
        partsCost: t.partsCost && t.partsCost !== '0.00' ? t.partsCost : '',
        labourCost: t.labourCost && t.labourCost !== '0.00' ? t.labourCost : '',
        downtimeHours: t.downtimeHours ?? '',
        returnTo: hasHolder ? ('HOLDER' as const) : ('STOCK' as const),
        dataWipeMethod: '',
      }}
      submitLabel={closing ? 'Resolve and close' : 'Mark as repaired'}
      successMessage={closing ? 'Ticket closed' : 'Ticket marked as repaired'}
      onSubmit={async (v) => {
        const wipe = v.dataWipeMethod ? (v.dataWipeMethod as (typeof WIPE)[number]) : undefined;
        const costs: UpdateTicketInput = t.costMasked ? {} : { partsCost: num(v.partsCost) ?? '0.00', labourCost: num(v.labourCost) ?? '0.00' };
        if (v.downtimeHours) costs.downtimeHours = v.downtimeHours;
        let out: TicketDetail;
        if (closing) {
          if (Object.keys(costs).length) await ticketsApi.update(t.id, costs);
          out = await ticketsApi.close(t.id, { resolution: v.resolution, returnTo: v.returnTo, dataWipeMethod: v.returnTo === 'STOCK' ? wipe : undefined });
        } else {
          out = await ticketsApi.update(t.id, { ...costs, status: 'RESOLVED', resolution: v.resolution, returnTo: v.returnTo, dataWipeMethod: v.returnTo === 'STOCK' ? wipe : undefined });
        }
        await refresh(out);
      }}
    >
      <TextareaField name="resolution" label="What was done" required rows={3} maxLength={4000} />
      {!t.costMasked && (
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField name="partsCost" label={`Parts cost (${t.currency})`} inputMode="decimal" placeholder="0.00" />
          <TextField name="labourCost" label={`Labour cost (${t.currency})`} inputMode="decimal" placeholder="0.00" />
        </div>
      )}
      <TextField name="downtimeHours" label="Downtime (hours)" inputMode="decimal" className="max-w-40" />
      <SelectField
        name="returnTo"
        label="Return the asset to"
        required
        options={[
          { value: 'HOLDER', label: hasHolder ? `Its holder (${t.asset.holder?.name})` : 'Its holder (nobody holds it)', disabled: !hasHolder },
          { value: 'STOCK', label: 'Stock' },
        ]}
        hint="Ignored when the check advises retirement."
      />
      <SelectField
        name="dataWipeMethod"
        label="Data wipe (when it goes to stock from a holder)"
        placeholder="Not needed"
        options={[{ value: '', label: 'Not needed' }, ...WIPE.map((w) => ({ value: w, label: sentenceCase(w) }))]}
      />
    </DialogForm>
  );
}

export function CloseDialog({ t, open, onOpenChange }: { t: TicketDetail; open: boolean; onOpenChange: (o: boolean) => void }) {
  const refresh = useRefreshTicket(t.id);
  if (t.status !== 'RESOLVED') return <ResolveDialog t={t} open={open} onOpenChange={onOpenChange} closing />;
  return (
    <DialogForm
      open={open}
      onOpenChange={onOpenChange}
      title={`Close ${t.displayNumber}`}
      description={t.loaner?.out ? `The loaner ${t.loaner.tag} is still out. It is collected and goes back to stock.` : 'The ticket is closed. It can be reopened for a short while.'}
      schema={z.object({})}
      defaultValues={{}}
      submitLabel="Close ticket"
      successMessage="Ticket closed"
      onSubmit={async () => {
        await refresh(await ticketsApi.close(t.id, {}));
      }}
    >
      <p className="text-[13px] text-fg-muted">
        {t.recommendRetire
          ? 'Retirement is still advised: the asset stays in repair until a disposal is proposed or you keep it in service.'
          : 'The asset is already back with its holder or in stock.'}
      </p>
    </DialogForm>
  );
}

// ---- loaner -----------------------------------------------------------------------------------------------------------

const loanerSchema = z.object({ assetId: z.string().min(1, 'Choose the loaner') });

export function LoanerDialog({ t, open, onOpenChange }: { t: TicketDetail; open: boolean; onOpenChange: (o: boolean) => void }) {
  const refresh = useRefreshTicket(t.id);
  const recipient = t.loanerRecipient ?? t.asset.holder;
  const l = useLookup(
    `loaners-${t.asset.category}`,
    async (q) =>
      toPage(await api.get<unknown>('/assets', { q, page: 1, pageSize: 20, 'filter[status]': 'IN_STOCK', 'filter[isLoanPool]': 'false' }), (r) => ({
        id: text(r.id),
        tag: text(r.tag),
        serial: str(r.serial),
        model: text(rec(r.itemModel).name),
        category: text(rec(r.itemModel).categoryName),
      })),
    (a) => ({ value: a.id, label: a.tag, description: [a.model, a.category].filter(Boolean).join(' - ') }),
    open,
  );
  return (
    <DialogForm
      open={open}
      onOpenChange={onOpenChange}
      title="Issue a loaner"
      description={`The loaner is assigned to ${recipient?.name ?? 'the holder'} for the time of the repair and is collected when the ticket closes.`}
      schema={loanerSchema}
      defaultValues={{ assetId: '' }}
      submitLabel="Issue loaner"
      successMessage="Loaner issued"
      onSubmit={async (v) => {
        await refresh(await ticketsApi.issueLoaner(t.id, v.assetId));
      }}
    >
      <ComboboxField name="assetId" label="Asset in stock" required {...l} placeholder="Search by tag or serial" hint="Pool assets are loaned, not issued here." />
    </DialogForm>
  );
}
