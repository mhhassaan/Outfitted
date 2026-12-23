'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useForm, type FieldValues, type UseFormProps, type UseFormReturn, type Path } from 'react-hook-form';
import type { z } from 'zod';
import { ApiError } from './api/errors';

/** react-hook-form + zod; validates on blur and on submit (UI-005). Keep the schema in step with the API DTO. */
export function useApiForm<S extends z.ZodType<FieldValues, FieldValues>>(schema: S, options: Omit<UseFormProps<z.input<S>, unknown, z.output<S>>, 'resolver'> = {}) {
  return useForm<z.input<S>, unknown, z.output<S>>({
    mode: 'onBlur',
    reValidateMode: 'onChange',
    ...options,
    // The zod 4 resolver typing is looser than RHF's generics; the runtime contract is the same.
    resolver: zodResolver(schema as never) as never,
  });
}

/**
 * Maps `details.fields[{field,message}]` of a 400 VALIDATION_FAILED onto the form (UI-005). Returns true when every
 * issue found a field; fields the form does not know are collected in `root.server` so nothing is lost.
 */
export function applyApiErrors<T extends FieldValues>(form: UseFormReturn<T, unknown, FieldValues>, error: unknown, known?: readonly string[]): boolean {
  if (!(error instanceof ApiError)) {
    form.setError('root.server', { type: 'server', message: error instanceof Error ? error.message : 'Something went wrong' });
    return false;
  }
  const fields = error.fields;
  // A field the form does not show cannot display its message, so those messages go to the banner.
  known ??= Object.keys(form.getValues() as Record<string, unknown>);
  const leftovers: string[] = [];
  let first = true;
  for (const f of fields) {
    if (known && !known.includes(f.field.split('.')[0])) {
      leftovers.push(`${f.field}: ${f.message}`);
      continue;
    }
    form.setError(f.field as Path<T>, { type: 'server', message: f.message }, { shouldFocus: first });
    first = false;
  }
  if (!fields.length || leftovers.length) {
    form.setError('root.server', { type: 'server', message: [fields.length ? '' : error.message, ...leftovers].filter(Boolean).join(' ') });
  }
  return fields.length > 0 && leftovers.length === 0;
}
