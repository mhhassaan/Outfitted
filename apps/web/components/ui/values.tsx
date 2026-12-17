import { formatDate, formatDateTime, formatMoney, RESTRICTED_LABEL } from '@/lib/format';
import { cn } from '@/lib/utils';
import { Lock } from 'lucide-react';

/** Money: `PKR 1,250,000.00`. `undefined` means the API omitted the value (no `assets.cost.read`): shows "Restricted" (UI-021). */
export function Money({ value, currency = 'PKR', restricted, className }: { value?: string | number | null; currency?: string; restricted?: boolean; className?: string }) {
  if (restricted || value === undefined) {
    return (
      <span className={cn('inline-flex items-center gap-1 text-fg-subtle', className)} title="You do not have access to this value">
        <Lock className="size-3" aria-hidden />
        {RESTRICTED_LABEL}
      </span>
    );
  }
  return <span className={cn('tnum whitespace-nowrap', className)}>{formatMoney(value, currency)}</span>;
}

export function DateText({ value, withTime, className }: { value?: string | Date | null; withTime?: boolean; className?: string }) {
  if (!value) return <span className={cn('text-fg-subtle', className)}>—</span>;
  const iso = typeof value === 'string' ? value : value.toISOString();
  return (
    <time dateTime={iso} className={cn('tnum whitespace-nowrap', className)}>
      {withTime ? formatDateTime(value) : formatDate(value)}
    </time>
  );
}
