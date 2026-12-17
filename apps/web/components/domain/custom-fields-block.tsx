'use client';

import { useQuery } from '@tanstack/react-query';
import { Checkbox, ErrorState, Field, Input, Select, Skeleton } from '@/components/ui';
import { customFieldsApi, type EffectiveField, type FieldTarget } from '@/lib/api/master';

export type CustomFieldValues = Record<string, unknown>;

/** Client-side check of required definitions and number format (the API validates again, UI-006). Returns `{ key: message }`. */
export function validateCustomFields(defs: EffectiveField[], values: CustomFieldValues): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const d of defs) {
    const v = values[d.key];
    const empty = v === undefined || v === null || v === '';
    if (d.required && empty && d.type !== 'BOOLEAN') errors[d.key] = `Enter ${d.label.toLowerCase()}`;
    else if (!empty && d.type === 'NUMBER' && typeof v !== 'number' && Number.isNaN(Number(v))) errors[d.key] = 'Enter a number';
  }
  return errors;
}

export function useEffectiveFields(categoryId: string | null | undefined, target: FieldTarget = 'ASSET') {
  return useQuery({
    queryKey: ['custom-fields', 'effective', categoryId, target],
    queryFn: () => customFieldsApi.effective(categoryId as string, target),
    enabled: !!categoryId,
    staleTime: 60_000,
  });
}

/**
 * "Custom fields" block of a form (UI-006). Renders the active definitions of the chosen category (own and inherited, ordered by
 * sortOrder): TEXT input, NUMBER input, DATE picker, DROPDOWN select, BOOLEAN checkbox. Controlled: `value` is the `customFields`
 * object of the API body; `onChange` gets the next object. Pass `errors` (from `validateCustomFields` or the server) to show messages.
 */
export function CustomFieldsBlock({
  categoryId,
  target = 'ASSET',
  value,
  onChange,
  errors = {},
  disabled,
  title = 'Custom fields',
}: {
  categoryId: string | null | undefined;
  target?: FieldTarget;
  value: CustomFieldValues;
  onChange: (next: CustomFieldValues) => void;
  errors?: Record<string, string>;
  disabled?: boolean;
  title?: string;
}) {
  const q = useEffectiveFields(categoryId, target);
  if (!categoryId) return null;
  if (q.isLoading) return <Skeleton className="h-24 w-full" />;
  if (q.error) return <ErrorState error={q.error} onRetry={() => void q.refetch()} title="Could not load the custom fields" />;
  const defs = [...(q.data ?? [])].sort((a, b) => a.sortOrder - b.sortOrder || a.label.localeCompare(b.label));
  if (defs.length === 0) return null;
  const set = (key: string, v: unknown) => {
    const next = { ...value };
    if (v === '' || v === undefined) delete next[key];
    else next[key] = v;
    onChange(next);
  };
  return (
    <fieldset className="flex flex-col gap-3 rounded-card border border-border p-3" disabled={disabled}>
      <legend className="px-1 text-[13px] font-semibold">{title}</legend>
      <div className="grid gap-3 sm:grid-cols-2">
        {defs.map((d) =>
          d.type === 'BOOLEAN' ? (
            <div key={d.id} className="flex flex-col gap-1 self-end pb-1.5">
              <Checkbox label={`${d.label}${d.required ? ' *' : ''}`} checked={value[d.key] === true} onCheckedChange={(on) => set(d.key, on)} disabled={disabled} />
              {(errors[d.key] || d.helpText) && <p className={errors[d.key] ? 'pl-6 text-xs text-danger-fg' : 'pl-6 text-xs text-fg-subtle'}>{errors[d.key] ?? d.helpText}</p>}
            </div>
          ) : (
            <Field key={d.id} label={d.label} required={d.required} hint={d.helpText ?? (d.inherited ? 'Defined on a parent category' : undefined)} error={errors[d.key]}>
              {({ id, describedBy, invalid }) =>
                d.type === 'DROPDOWN' ? (
                  <Select
                    id={id}
                    aria-describedby={describedBy}
                    invalid={invalid}
                    disabled={disabled}
                    value={typeof value[d.key] === 'string' ? (value[d.key] as string) : null}
                    onValueChange={(v) => set(d.key, v ?? '')}
                    options={(d.options ?? []).map((o) => ({ value: o, label: o }))}
                  />
                ) : (
                  <Input
                    id={id}
                    aria-describedby={describedBy}
                    aria-invalid={invalid || undefined}
                    disabled={disabled}
                    type={d.type === 'DATE' ? 'date' : d.type === 'NUMBER' ? 'number' : 'text'}
                    inputMode={d.type === 'NUMBER' ? 'decimal' : undefined}
                    value={value[d.key] === undefined || value[d.key] === null ? '' : String(value[d.key])}
                    onChange={(e) => set(d.key, d.type === 'NUMBER' && e.target.value !== '' && !Number.isNaN(Number(e.target.value)) ? Number(e.target.value) : e.target.value)}
                  />
                )
              }
            </Field>
          ),
        )}
      </div>
    </fieldset>
  );
}
