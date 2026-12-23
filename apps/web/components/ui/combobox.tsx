'use client';

import { Combobox as BaseCombobox } from '@base-ui/react/combobox';
import { Check, ChevronsUpDown, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { cn } from '@/lib/utils';
import { controlClass } from './field';

export interface ComboboxOption {
  value: string;
  label: string;
  description?: string;
}

export interface ComboboxProps {
  value: ComboboxOption | null;
  onValueChange: (value: ComboboxOption | null) => void;
  /** Options to show. For an async picker pass the current API matches and handle `onSearch`. */
  options: ComboboxOption[];
  /** Called with the typed text (debounce in the caller, or use `useDebounced`). Passing it turns off client-side filtering. */
  onSearch?: (query: string) => void;
  loading?: boolean;
  placeholder?: string;
  emptyText?: string;
  id?: string;
  disabled?: boolean;
  invalid?: boolean;
  clearable?: boolean;
  className?: string;
  'aria-describedby'?: string;
  'aria-label'?: string;
}

/** Searchable picker. Sync (filters options locally) or async (server search through `onSearch`). */
export function Combobox({
  value,
  onValueChange,
  options,
  onSearch,
  loading,
  placeholder = 'Search…',
  emptyText = 'No matches',
  id,
  disabled,
  invalid,
  clearable = true,
  className,
  ...aria
}: ComboboxProps) {
  // The box shows the label of the chosen option, also when the form starts with a value (an edit screen).
  const [input, setInput] = useState(value?.label ?? '');
  useEffect(() => {
    setInput(value?.label ?? '');
  }, [value?.value, value?.label]);
  const items = value && !options.some((o) => o.value === value.value) ? [value, ...options] : options;
  return (
    <BaseCombobox.Root
      items={items}
      value={value}
      onValueChange={(v) => onValueChange(v as ComboboxOption | null)}
      inputValue={input}
      onInputValueChange={(v, details) => {
        setInput(v);
        if (details.reason === 'input-change') onSearch?.(v);
      }}
      itemToStringLabel={(o: ComboboxOption) => o.label}
      itemToStringValue={(o: ComboboxOption) => o.value}
      isItemEqualToValue={(a: ComboboxOption, b: ComboboxOption) => a.value === b.value}
      filter={onSearch ? null : undefined}
      disabled={disabled}
    >
      <div className={cn('relative', className)}>
        <BaseCombobox.Input id={id} placeholder={placeholder} aria-invalid={invalid || undefined} className={cn(controlClass, 'h-8 pr-14 pl-2.5')} {...aria} />
        <div className="absolute inset-y-0 right-1 flex items-center gap-0.5">
          {clearable && value && (
            <BaseCombobox.Clear aria-label="Clear" className="press flex size-6 items-center justify-center rounded text-fg-subtle hover:text-fg">
              <X className="size-3.5" aria-hidden />
            </BaseCombobox.Clear>
          )}
          <BaseCombobox.Trigger aria-label="Open list" className="press flex size-6 items-center justify-center rounded text-fg-subtle hover:text-fg">
            <ChevronsUpDown className="size-3.5" aria-hidden />
          </BaseCombobox.Trigger>
        </div>
      </div>
      <BaseCombobox.Portal>
        <BaseCombobox.Positioner sideOffset={4} className="z-50 outline-none">
          <BaseCombobox.Popup className="float-popup max-h-72 w-[var(--anchor-width)] min-w-56 overflow-y-auto rounded-card border border-border bg-surface p-1 shadow-[var(--shadow-float)] outline-none">
            <BaseCombobox.Empty className="px-2 py-3 text-center text-[13px] text-fg-muted empty:hidden">{loading ? 'Searching…' : emptyText}</BaseCombobox.Empty>
            <BaseCombobox.List>
              {(o: ComboboxOption) => (
                <BaseCombobox.Item
                  key={o.value}
                  value={o}
                  className="flex cursor-default items-center gap-2 rounded-[5px] px-2 py-1.5 text-[13px] outline-none select-none data-[highlighted]:bg-accent-soft"
                >
                  <BaseCombobox.ItemIndicator className="w-3.5 shrink-0">
                    <Check className="size-3.5" aria-hidden />
                  </BaseCombobox.ItemIndicator>
                  <span className="min-w-0 flex-1 truncate">{o.label}</span>
                  {o.description && <span className="truncate text-xs text-fg-subtle">{o.description}</span>}
                </BaseCombobox.Item>
              )}
            </BaseCombobox.List>
          </BaseCombobox.Popup>
        </BaseCombobox.Positioner>
      </BaseCombobox.Portal>
    </BaseCombobox.Root>
  );
}
