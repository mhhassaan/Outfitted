'use client';

import { cva, type VariantProps } from 'class-variance-authority';
import { Loader2 } from 'lucide-react';
import Link from 'next/link';
import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react';
import { cn } from '@/lib/utils';

export const buttonVariants = cva(
  'press hit-slop capitalize inline-flex shrink-0 [&_svg]:shrink-0 select-none items-center justify-center gap-1.5 whitespace-nowrap rounded-control font-medium disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50',
  {
    variants: {
      variant: {
        primary: 'emboss emboss-primary bg-accent text-accent-fg hover:bg-accent-hover',
        secondary: 'emboss emboss-neutral bg-neutral-solid text-neutral-solid-fg',
        ghost: 'text-fg-muted hover:bg-surface-2 hover:text-fg',
        danger: 'emboss emboss-danger bg-danger text-white',
        success: 'emboss emboss-success bg-success-solid text-success-solid-fg',
        caution: 'emboss emboss-caution bg-warning-solid text-warning-solid-fg',
        info: 'emboss emboss-info border border-border-strong bg-info-solid text-info-solid-fg',
        'danger-ghost': 'text-danger-fg hover:bg-danger-bg',
        link: 'text-accent underline-offset-4 hover:underline',
      },
      size: {
        sm: 'h-7 px-2.5 text-[13px]',
        md: 'h-8 px-3 text-[13px]',
        lg: 'h-10 px-4 text-sm',
      },
    },
    defaultVariants: { variant: 'secondary', size: 'md' },
  },
);

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  loading?: boolean;
  leftIcon?: ReactNode;
  ref?: Ref<HTMLButtonElement>;
}

/** Loading shows a spinner and disables the button, so a double submit cannot happen (UI-005, UI-008). */
export function Button({ className, variant, size, loading, leftIcon, children, disabled, type = 'button', ref, ...props }: ButtonProps) {
  return (
    <button ref={ref} type={type} disabled={disabled || loading} aria-busy={loading || undefined} className={cn(buttonVariants({ variant, size }), className)} {...props}>
      {loading ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : leftIcon}
      {children}
    </button>
  );
}

export interface IconButtonProps extends Omit<ButtonProps, 'leftIcon' | 'children' | 'loading'> {
  /** Accessible name (UI-014). Also the tooltip text when wrapped in `<Tooltip>`. */
  label: string;
  children?: ReactNode;
}

export function IconButton({ label, className, variant = 'ghost', size = 'md', children, ...props }: IconButtonProps) {
  return (
    <Button variant={variant} aria-label={label} className={cn('px-0', size === 'sm' ? 'size-7' : size === 'lg' ? 'size-10' : 'size-8', className)} size={size} {...props}>
      {children}
    </Button>
  );
}

/** A link that looks like a button. Use instead of nesting <Button> inside <Link> (two tab stops, invalid HTML). */
export function LinkButton({
  href,
  children,
  variant = 'info',
  size = 'md',
  className,
  leftIcon,
}: {
  href: string;
  children: ReactNode;
  variant?: VariantProps<typeof buttonVariants>['variant'];
  size?: VariantProps<typeof buttonVariants>['size'];
  className?: string;
  leftIcon?: ReactNode;
}) {
  return (
    <Link href={href} className={cn(buttonVariants({ variant, size }), className)}>
      {leftIcon}
      {children}
    </Link>
  );
}
