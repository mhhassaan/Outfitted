import { cva, type VariantProps } from 'class-variance-authority';
import { AlertTriangle, Check, CircleDot, Clock, Info, Loader, Minus, Package, X, type LucideIcon } from 'lucide-react';
import type { HTMLAttributes, ReactNode } from 'react';
import { statusLook, type StatusIcon, type Tone } from '@/lib/status';
import { cn } from '@/lib/utils';

export const badgeVariants = cva('inline-flex h-6 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[6px] border px-2 text-xs font-medium', {
  variants: {
    tone: {
      success: 'border-success-border bg-success-bg text-success-fg',
      warning: 'border-warning-border bg-warning-bg text-warning-fg',
      danger: 'border-danger-border bg-danger-bg text-danger-fg',
      info: 'border-info-border bg-info-bg text-info-fg',
      neutral: 'border-neutral-border bg-neutral-bg text-neutral-fg',
    },
  },
  defaultVariants: { tone: 'neutral' },
});

export function Badge({ tone, className, children, icon, ...props }: HTMLAttributes<HTMLSpanElement> & VariantProps<typeof badgeVariants> & { icon?: ReactNode }) {
  return (
    <span className={cn(badgeVariants({ tone }), className)} {...props}>
      {icon}
      {children}
    </span>
  );
}

const ICONS: Record<StatusIcon, LucideIcon> = { check: Check, clock: Clock, alert: AlertTriangle, x: X, info: Info, dot: CircleDot, minus: Minus, progress: Loader, box: Package };

/** Status as icon + sentence-case text, never colour alone (UI-012). `value` is the API enum value, for example IN_REPAIR. */
export function StatusBadge({ value, label, className }: { value: string; label?: string; className?: string }) {
  const s = statusLook(value);
  const Icon = ICONS[s.icon];
  return (
    <Badge tone={s.tone as Tone} className={className} icon={<Icon className="size-3.5" strokeWidth={2} aria-hidden />}>
      {label ?? s.label}
    </Badge>
  );
}
