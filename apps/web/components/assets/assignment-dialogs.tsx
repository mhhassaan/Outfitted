'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { useFormContext, useWatch } from 'react-hook-form';
import { z } from 'zod';
import { SelectField, TextField, TextareaField } from '@/components/forms/form';
import { Button, Dialog } from '@/components/ui';
import { ApiError } from '@/lib/api/errors';
import {
  ASSET_CONDITIONS,
  RETURN_LINE_STATUSES,
  WIPE_METHODS,
  assetsApi,
  lookupsApi,
  type Asset,
  type Assignment,
  type WipeMethod,
} from '@/lib/api/assets';
import { formatDate, formatDateTime } from '@/lib/format';
import { sentenceCase } from '@/lib/utils';
import { DialogForm, optionsOf } from './dialog-form';
import { LocationField, UserField } from './pickers';
import { clean, optionalDate, optionalText, reason, todayIso } from './schema-parts';

/** Everything that changes an asset or an assignment refreshes the lists, the detail and My items. */
export function useRefreshAssets() {
  const qc = useQueryClient();
  return () => Promise.all([qc.invalidateQueries({ queryKey: ['assets'] }), qc.invalidateQueries({ queryKey: ['my-items'] })]);
}

const conditionOptions = optionsOf(ASSET_CONDITIONS);
const targetOptions = [
  { value: 'user', label: 'A person' },
  { value: 'location', label: 'A location (desk, room or floor)' },
];

function Recipient({ userLabel = 'Person', locationLabel = 'Location' }: { userLabel?: string; locationLabel?: string }) {
  const { control } = useFormContext();
  const target = useWatch({ control, name: 'target' });
  return (
    <>
      <SelectField name="target" label="Assign to" options={targetOptions} required />
      {target === 'location' ? <LocationField name="locationId" label={locationLabel} required /> : <UserField name="userId" label={userLabel} required />}
    </>
  );
}

function target(v: { target: 'user' | 'location'; userId?: string; locationId?: string }, ctx: z.RefinementCtx) {
  if (v.target === 'user' && !v.userId) ctx.addIssue({ code: 'custom', path: ['userId'], message: 'Choose a person' });
  if (v.target === 'location' && !v.locationId) ctx.addIssue({ code: 'custom', path: ['locationId'], message: 'Choose a location' });
}
function notPast(v: { expectedReturnAt?: string }, ctx: z.RefinementCtx) {
  if (v.expectedReturnAt && v.expectedReturnAt < todayIso()) ctx.addIssue({ code: 'custom', path: ['expectedReturnAt'], message: 'The expected return cannot be before today' });
}

export interface AssetDialogProps {
  asset: Asset;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDone?: () => void;
}

// ---- Assign (SCR-20) -----------------------------------------------------------------------------------------------

const assignSchema = z
  .object({
    target: z.enum(['user', 'location']),
    userId: z.string().optional(),
    locationId: z.string().optional(),
    expectedReturnAt: optionalDate,
    conditionOut: z.enum(ASSET_CONDITIONS),
    note: optionalText(1000),
  })
  .superRefine((v, ctx) => {
    target(v, ctx);
    notPast(v, ctx);
  });

export function AssignDialog({ asset, open, onOpenChange, onDone }: AssetDialogProps) {
  const refresh = useRefreshAssets();
  const [wipeFor, setWipeFor] = useState<string | null>(null);
  return (
    <>
      <DialogForm
        open={open}
        onOpenChange={onOpenChange}
        title={`Assign ${asset.tag}`}
        description={`${asset.itemModel.name}. Only an asset in stock can be assigned.`}
        schema={assignSchema}
        defaultValues={{ target: 'user', userId: '', locationId: '', expectedReturnAt: '', conditionOut: asset.condition, note: '' }}
        submitLabel="Assign"
        successMessage={`${asset.tag} assigned`}
        onSubmit={async (v) => {
          try {
            await assetsApi.assign(asset.id, {
              ...(v.target === 'user' ? { userId: v.userId } : { locationId: v.locationId }),
              ...clean({ expectedReturnAt: v.expectedReturnAt, note: v.note }),
              conditionOut: v.conditionOut,
            });
            await refresh();
            onDone?.();
          } catch (e) {
            // BR-216: the last returned device was never wiped; offer to record the wipe right here.
            if (e instanceof ApiError && e.details.needsWipe && typeof e.details.assignmentId === 'string') setWipeFor(e.details.assignmentId);
            throw e;
          }
        }}
      >
        <Recipient />
        <SelectField name="conditionOut" label="Condition handed over" options={conditionOptions} required />
        <TextField name="expectedReturnAt" type="date" label="Expected return" hint="Optional. Not before today." />
        <TextareaField name="note" label="Note" rows={2} maxLength={1000} hint="Why the asset is handed over." />
      </DialogForm>
      <WipeDialog assignmentId={wipeFor} tag={asset.tag} onOpenChange={(o) => !o && setWipeFor(null)} />
    </>
  );
}

