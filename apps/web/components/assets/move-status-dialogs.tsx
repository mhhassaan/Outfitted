'use client';

import { useState } from 'react';
import { useFormContext, useWatch } from 'react-hook-form';
import { z } from 'zod';
import { SelectField, TextField, TextareaField, CheckboxField } from '@/components/forms/form';
import { ApiError } from '@/lib/api/errors';
import { MANUAL_TRANSITIONS, assetsApi, type Asset, type AssetStatus } from '@/lib/api/assets';
import { plural, sentenceCase } from '@/lib/utils';
import { DialogForm } from './dialog-form';
import { useRefreshAssets } from './assignment-dialogs';
import { LocationField } from './pickers';
import { clean, reason } from './schema-parts';

interface Failure {
  id: string;
  tag?: string;
  code: string;
  message: string;
}

/** The per-asset failure list of a refused bulk action ("a failure list names each asset and the reason", SCR-84, SCR-85). */
export function FailureList({ failures }: { failures: Failure[] }) {
  if (!failures.length) return null;
  return (
    <div role="alert" className="rounded-control border border-danger-border bg-danger-bg p-3 text-[13px] text-danger-fg">
      <p className="font-medium">Nothing was changed. {plural(failures.length, 'asset')} cannot be changed:</p>
      <ul className="mt-1.5 max-h-40 list-disc space-y-0.5 overflow-y-auto pl-4">
        {failures.map((f) => (
          <li key={f.id}>
            <span className="font-mono">{f.tag ?? f.id.slice(0, 8)}</span>: {f.message}
          </li>
        ))}
      </ul>
    </div>
  );
}

function failuresOf(e: unknown): Failure[] {
  if (e instanceof ApiError && Array.isArray(e.details.failures)) return e.details.failures as Failure[];
  return [];
}

// ---- Move (SCR-84) -------------------------------------------------------------------------------------------------

const moveSchema = z.object({ locationId: z.string().min(1, 'Choose where the asset goes'), reason: reason(1000) });

export function MoveDialog({
  assets,
  open,
  onOpenChange,
  onDone,
  correlationId,
  reasonValue,
}: {
  assets: Asset[];
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onDone?: (r: { count: number; correlationId?: string }) => void;
  correlationId?: string;
  reasonValue?: string;
}) {
  const refresh = useRefreshAssets();
  const [failures, setFailures] = useState<Failure[]>([]);
  const held = assets.filter((a) => a.currentHolder);
  const label = assets.length === 1 ? assets[0].tag : plural(assets.length, 'asset');
  return (
    <DialogForm
      open={open}
      onOpenChange={(o) => {
        if (!o) setFailures([]);
        onOpenChange(o);
      }}
      title={`Move ${label}`}
      description={
        assets.length > 1
          ? 'All or nothing: if one asset cannot move, none of them move. Only assets with no holder can move; a held asset moves by transfer.'
          : 'Only an asset with no holder can move. A held asset moves by transfer.'
      }
      schema={moveSchema}
      defaultValues={{ locationId: '', reason: reasonValue ?? '' }}
      submitLabel={assets.length > 1 ? `Move ${assets.length} assets` : 'Move'}
      successMessage={assets.length > 1 ? `${plural(assets.length, 'asset')} moved` : `${label} moved`}
      banner={
        <>
          {held.length > 0 && (
            <p className="rounded-control border border-warning-border bg-warning-bg px-3 py-2 text-[13px] text-warning-fg">
              {held.length === 1 ? `${held[0].tag} is held by ${held[0].currentHolder?.name}` : `${plural(held.length, 'selected asset')} are held by people`} and will be refused.
            </p>
          )}
          <FailureList failures={failures} />
        </>
      }
      onSubmit={async (v) => {
        setFailures([]);
        try {
          if (assets.length === 1) {
            await assetsApi.move(assets[0].id, { locationId: v.locationId, reason: v.reason });
            await refresh();
            onDone?.({ count: 1 });
          } else {
            const r = await assetsApi.bulkMove({ ids: assets.map((a) => a.id), locationId: v.locationId, reason: v.reason, ...(correlationId ? { correlationId } : {}) });
            await refresh();
            onDone?.(r);
          }
        } catch (e) {
          setFailures(failuresOf(e));
          throw e;
        }
      }}
    >
      <LocationField name="locationId" label="Move to" required types={['FLOOR', 'ROOM', 'DESK', 'AREA']} />
      <TextareaField name="reason" label="Reason" required rows={2} maxLength={1000} hint="At least 10 characters. Written to each asset's history." />
    </DialogForm>
  );
}

