import { cn } from '@/lib/utils';

/** Outfitted mark: an asset tag with a cut corner. The punched hole forms the letter O. Uses `currentColor`. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" role="img" aria-label="Outfitted" className={cn('size-7 shrink-0', className)} fill="currentColor">
      <path fillRule="evenodd" d="M12 3H20A9 9 0 0 1 29 12V17L17 29H12A9 9 0 0 1 3 20V12A9 9 0 0 1 12 3ZM16 8.5a5.5 5.5 0 1 0 0 11a5.5 5.5 0 1 0 0-11Z" />
    </svg>
  );
}

export function Logo({ className }: { className?: string }) {
  return (
    <div className={cn('flex items-center gap-2.5 font-semibold tracking-[-0.03em]', className)}>
      <LogoMark className="size-8 text-accent" />
      <span className="text-xl">Outfitted</span>
    </div>
  );
}