// ---- Transfer (SCR-83) ---------------------------------------------------------------------------------------------

const transferSchema = z
  .object({
    target: z.enum(['user', 'location']),
    userId: z.string().optional(),
    locationId: z.string().optional(),
    reason: reason(500),
    conditionOut: z.enum(ASSET_CONDITIONS),
    expectedReturnAt: optionalDate,
  })
  .superRefine((v, ctx) => {
    target(v, ctx);
    notPast(v, ctx);
  });

export function CurrentHolder({ asset }: { asset: Asset }) {
  return (
    <p className="rounded-control border border-border bg-surface-2 px-3 py-2 text-[13px]">
      <span className="text-fg-muted">Currently with </span>
      <strong>{asset.currentHolder?.name ?? asset.location?.name ?? 'nobody'}</strong>
      {asset.currentHolder && <span className="text-fg-subtle tnum"> ({asset.currentHolder.employeeCode})</span>}
    </p>
  );
}

export function TransferDialog({ asset, open, onOpenChange, onDone }: AssetDialogProps) {
  const refresh = useRefreshAssets();
  return (
    <DialogForm
      open={open}
      onOpenChange={onOpenChange}
      title={`Transfer ${asset.tag}`}
      description="The old assignment closes and the new one opens in one step. The new holder is asked to acknowledge."
      schema={transferSchema}
      defaultValues={{ target: 'user', userId: '', locationId: '', reason: '', conditionOut: asset.condition, expectedReturnAt: '' }}
      submitLabel="Transfer"
      successMessage={`${asset.tag} transferred`}
      banner={<CurrentHolder asset={asset} />}
      onSubmit={async (v) => {
        await assetsApi.transfer(asset.id, {
          ...(v.target === 'user' ? { toUserId: v.userId } : { toLocationId: v.locationId }),
          reason: v.reason,
          conditionOut: v.conditionOut,
          ...clean({ expectedReturnAt: v.expectedReturnAt }),
        });
        await refresh();
        onDone?.();
      }}
    >
      <Recipient userLabel="New holder" locationLabel="New location" />
      <TextareaField name="reason" label="Reason" required rows={2} maxLength={500} hint="At least 10 characters." />
      <SelectField name="conditionOut" label="Condition at hand over" options={conditionOptions} required />
      <TextField name="expectedReturnAt" type="date" label="Expected return" hint="Optional. Not before today." />
    </DialogForm>
  );
}

// ---- Return (SCR-21) -----------------------------------------------------------------------------------------------

const returnSchema = z
  .object({
    conditionIn: z.enum(ASSET_CONDITIONS),
    lineStatus: z.enum(RETURN_LINE_STATUSES),
    dataWipeMethod: z.enum([...WIPE_METHODS, '']).optional(),
    wipedById: z.string().optional(),
    wipedAt: z.string().optional(),
    note: optionalText(1000),
  })
  .superRefine((v, ctx) => {
    if (['MISSING', 'WAIVED', 'ESCALATED_HR'].includes(v.lineStatus) && (v.note ?? '').trim().length < 10)
      ctx.addIssue({ code: 'custom', path: ['note'], message: 'A note of at least 10 characters is needed for this line status' });
  });

export function useRequiresWipe(categoryId: string): boolean {
  const q = useQuery({ queryKey: ['lookup', 'categories'], queryFn: lookupsApi.categories, staleTime: 5 * 60_000 });
  return q.data?.items.find((c) => c.id === categoryId)?.requiresDataWipe ?? false;
}

