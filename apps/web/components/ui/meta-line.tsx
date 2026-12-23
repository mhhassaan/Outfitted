import { cn } from '@/lib/utils';

/**
 * Supporting text under a row title. The API sends parts joined with " · ". This splits them so each part
 * is its own span. The look (gap, tone, divider) lives in globals.css under `.meta-line`.
 */
export function MetaLine({ text, className }: { text: string; className?: string }) {
  const parts = text.split(' · ').filter(Boolean);
  return (
    <p title={text} className={cn('meta-line truncate text-xs', className)}>
      {parts.map((part, i) => (
        <span key={i} className="meta-part" data-kind={/^(Today|\d+ working days?)$/.test(part) ? 'wait' : undefined}>
          {part}
        </span>
      ))}
    </p>
  );
}
