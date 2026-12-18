'use client';

import { useQuery } from '@tanstack/react-query';
import type { FieldValues, UseFormReturn } from 'react-hook-form';
import { CheckboxField, SelectField, TextField } from '@/components/forms/form';
import { Skeleton } from '@/components/ui';
import { lookupsApi, type CustomFieldDef } from '@/lib/api/assets';
import { formatDate } from '@/lib/format';

/** Active definitions that apply to a category (own and inherited), ordered by sortOrder (UI-006). */
export function useCustomFieldDefs(categoryId: string | undefined) {
  return useQuery({
    queryKey: ['custom-fields', 'effective', categoryId],
    queryFn: () => lookupsApi.customFields(categoryId as string),
    enabled: !!categoryId,
    staleTime: 60_000,
    select: (rows) => [...rows].sort((a, b) => a.sortOrder - b.sortOrder),
  });
}

/** The form value of one custom field as the input wants it (strings for text, number and date inputs). */
export function customFieldDefaults(defs: CustomFieldDef[], stored: Record<string, unknown> = {}): Record<string, string | boolean> {
  const out: Record<string, string | boolean> = {};
  for (const d of defs) {
    const v = stored[d.key];
    out[d.key] = d.type === 'BOOLEAN' ? v === true : v === undefined || v === null ? '' : String(v);
  }
  return out;
}

/**
 * Turns the form values into the API payload and enforces required definitions (UI-006). `existing` are the stored values:
 * on edit, a cleared field is sent as null so the key is removed. Returns null after setting field errors.
 */
export function customFieldsPayload(
  defs: CustomFieldDef[],
  values: Record<string, unknown> | undefined,
  form: UseFormReturn<FieldValues>,
  existing?: Record<string, unknown>,
): Record<string, unknown> | null {
  const out: Record<string, unknown> = {};
  let ok = true;
  for (const d of defs) {
    const raw = values?.[d.key];
    const empty = d.type === 'BOOLEAN' ? false : raw === undefined || raw === null || String(raw).trim() === '';
    if (d.type === 'BOOLEAN') {
      if (raw === true || (existing && d.key in existing)) out[d.key] = raw === true;
      continue;
    }
    if (empty) {
      if (d.required) {
        form.setError(`customFields.${d.key}`, { type: 'required', message: `${d.label} is required` });
        ok = false;
      } else if (existing && existing[d.key] !== undefined && existing[d.key] !== null) out[d.key] = null;
      continue;
    }
    if (d.type === 'NUMBER') {
      const n = Number(raw);
      if (!Number.isFinite(n)) {
        form.setError(`customFields.${d.key}`, { type: 'validate', message: `${d.label} must be a number` });
        ok = false;
      } else out[d.key] = n;
    } else out[d.key] = String(raw).trim();
  }
  return ok ? out : null;
}

/** The "Custom fields" block of the asset form (UI-006): TEXT input, NUMBER, DATE picker, DROPDOWN select, BOOLEAN checkbox. */
export function CustomFieldsBlock({ defs, loading }: { defs: CustomFieldDef[] | undefined; loading?: boolean }) {
  if (loading) return <Skeleton className="h-16 w-full" />;
  if (!defs?.length) return <p className="text-[13px] text-fg-muted">This category has no custom fields.</p>;
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {defs.map((d) => {
        const name = `customFields.${d.key}`;
        if (d.type === 'BOOLEAN') return <CheckboxField key={d.id} name={name} label={d.label} hint={d.helpText} />;
        if (d.type === 'DROPDOWN')
          return <SelectField key={d.id} name={name} label={d.label} required={d.required} hint={d.helpText} placeholder="Choose" options={(d.options ?? []).map((o) => ({ value: o, label: o }))} />;
        return (
          <TextField
            key={d.id}
            name={name}
            label={d.label}
            required={d.required}
            hint={d.helpText}
            type={d.type === 'NUMBER' ? 'number' : d.type === 'DATE' ? 'date' : 'text'}
            maxLength={d.type === 'TEXT' ? 200 : undefined}
          />
        );
      })}
    </div>
  );
}

/** Read-only list of the values (SCR-16b). */
export function CustomFieldsView({ defs, values }: { defs: CustomFieldDef[]; values: Record<string, unknown> }) {
  const known = new Set(defs.map((d) => d.key));
  const extra = Object.keys(values).filter((k) => !known.has(k));
  return (
    <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
      {defs.map((d) => {
        const v = values[d.key];
        return (
          <div key={d.id}>
            <dt className="text-xs text-fg-muted">{d.label}</dt>
            <dd className="break-words text-[13px]">{format(d, v)}</dd>
          </div>
        );
      })}
      {extra.map((k) => (
        <div key={k}>
          <dt className="text-xs text-fg-muted">{k} (archived field)</dt>
          <dd className="break-words text-[13px]">{String(values[k])}</dd>
        </div>
      ))}
    </dl>
  );
}

function format(d: CustomFieldDef, v: unknown): string {
  if (v === undefined || v === null || v === '') return '—';
  if (d.type === 'BOOLEAN') return v ? 'Yes' : 'No';
  if (d.type === 'DATE' && typeof v === 'string') return formatDate(v);
  if (d.type === 'NUMBER') return Number(v).toLocaleString('en-US');
  return String(v);
}
