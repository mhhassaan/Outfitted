'use client';

import { Select as BaseSelect } from '@base-ui/react/select';
import { Check, ChevronsUpDown } from 'lucide-react';
import { cn } from '@/lib/utils';
import { controlClass } from './field';

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface SelectProps {
  value: string | null;
  onValueChange: (value: string | null) => void;
  options: SelectOption[];
  placeholder?: string;
  id?: string;
  disabled?: boolean;
  invalid?: boolean;
  className?: string;
  'aria-describedby'?: string;
  'aria-label'?: string;
}

export function Select({ value, onValueChange, options, placeholder = 'Select…', id, disabled, invalid, className, ...aria }: SelectProps) {
  const items = options.map((o) => ({ value: o.value, label: o.label }));
  return (
    <div className={cn('min-w-0', className ?? 'w-full')}>
      <BaseSelect.Root items={items} value={value} onValueChange={(v) => onValueChange(v as string | null)} disabled={disabled}>
        <BaseSelect.Trigger id={id} aria-invalid={invalid || undefined} className={cn(controlClass, 'press flex h-8 items-center justify-between gap-2 px-2.5 text-left whitespace-nowrap')} {...aria}>
          <BaseSelect.Value placeholder={placeholder}>
            {(v: string | null) => (v ? (options.find((o) => o.value === v)?.label ?? v) : <span className="text-fg-subtle">{placeholder}</span>)}
          </BaseSelect.Value>
          <BaseSelect.Icon>
            <ChevronsUpDown className="size-3.5 text-fg-subtle" aria-hidden />
          </BaseSelect.Icon>
        </BaseSelect.Trigger>
        <BaseSelect.Portal>
          <BaseSelect.Positioner sideOffset={4} alignItemWithTrigger={false} className="z-50 outline-none">
            <BaseSelect.Popup className="float-popup max-h-72 min-w-[var(--anchor-width)] overflow-y-auto rounded-card border border-border bg-surface p-1 shadow-[var(--shadow-float)] outline-none">
              <BaseSelect.List>
                {options.map((o) => (
                  <BaseSelect.Item
                    key={o.value}
                    value={o.value}
                    disabled={o.disabled}
                    className="flex cursor-default items-center gap-2 rounded-[5px] py-1.5 pr-2 pl-2 pointer-coarse:py-2.5 text-[13px] outline-none select-none data-[disabled]:opacity-50 data-[highlighted]:bg-accent-soft"
                  >
                    <BaseSelect.ItemIndicator className="w-3.5">
                      <Check className="size-3.5" aria-hidden />
                    </BaseSelect.ItemIndicator>
                    <BaseSelect.ItemText className="col-start-2">{o.label}</BaseSelect.ItemText>
                  </BaseSelect.Item>
                ))}
              </BaseSelect.List>
            </BaseSelect.Popup>
          </BaseSelect.Positioner>
        </BaseSelect.Portal>
      </BaseSelect.Root>
    </div>
  );
}
