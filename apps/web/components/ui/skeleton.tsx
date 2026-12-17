import type { HTMLAttributes } from 'react';
import { cn } from '@/lib/utils';

/** Placeholder with the final size of the content, so nothing jumps when data arrives (UI-008). */
export function Skeleton({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div aria-hidden className={cn('skeleton rounded-control', className)} {...props} />;
}
