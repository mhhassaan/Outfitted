'use client';

import { AlertCircle } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Controller, FormProvider, useFormContext, type FieldValues, type Path, type UseFormReturn } from 'react-hook-form';
import { useRouter } from 'next/navigation';
import { applyApiErrors } from '@/lib/forms';
import { useBeforeUnload } from '@/lib/hooks/use-unsaved-changes';
import { cn } from '@/lib/utils';
import { ConfirmDialog } from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { Input, Textarea } from '@/components/ui/input';
import { Select, type SelectOption } from '@/components/ui/select';
import { Combobox, type ComboboxProps } from '@/components/ui/combobox';
import { Checkbox, Switch } from '@/components/ui/checkbox';
import { notify } from '@/components/ui/toaster';
import type { ApiError } from '@/lib/api/errors';

/**
 * `<Form>` wires react-hook-form to a `<form>`: validates, disables nothing by itself (use `form.formState.isSubmitting`
 * on the submit Button's `loading`), maps server VALIDATION_FAILED onto fields (UI-005) and guards leaving a dirty form (UI-018).
 */
export function Form<T extends FieldValues>({
  form,
  onSubmit,
  children,
  className,
  successMessage,
  guardUnsaved = true,
  id,
}: {
  form: UseFormReturn<T, unknown, FieldValues>;
  onSubmit: (values: T) => Promise<unknown> | unknown;
  children: ReactNode;
  className?: string;
  successMessage?: string;
  guardUnsaved?: boolean;
  /** Lets a submit button outside the form (drawer footer) use `form={id}`. */
  id?: string;
}) {
  const submit = form.handleSubmit(async (values) => {
    try {
      await onSubmit(values as T);
      if (successMessage) notify.success(successMessage);
    } catch (e) {
      const mapped = applyApiErrors(form, e);
      if (!mapped) notify.error(e as ApiError);
    }
  });
  const dirty = form.formState.isDirty && !form.formState.isSubmitSuccessful;
  return (
    <FormProvider {...(form as unknown as UseFormReturn<FieldValues>)}>
      {guardUnsaved && <UnsavedChangesGuard dirty={dirty} />}
      <form id={id} method="post" noValidate className={className} onSubmit={(e: FormEvent) => void submit(e)}>
        <FormRootError />
        {children}
      </form>
    </FormProvider>
  );
}

export function FormRootError() {
  const { formState } = useFormContext();
  const msg = (formState.errors.root as { server?: { message?: string } } | undefined)?.server?.message;
  if (!msg) return null;
  return (
    <div role="alert" className="mb-4 flex items-start gap-2 rounded-control border border-danger-border bg-danger-bg p-3 text-[13px] text-danger-fg">
      <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span>{msg}</span>
    </div>
  );
}

/**
 * Asks before the user leaves a dirty form (UI-018): tab close, in-app links and the back button.
 * Rendered by `<Form>`; use directly only on custom forms.
 */
export function UnsavedChangesGuard({ dirty }: { dirty: boolean }) {
  const router = useRouter();
  const [pending, setPending] = useState<null | { kind: 'link'; href: string } | { kind: 'back' }>(null);
  const bypass = useRef(false);
  useBeforeUnload(dirty);

  useEffect(() => {
    if (!dirty) return;
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
      const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!a || a.target === '_blank' || a.hasAttribute('download')) return;
      const url = new URL(a.href, location.href);
      if (url.origin !== location.origin || (url.pathname === location.pathname && url.search === location.search)) return;
      e.preventDefault();
      e.stopPropagation();
      setPending({ kind: 'link', href: url.pathname + url.search + url.hash });
    };
    document.addEventListener('click', onClick, true);
    history.pushState({ guard: true }, '', location.href);
    const onPop = () => {
      if (bypass.current) return;
      history.pushState({ guard: true }, '', location.href);
      setPending({ kind: 'back' });
    };
    window.addEventListener('popstate', onPop);
    return () => {
      document.removeEventListener('click', onClick, true);
      window.removeEventListener('popstate', onPop);
    };
  }, [dirty]);

  return (
    <ConfirmDialog
      open={pending !== null}
      onOpenChange={(o) => !o && setPending(null)}
      title="Discard unsaved changes?"
      description="You have changes that are not saved. If you leave now they will be lost."
      confirmLabel="Discard and leave"
      cancelLabel="Keep editing"
      destructive
      onConfirm={() => {
        const p = pending;
        setPending(null);
        bypass.current = true;
        if (p?.kind === 'link') router.push(p.href);
        else history.go(-2);
      }}
    />
  );
}

