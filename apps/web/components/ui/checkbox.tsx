'use client';

import { Checkbox as BaseCheckbox } from '@base-ui/react/checkbox';
import { Switch as BaseSwitch } from '@base-ui/react/switch';
import { Check, Minus } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export interface CheckboxProps {
  checked?: boolean;
  indeterminate?: boolean;
  onCheckedChange?: (checked: boolean) => void;
  disabled?: boolean;
  id?: string;
  /** Visible label. Without it pass `aria-label`. */
  label?: ReactNode;
  'aria-label'?: string;
  className?: string;
}

export function Checkbox({ label, className, onCheckedChange, ...props }: CheckboxProps) {
  const box = (
    <BaseCheckbox.Root
      {...props}
      onCheckedChange={(v) => onCheckedChange?.(v)}
      className="press emboss hit-slop flex size-4 data-[checked]:[--e-base:var(--accent)] data-[indeterminate]:[--e-base:var(--accent)] shrink-0 items-center justify-center rounded-[4px] border border-border-strong bg-surface data-[checked]:border-accent data-[checked]:bg-accent data-[indeterminate]:border-accent data-[indeterminate]:bg-accent data-[checked]:text-accent-fg data-[indeterminate]:text-accent-fg"
    >
      <BaseCheckbox.Indicator className="flex">
        {props.indeterminate ? <Minus className="size-3" strokeWidth={3} aria-hidden /> : <Check className="size-3" strokeWidth={3} aria-hidden />}
      </BaseCheckbox.Indicator>
    </BaseCheckbox.Root>
  );
  if (!label) return <span className={cn('inline-flex', className)}>{box}</span>;
  return (
    <label className={cn('inline-flex cursor-pointer items-center gap-2 text-[13px]', className)}>
      {box}
      {label}
    </label>
  );
}

export interface SwitchProps {
  checked?: boolean;
  onCheckedChange?: (checked: boolean) => void;
  disabled?: boolean;
  label?: ReactNode;
  'aria-label'?: string;
  className?: string;
}

export function Switch({ label, className, onCheckedChange, ...props }: SwitchProps) {
  const sw = (
    <BaseSwitch.Root
      {...props}
      onCheckedChange={(v) => onCheckedChange?.(v)}
      className="press hit-slop relative inline-flex h-5 w-9 shrink-0 items-center rounded-full bg-border-strong p-0.5 transition-colors duration-150 data-[checked]:bg-accent"
    >
      <BaseSwitch.Thumb className="block size-4 rounded-full bg-white shadow-sm transition-transform duration-150 ease-[var(--ease-out)] data-[checked]:translate-x-4" />
    </BaseSwitch.Root>
  );
  if (!label) return <span className={cn('inline-flex', className)}>{sw}</span>;
  return (
    <label className={cn('inline-flex cursor-pointer items-center gap-2 text-[13px]', className)}>
      {sw}
      {label}
    </label>
  );
}