// ---- Change status (SCR-85 and the single asset) -------------------------------------------------------------------

const statusSchema = z
  .object({ toStatus: z.string().min(1, 'Choose a status'), reason: reason(1000), theft: z.boolean().optional(), ref: z.string().max(80, 'At most 80 characters').optional() })
  .superRefine((v, ctx) => {
    if (v.theft && !(v.ref ?? '').trim()) ctx.addIssue({ code: 'custom', path: ['ref'], message: 'A police report reference is needed for a theft' });
  });

/** Targets every selected asset may take by hand (the API checks again). */
export function commonTargets(assets: Asset[]): AssetStatus[] {
  if (assets.length === 0) return [];
  return MANUAL_TRANSITIONS[assets[0].status].filter((t) => assets.every((a) => MANUAL_TRANSITIONS[a.status].includes(t)));
}

function TheftFields() {
  const { control } = useFormContext();
  const to = useWatch({ control, name: 'toStatus' });
  const theft = useWatch({ control, name: 'theft' });
  if (to !== 'LOST') return null;
  return (
    <>
      <CheckboxField name="theft" label="The asset was stolen" />
      {theft && <TextField name="ref" label="Police report reference" required maxLength={80} />}
    </>
  );
}

export function StatusDialog({ assets, open, onOpenChange, onDone }: { assets: Asset[]; open: boolean; onOpenChange: (o: boolean) => void; onDone?: () => void }) {
  const refresh = useRefreshAssets();
  const [failures, setFailures] = useState<Failure[]>([]);
  const targets = commonTargets(assets);
  const single = assets.length === 1;
  const label = single ? assets[0].tag : plural(assets.length, 'asset');
  return (
    <DialogForm
      open={open}
      onOpenChange={(o) => {
        if (!o) setFailures([]);
        onOpenChange(o);
      }}
      title={`Change status of ${label}`}
      description="Only manual changes are listed: mark lost, mark found, or receive an ordered asset. Assigning, repairs and disposal have their own flows."
      schema={statusSchema}
      defaultValues={{ toStatus: targets[0] ?? '', reason: '', theft: false, ref: '' }}
      submitLabel="Change status"
      successMessage={single ? `${label} updated` : `${plural(assets.length, 'asset')} updated`}
      banner={
        <>
          {targets.length === 0 && (
            <p className="rounded-control border border-warning-border bg-warning-bg px-3 py-2 text-[13px] text-warning-fg">
              {single ? `A ${sentenceCase(assets[0].status).toLowerCase()} asset cannot change status by hand.` : 'There is no status that all selected assets can change to by hand.'}
            </p>
          )}
          <FailureList failures={failures} />
        </>
      }
      onSubmit={async (v) => {
        setFailures([]);
        try {
          if (single) {
            await assetsApi.status(
              assets[0].id,
              { toStatus: v.toStatus as AssetStatus, reason: v.reason, ...(v.toStatus === 'LOST' && v.theft ? { theft: true, ref: v.ref } : clean({ ref: v.ref })) },
              assets[0].version,
            );
          } else {
            await assetsApi.bulkStatus({ ids: assets.map((a) => a.id), toStatus: v.toStatus as AssetStatus, reason: v.reason });
          }
          await refresh();
          onDone?.();
        } catch (e) {
          setFailures(failuresOf(e));
          throw e;
        }
      }}
    >
      <SelectField name="toStatus" label="New status" required options={targets.map((t) => ({ value: t, label: sentenceCase(t) }))} placeholder="Choose a status" />
      <TheftFields />
      <TextareaField name="reason" label="Reason" required rows={2} maxLength={1000} hint="At least 10 characters." />
    </DialogForm>
  );
}
