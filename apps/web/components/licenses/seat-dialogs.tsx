'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useFormContext } from 'react-hook-form';
import { z } from 'zod';
import { CheckboxField, SelectField, TextField, TextareaField } from '@/components/forms/form';
import { UserField } from '@/components/assets/pickers';
import { DialogForm } from '@/components/assets/dialog-form';
import { optionalText, todayIso, DATE_RE } from '@/components/assets/schema-parts';
import { Badge, Button, Dialog, Field, Input, ReasonDialog, notify } from '@/components/ui';
import { departmentsApi } from '@/lib/api/master';
import { licensesApi, type License, type Renewal, type RenewInput, type Seat, type UsageImportResult } from '@/lib/api/licenses';
import { formatMoney } from '@/lib/format';

const refresh = (qc: ReturnType<typeof useQueryClient>) => {
  for (const k of ['licenses', 'license-reclaim', 'my-items']) void qc.invalidateQueries({ queryKey: [k] });
};

// ---- assign (SCR-33) ------------------------------------------------------------------------------------------------------

const assignSchema = z
  .object({ holder: z.enum(['USER', 'DEPARTMENT']), userId: z.string().optional(), departmentId: z.string().optional(), accessGranted: z.boolean().optional(), note: optionalText(500) })
  .superRefine((v, ctx) => {
    if (v.holder === 'USER' && !v.userId) ctx.addIssue({ code: 'custom', path: ['userId'], message: 'Choose a person' });
    if (v.holder === 'DEPARTMENT' && !v.departmentId) ctx.addIssue({ code: 'custom', path: ['departmentId'], message: 'Choose a team' });
  });

export function AssignSeatDialog({ license, open, onOpenChange }: { license: License; open: boolean; onOpenChange: (o: boolean) => void }) {
  const qc = useQueryClient();
  const teamSeat = license.licenseType === 'SERVER' || license.licenseType === 'PER_ACCOUNT';
  const depts = useQuery({ queryKey: ['lookup', 'departments'], queryFn: departmentsApi.all, staleTime: 5 * 60_000, enabled: open && teamSeat });
  const [holder, setHolder] = useState<'USER' | 'DEPARTMENT'>('USER');
  return (
    <DialogForm
      open={open}
      onOpenChange={onOpenChange}
      title={`Assign a ${license.name} seat`}
      description={`${license.seatsFree} of ${license.seatsBought} seats are free.`}
      schema={assignSchema}
      defaultValues={{ holder: 'USER', userId: '', departmentId: '', accessGranted: false, note: '' }}
      submitLabel="Assign seat"
      successMessage="Seat assigned"
      onSubmit={async (v) => {
        await licensesApi.assign(license.id, {
          ...(v.holder === 'USER' ? { userId: v.userId } : { departmentId: v.departmentId }),
          ...(v.accessGranted ? { accessGranted: true } : {}),
          ...(v.note ? { note: v.note } : {}),
        });
        refresh(qc);
      }}
    >
      {teamSeat && (
        <div className="flex gap-2" role="group" aria-label="Holder">
          <Button size="sm" variant={holder === 'USER' ? 'primary' : 'secondary'} aria-pressed={holder === 'USER'} onClick={() => setHolder('USER')}>
            Person
          </Button>
          <Button size="sm" variant={holder === 'DEPARTMENT' ? 'primary' : 'secondary'} aria-pressed={holder === 'DEPARTMENT'} onClick={() => setHolder('DEPARTMENT')}>
            Team
          </Button>
        </div>
      )}
      <HolderFields teamSeat={teamSeat} holder={holder} departments={depts.data?.items ?? []} />
      <CheckboxField name="accessGranted" label="Access is already granted in the vendor console" />
      <TextareaField name="note" label="Note" rows={2} maxLength={500} />
    </DialogForm>
  );
}

function HolderFields({ teamSeat, holder, departments }: { teamSeat: boolean; holder: 'USER' | 'DEPARTMENT'; departments: { id: string; name: string }[] }) {
  // The hidden form value follows the toggle through the select below; the toggle is only a view switch.
  return teamSeat && holder === 'DEPARTMENT' ? (
    <>
      <HolderValue value="DEPARTMENT" />
      <SelectField name="departmentId" label="Team" required placeholder="Choose a team" options={departments.map((d) => ({ value: d.id, label: d.name }))} />
    </>
  ) : (
    <>
      <HolderValue value="USER" />
      <UserField name="userId" label="Person" required />
    </>
  );
}

function HolderValue({ value }: { value: 'USER' | 'DEPARTMENT' }) {
  const { setValue } = useFormContext();
  useEffect(() => setValue('holder', value), [value, setValue]);
  return null;
}

// ---- revoke --------------------------------------------------------------------------------------------------------------