type Common<T extends FieldValues> = { name: Path<T>; label: string; required?: boolean; hint?: ReactNode; className?: string };

function useErr(name: string): string | undefined {
  const { formState } = useFormContext();
  const parts = name.split('.');
  let cur: unknown = formState.errors;
  for (const p of parts) cur = (cur as Record<string, unknown> | undefined)?.[p];
  return (cur as { message?: string } | undefined)?.message;
}

export function TextField<T extends FieldValues>({
  name,
  label,
  required,
  hint,
  className,
  type = 'text',
  ...rest
}: Common<T> & { type?: string; placeholder?: string; autoComplete?: string; disabled?: boolean; maxLength?: number; inputMode?: 'text' | 'numeric' | 'decimal' | 'email' }) {
  const { register } = useFormContext();
  const error = useErr(name);
  return (
    <Field label={label} required={required} hint={hint} error={error} className={className}>
      {({ id, describedBy, invalid }) => <Input id={id} type={type} aria-invalid={invalid || undefined} aria-describedby={describedBy} aria-required={required} {...rest} {...register(name)} />}
    </Field>
  );
}

export function TextareaField<T extends FieldValues>({ name, label, required, hint, className, ...rest }: Common<T> & { rows?: number; maxLength?: number; placeholder?: string }) {
  const { register } = useFormContext();
  const error = useErr(name);
  return (
    <Field label={label} required={required} hint={hint} error={error} className={className}>
      {({ id, describedBy, invalid }) => <Textarea id={id} aria-invalid={invalid || undefined} aria-describedby={describedBy} aria-required={required} {...rest} {...register(name)} />}
    </Field>
  );
}

export function SelectField<T extends FieldValues>({ name, label, required, hint, className, options, placeholder }: Common<T> & { options: SelectOption[]; placeholder?: string }) {
  const { control } = useFormContext();
  const error = useErr(name);
  return (
    <Field label={label} required={required} hint={hint} error={error} className={className}>
      {({ id, describedBy, invalid }) => (
        <Controller
          control={control}
          name={name}
          render={({ field }) => (
            <Select id={id} value={field.value ?? null} onValueChange={(v) => field.onChange(v ?? '')} options={options} placeholder={placeholder} invalid={invalid} aria-describedby={describedBy} />
          )}
        />
      )}
    </Field>
  );
}

/** Stores the chosen option `value` (the id) in the form. Pass `selected` so an existing id shows its label. */
export function ComboboxField<T extends FieldValues>({
  name,
  label,
  required,
  hint,
  className,
  options,
  selected,
  onSearch,
  loading,
  placeholder,
}: Common<T> & Pick<ComboboxProps, 'options' | 'onSearch' | 'loading' | 'placeholder'> & { selected?: ComboboxProps['value'] }) {
  const { control } = useFormContext();
  const error = useErr(name);
  return (
    <Field label={label} required={required} hint={hint} error={error} className={className}>
      {({ id, describedBy, invalid }) => (
        <Controller
          control={control}
          name={name}
          render={({ field }) => {
            const current = field.value
              ? (options.find((o) => o.value === field.value) ?? (selected?.value === field.value ? selected : { value: field.value as string, label: field.value as string }))
              : null;
            return (
              <Combobox
                id={id}
                value={current}
                onValueChange={(o) => field.onChange(o?.value ?? '')}
                options={options}
                onSearch={onSearch}
                loading={loading}
                placeholder={placeholder}
                invalid={invalid}
                aria-describedby={describedBy}
              />
            );
          }}
        />
      )}
    </Field>
  );
}

export function CheckboxField<T extends FieldValues>({ name, label, hint, className }: Omit<Common<T>, 'required'>) {
  const { control } = useFormContext();
  return (
    <div className={cn('flex flex-col gap-1', className)}>
      <Controller control={control} name={name} render={({ field }) => <Checkbox label={label} checked={!!field.value} onCheckedChange={field.onChange} />} />
      {hint && <p className="pl-6 text-xs text-fg-subtle">{hint}</p>}
    </div>
  );
}

export function SwitchField<T extends FieldValues>({ name, label, hint, className }: Omit<Common<T>, 'required'>) {
  const { control } = useFormContext();
  return (
    <div className={cn('flex flex-col gap-1', className)}>
      <Controller control={control} name={name} render={({ field }) => <Switch label={label} checked={!!field.value} onCheckedChange={field.onChange} />} />
      {hint && <p className="pl-11 text-xs text-fg-subtle">{hint}</p>}
    </div>
  );
}
