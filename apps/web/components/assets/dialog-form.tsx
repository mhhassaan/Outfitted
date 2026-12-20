'use client';

import { useEffect, useId, useRef, type ReactNode } from 'react';
import { FormProvider, type FieldValues, type UseFormReturn } from 'react-hook-form';
import type { z } from 'zod';
import { FormRootError } from '@/components/forms/form';
import { Button, Dialog, notify } from '@/components/ui';
import { applyApiErrors, useApiForm } from '@/lib/forms';
import type { ApiError } from '@/lib/api/errors';
import { sentenceCase } from '@/lib/utils';

export interface DialogFormProps<S extends z.ZodType<FieldValues, FieldValues>> {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: ReactNode;
  schema: S;
  defaultValues: z.input<S>;
  submitLabel: string;
  successMessage?: string;
  destructive?: boolean;
  /** Throw to keep the dialog open (server errors are mapped onto fields, UI-005). */
  onSubmit: (values: z.output<S>, form: UseFormReturn<z.input<S>, unknown, z.output<S>>) => Promise<unknown> | unknown;
  /** Content above the fields (current holder, warnings). */
  banner?: ReactNode;
  children: ReactNode;
  className?: string;
}

/**
 * A dialog around a react-hook-form form: resets when it opens, submit button in the footer, field errors from the
 * API on the fields and the rest in a banner, focus on Cancel for destructive actions (UI-005, UI-010, UI-026).
 */
export function DialogForm<S extends z.ZodType<FieldValues, FieldValues>>({
  open,
  onOpenChange,
  title,
  description,
  schema,
  defaultValues,
  submitLabel,
  successMessage,
  destructive,
  onSubmit,
  banner,
  children,
  className,
}: DialogFormProps<S>) {
  const form = useApiForm(schema, { defaultValues: defaultValues as never });
  const formId = useId();
  const cancelRef = useRef<HTMLButtonElement>(null);
  const defaults = useRef(defaultValues);
  defaults.current = defaultValues;
  useEffect(() => {
    if (open) form.reset(defaults.current);
  }, [open]);

  const submit = form.handleSubmit(async (values) => {
    try {
      await onSubmit(values, form);
      if (successMessage) notify.success(successMessage);
      onOpenChange(false);
    } catch (e) {
      const mapped = applyApiErrors(form as unknown as UseFormReturn<FieldValues>, e);
      if (!mapped && (e as ApiError)?.status === 0) notify.error(e);
    }
  });
  const busy = form.formState.isSubmitting;
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => (busy ? undefined : onOpenChange(o))}
      title={title}
      description={description}
      initialFocus={destructive ? cancelRef : undefined}
      className={className ?? 'max-w-lg'}
      footer={
        <>
          <Button ref={cancelRef} onClick={() => onOpenChange(false)} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" form={formId} variant={destructive ? 'danger' : 'primary'} loading={busy}>
            {submitLabel}
          </Button>
        </>
      }
    >
      <FormProvider {...(form as unknown as UseFormReturn<FieldValues>)}>
        <form id={formId} noValidate onSubmit={(e) => void submit(e)} className="flex max-h-[70dvh] flex-col gap-3 overflow-y-auto px-0.5 pb-0.5">
          {banner}
          <FormRootError />
          {children}
        </form>
      </FormProvider>
    </Dialog>
  );
}

export const optionsOf = (values: readonly string[]) => values.map((v) => ({ value: v, label: sentenceCase(v) }));