export function RevokeSeatDialog({ seat, onOpenChange }: { seat: Seat | null; onOpenChange: (o: boolean) => void }) {
  const qc = useQueryClient();
  const m = useMutation({
    mutationFn: (r: string) => licensesApi.revoke(seat!.id, { reason: r }),
    onSuccess: () => {
      notify.success('Seat revoked');
      refresh(qc);
      onOpenChange(false);
    },
    onError: (e) => notify.error(e),
  });
  const who = seat?.user?.name ?? seat?.department?.name ?? '';
  return (
    <ReasonDialog
      open={!!seat}
      onOpenChange={onOpenChange}
      title={`Revoke the ${seat?.license.name ?? ''} seat of ${who}?`}
      description="The seat becomes free. Remove their access in the vendor console and tick it off afterwards."
      confirmLabel="Revoke seat"
      loading={m.isPending}
      onConfirm={(r) => m.mutate(r)}
    />
  );
}

// ---- last used (SCR-95) ---------------------------------------------------------------------------------------------------

const usedSchema = z.object({
  lastUsedAt: z
    .string()
    .regex(DATE_RE, 'Use a date')
    .refine((d) => d <= todayIso(), 'The date cannot be in the future'),
});

export function LastUsedDialog({ seat, onOpenChange }: { seat: Seat | null; onOpenChange: (o: boolean) => void }) {
  const qc = useQueryClient();
  return (
    <DialogForm
      open={!!seat}
      onOpenChange={onOpenChange}
      title={`Last used: ${seat?.user?.name ?? seat?.department?.name ?? ''}`}
      description="The day this seat was last used in the vendor console."
      schema={usedSchema}
      defaultValues={{ lastUsedAt: seat?.lastUsedAt?.slice(0, 10) ?? '' }}
      submitLabel="Save"
      successMessage="Last used saved"
      onSubmit={async (v) => {
        await licensesApi.setLastUsed(seat!.id, v.lastUsedAt);
        refresh(qc);
      }}
    >
      <TextField name="lastUsedAt" label="Last used" type="date" required />
    </DialogForm>
  );
}