export function ReturnDialog({ asset, open, onOpenChange, onDone }: Omit<AssetDialogProps, 'onDone'> & { onDone?: (a: Assignment) => void }) {
  const refresh = useRefreshAssets();
  const needsWipe = useRequiresWipe(asset.itemModel.categoryId);
  return (
    <DialogForm
      open={open}
      onOpenChange={onOpenChange}
      title={`Return ${asset.tag}`}
      description="Check the asset in. A damaged asset goes to repair and opens a corrective ticket."
      schema={returnSchema}
      defaultValues={{ conditionIn: asset.condition, lineStatus: 'RETURNED', dataWipeMethod: '', wipedById: '', wipedAt: '', note: '' }}
      submitLabel="Return asset"
      onSubmit={async (v, form) => {
        if (needsWipe && !v.dataWipeMethod) {
          form.setError('dataWipeMethod', { type: 'required', message: 'Record the data wipe before this device goes back to stock' });
          throw new Error('wipe');
        }
        const a = await assetsApi.returnAsset(asset.id, {
          conditionIn: v.conditionIn,
          lineStatus: v.lineStatus,
          ...(v.dataWipeMethod ? { dataWipeMethod: v.dataWipeMethod as WipeMethod } : {}),
          ...clean({ wipedById: v.wipedById, note: v.note }),
          ...(v.wipedAt ? { wipedAt: new Date(v.wipedAt).toISOString() } : {}),
        });
        await refresh();
        onDone?.(a);
      }}
    >
      <CurrentHolder asset={asset} />
      <SelectField name="conditionIn" label="Condition on return" options={conditionOptions} required hint="Damaged or missing parts sends the asset to repair." />
      <SelectField name="lineStatus" label="Return line status" options={optionsOf(RETURN_LINE_STATUSES)} required />
      <WipeFields required={needsWipe} />
      <TextareaField name="note" label="Note" rows={2} maxLength={1000} />
    </DialogForm>
  );
}

function WipeFields({ required }: { required: boolean }) {
  return (
    <fieldset className="flex flex-col gap-3 rounded-control border border-border p-3">
      <legend className="px-1 text-xs font-medium text-fg-muted">Data wipe{required ? ' (required for this category)' : ''}</legend>
      <SelectField
        name="dataWipeMethod"
        label="Method"
        required={required}
        placeholder={required ? 'Choose a method' : 'Not recorded'}
        options={optionsOf(WIPE_METHODS)}
        hint={required ? 'Laptops, phones and drives need a wipe record before they can go back to stock.' : 'Optional for this category.'}
      />
      <UserField name="wipedById" label="Wiped by" hint="Leave empty for yourself." />
      <TextField name="wipedAt" type="datetime-local" label="Wiped at" hint="Leave empty for now." />
    </fieldset>
  );
}

/** Shown after a return: the receipt of FR-ASG (tag, model, holder, conditions, wipe, time). */
export function ReturnReceiptDialog({ asset, assignment, onOpenChange }: { asset: Asset; assignment: Assignment | null; onOpenChange: (o: boolean) => void }) {
  return (
    <Dialog
      open={assignment !== null}
      onOpenChange={onOpenChange}
      title="Return receipt"
      description={`${asset.tag} is checked in.`}
      footer={
        <>
          <Button onClick={() => window.print()}>Print</Button>
          <Button variant="primary" onClick={() => onOpenChange(false)}>
            Done
          </Button>
        </>
      }
    >
      {assignment && (
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[13px]">
          <dt className="text-fg-muted">Asset</dt>
          <dd>
            <span className="font-mono">{asset.tag}</span> {asset.itemModel.name}
          </dd>
          <dt className="text-fg-muted">Returned by</dt>
          <dd>{assignment.user?.name ?? assignment.location?.name ?? '—'}</dd>
          <dt className="text-fg-muted">Condition out</dt>
          <dd>{sentenceCase(assignment.conditionOut)}</dd>
          <dt className="text-fg-muted">Condition in</dt>
          <dd>{assignment.conditionIn ? sentenceCase(assignment.conditionIn) : '—'}</dd>
          <dt className="text-fg-muted">Data wipe</dt>
          <dd>{assignment.dataWipeMethod ? sentenceCase(assignment.dataWipeMethod) : 'Not recorded'}</dd>
          <dt className="text-fg-muted">Returned at</dt>
          <dd className="tnum">{formatDateTime(assignment.returnedAt)}</dd>
        </dl>
      )}
      {assignment?.conditionIn && ['DAMAGED', 'MISSING_PARTS'].includes(assignment.conditionIn) && (
        <p className="mt-3 rounded-control border border-warning-border bg-warning-bg px-3 py-2 text-[13px] text-warning-fg">
          The asset is now in repair and a corrective ticket was opened.
        </p>
      )}
    </Dialog>
  );
}

// ---- Wipe record afterwards ----------------------------------------------------------------------------------------

const wipeSchema = z.object({ dataWipeMethod: z.enum(WIPE_METHODS, { message: 'Choose a method' }), wipedById: z.string().optional(), wipedAt: z.string().optional() });