/** Upload a vendor usage export (email, lastUsedAt). Check first (dry run), then apply. */
export function UsageImportDialog({ license, open, onOpenChange }: { license: License; open: boolean; onOpenChange: (o: boolean) => void }) {
  const qc = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<UsageImportResult | null>(null);
  const m = useMutation({
    mutationFn: (dryRun: boolean) => licensesApi.importUsage(license.id, file!, dryRun),
    onSuccess: (r) => {
      setResult(r);
      if (r.applied) {
        notify.success(`${r.updated} seats updated`);
        refresh(qc);
      }
    },
    onError: (e) => notify.error(e),
  });
  const close = (o: boolean) => {
    if (!o) {
      setFile(null);
      setResult(null);
    }
    onOpenChange(o);
  };
  return (
    <Dialog
      open={open}
      onOpenChange={close}
      title={`Import last-used dates for ${license.name}`}
      description="A CSV file with the columns email and lastUsedAt (YYYY-MM-DD). Dates only move forward."
      footer={
        <>
          <Button onClick={() => close(false)}>Close</Button>
          <Button disabled={!file} loading={m.isPending} onClick={() => m.mutate(true)}>
            Check file
          </Button>
          <Button variant="primary" disabled={!file || !result || result.applied || result.invalid.length > 0} loading={m.isPending} onClick={() => m.mutate(false)}>
            Apply
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <Field label="CSV file">
          {({ id }) => (
            <Input
              id={id}
              ref={input}
              type="file"
              accept=".csv,text/csv"
              onChange={(e) => {
                setFile(e.target.files?.[0] ?? null);
                setResult(null);
              }}
            />
          )}
        </Field>
        {result && (
          <div className="flex flex-col gap-2 text-[13px]" aria-live="polite">
            <div className="flex flex-wrap gap-2">
              <Badge tone="info">{result.rows} rows</Badge>
              <Badge tone="success">{result.updated} to update</Badge>
              <Badge>{result.unchanged} unchanged</Badge>
              {result.unmatched.length > 0 && <Badge tone="warning">{result.unmatched.length} not matched</Badge>}
              {result.invalid.length > 0 && <Badge tone="danger">{result.invalid.length} invalid</Badge>}
            </div>
            {[...result.invalid.map((i) => `Row ${i.row}: ${i.message}`), ...result.unmatched.map((u) => `Row ${u.row}: ${u.email} (${u.reason})`)].slice(0, 8).map((t) => (
              <p key={t} className="text-fg-muted">
                {t}
              </p>
            ))}
            {result.applied && <p className="font-medium text-success-fg">Applied.</p>}
          </div>
        )}
      </div>
    </Dialog>
  );
}

// ---- renew (SCR-107) ------------------------------------------------------------------------------------------------------

const renewSchema = z.object({
  newRenewalDate: z.string().regex(DATE_RE, 'Use a date'),
  seatsBought: z
    .string()
    .regex(/^\d{1,6}$/, 'Whole seats')
    .or(z.literal(''))
    .optional(),
  costPerSeat: z
    .string()
    .regex(/^\d{1,12}(\.\d{1,2})?$/, 'Digits with up to two decimals')
    .or(z.literal(''))
    .optional(),
  exchangeRateToPkr: z
    .string()
    .regex(/^\d{1,6}(\.\d{1,6})?$/, 'Digits with up to six decimals')
    .or(z.literal(''))
    .optional(),
  note: optionalText(500),
});

export function RenewDialog({ license, open, onOpenChange, limit }: { license: License; open: boolean; onOpenChange: (o: boolean) => void; limit?: string }) {
  const qc = useQueryClient();
  const usd = license.currency === 'USD';
  const [sent, setSent] = useState<Renewal | null>(null);
  return (
    <>
      <DialogForm
        open={open}
        onOpenChange={onOpenChange}
        title={`Renew ${license.name}`}
        description={
          license.costMasked
            ? 'Leave a field empty to keep the current term.'
            : `Current: ${license.seatsBought} seats at ${formatMoney(license.costPerSeat ?? '0', license.currency)} ${license.billingCycle.toLowerCase().replace('_', ' ')}. Leave a field empty to keep it.${limit ? ` A yearly cost of ${formatMoney(limit)} or more goes to the Finance head for approval.` : ''}`
        }
        schema={renewSchema}
        defaultValues={{ newRenewalDate: '', seatsBought: '', costPerSeat: '', exchangeRateToPkr: '', note: '' }}
        submitLabel="Renew"
        onSubmit={async (v) => {
          const body: RenewInput = {
            newRenewalDate: v.newRenewalDate,
            ...(v.seatsBought ? { seatsBought: Number(v.seatsBought) } : {}),
            ...(v.costPerSeat ? { costPerSeat: v.costPerSeat } : {}),
            ...(v.exchangeRateToPkr ? { exchangeRateToPkr: v.exchangeRateToPkr } : {}),
            ...(v.note ? { note: v.note } : {}),
          };
          const r = await licensesApi.renew(license.id, body);
          refresh(qc);
          if (r.renewal.status === 'PENDING_APPROVAL') setSent(r.renewal);
          else notify.success(`${license.name} renewed to ${r.renewal.newRenewalDate}`);
        }}
      >
        <TextField name="newRenewalDate" label="New renewal date" type="date" required hint={license.renewalDate ? `Current date: ${license.renewalDate}` : undefined} />
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField name="seatsBought" label="Seats" inputMode="numeric" placeholder={String(license.seatsBought)} hint={`At least ${license.seatsAssigned} (assigned)`} />
          {!license.costMasked && <TextField name="costPerSeat" label={`Cost per seat (${license.currency})`} inputMode="decimal" placeholder={license.costPerSeat} />}
        </div>
        {usd && !license.costMasked && (
          <TextField name="exchangeRateToPkr" label="USD to PKR rate" inputMode="decimal" placeholder={license.exchangeRateToPkr} hint="Empty uses the company rate of today." />
        )}
        <TextareaField name="note" label="Note" rows={2} maxLength={500} />
      </DialogForm>
      <Dialog
        open={!!sent}
        onOpenChange={(o) => !o && setSent(null)}
        title="Sent to the Finance head for approval"
        description={`The renewal of ${license.name} to ${sent?.newRenewalDate ?? ''} takes effect once it is approved. The current terms stay until then.`}
        footer={
          <Button variant="primary" onClick={() => setSent(null)}>
            OK
          </Button>
        }
      >
        <p className="text-[13px] text-fg-muted">You can cancel the pending renewal from the license page.</p>
      </Dialog>
    </>
  );
}

// ---- cancel renewal -------------------------------------------------------------------------------------------------------

export function CancelRenewalDialog({ renewal, onOpenChange }: { renewal: Renewal | null; onOpenChange: (o: boolean) => void }) {
  const qc = useQueryClient();
  const m = useMutation({
    mutationFn: (r: string) => licensesApi.cancelRenewal(renewal!.id, r),
    onSuccess: () => {
      notify.success('Renewal cancelled');
      refresh(qc);
      onOpenChange(false);
    },
    onError: (e) => notify.error(e),
  });
  return (
    <ReasonDialog
      open={!!renewal}
      onOpenChange={onOpenChange}
      title="Cancel the pending renewal?"
      description="The approval is withdrawn and the license keeps its current terms."
      confirmLabel="Cancel renewal"
      loading={m.isPending}
      onConfirm={(r) => m.mutate(r)}
    />
  );
}