export function WipeDialog({ assignmentId, tag, onOpenChange, onDone }: { assignmentId: string | null; tag: string; onOpenChange: (o: boolean) => void; onDone?: () => void }) {
  const refresh = useRefreshAssets();
  return (
    <DialogForm
      open={assignmentId !== null}
      onOpenChange={onOpenChange}
      title={`Record data wipe for ${tag}`}
      description="The last return of this device has no wipe record. Record it to lift the block on assigning it again."
      schema={wipeSchema}
      defaultValues={{ dataWipeMethod: undefined as never, wipedById: '', wipedAt: '' }}
      submitLabel="Record wipe"
      successMessage="Data wipe recorded"
      onSubmit={async (v) => {
        await assetsApi.recordWipe(assignmentId as string, {
          dataWipeMethod: v.dataWipeMethod,
          ...clean({ wipedById: v.wipedById }),
          ...(v.wipedAt ? { wipedAt: new Date(v.wipedAt).toISOString() } : {}),
        });
        await refresh();
        onDone?.();
      }}
    >
      <SelectField name="dataWipeMethod" label="Method" required placeholder="Choose a method" options={optionsOf(WIPE_METHODS)} />
      <UserField name="wipedById" label="Wiped by" hint="Leave empty for yourself." />
      <TextField name="wipedAt" type="datetime-local" label="Wiped at" hint="Leave empty for now." />
    </DialogForm>
  );
}

// ---- Void (SCR-86) -------------------------------------------------------------------------------------------------

const voidSchema = z.object({ reason: reason(1000) });

export function VoidDialog({ asset, assignment, open, onOpenChange, onDone }: AssetDialogProps & { assignment: Assignment | null }) {
  const refresh = useRefreshAssets();
  const who = assignment?.user?.name ?? assignment?.location?.name ?? 'the holder';
  return (
    <DialogForm
      open={open && assignment !== null}
      onOpenChange={onOpenChange}
      title={`Void the assignment of ${asset.tag}?`}
      description="Use this to undo a wrong assignment. The record stays, marked Voided, and the asset goes back to stock."
      schema={voidSchema}
      defaultValues={{ reason: '' }}
      submitLabel="Void assignment"
      successMessage="Assignment voided"
      destructive
      banner={
        assignment && (
          <p className="rounded-control border border-border bg-surface-2 px-3 py-2 text-[13px]">
            Assigned to <strong>{who}</strong> on <span className="tnum">{formatDate(assignment.assignedAt)}</span>
            {assignment.acknowledgedAt ? (
              <>
                , acknowledged on <span className="tnum">{formatDate(assignment.acknowledgedAt)}</span>.
              </>
            ) : (
              <>, not acknowledged yet.</>
            )}
          </p>
        )
      }
      onSubmit={async (v) => {
        await assetsApi.voidAssignment((assignment as Assignment).id, v.reason);
        await refresh();
        onDone?.();
      }}
    >
      <TextareaField name="reason" label="Reason" required rows={3} maxLength={1000} hint="At least 10 characters." />
    </DialogForm>
  );
}

// ---- Acknowledge (My items) ----------------------------------------------------------------------------------------

const ackSchema = z.object({ condition: z.enum(ASSET_CONDITIONS), note: optionalText(500) });

export function AcknowledgeDialog({
  open,
  onOpenChange,
  assetId,
  tag,
  condition,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  assetId: string;
  tag: string;
  condition: (typeof ASSET_CONDITIONS)[number];
}) {
  const refresh = useRefreshAssets();
  return (
    <DialogForm
      open={open}
      onOpenChange={onOpenChange}
      title={`Acknowledge ${tag}`}
      description="Confirm you received it and tell us the condition you saw."
      schema={ackSchema}
      defaultValues={{ condition, note: '' }}
      submitLabel="Acknowledge"
      successMessage={`${tag} acknowledged`}
      onSubmit={async (v) => {
        await assetsApi.acknowledge(assetId, { condition: v.condition, ...clean({ note: v.note }) });
        await refresh();
      }}
    >
      <SelectField name="condition" label="Condition on receipt" options={conditionOptions} required />
      <TextareaField name="note" label="Note" rows={2} maxLength={500} hint="Optional. For example a scratch or a missing charger." />
    </DialogForm>
  );
}

export function AssetLink({ tag, id, className }: { tag: string; id: string; className?: string }) {
  return (
    <Link href={`/assets/${id}`} className={className ?? 'font-mono text-accent hover:underline'}>
      {tag}
    </Link>
  );
}
