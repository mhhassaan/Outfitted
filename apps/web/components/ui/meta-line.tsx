import { Clock, User } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export interface MetaPart {
  /** Short label shown in the "labelled" look, for example "From". */
  label?: string;
  value: ReactNode;
  /** `person` and `time` get an icon in the "icons" look. `late` colors the time part. */
  kind?: 'person' | 'time' | 'text';
  late?: boolean;
}

/** Turns the API text ("Store Keeper · 5 working days") into parts. The API joins parts with " · ". */
function fromText(text: string): MetaPart[] {
  const raw = text.split(' · ').filter(Boolean);
  return raw.map((value, i) => {
    const wait = /^(Today|(\d+) working days?)$/.exec(value);
    if (wait) return { label: 'Waiting', value, kind: 'time', late: Number(wait[2] ?? 0) >= 5 };
    if (i === 0 && raw.some((r) => /^(Today|\d+ working days?)$/.test(r))) return { label: 'From', value, kind: 'person' };
    return { value, kind: 'text' };
  });
}

/**
 * Supporting text under a row title. Each part is its own span, so the look lives in CSS (`.meta-line` in
 * globals.css) and no separator character is needed.
 */
export function MetaLine({ text, parts, className }: { text?: string; parts?: MetaPart[]; className?: string }) {
  const list = parts ?? fromText(text ?? '');
  const title =
    text ??
    list
      .map((p) => (typeof p.value === 'string' ? p.value : ''))
      .filter(Boolean)
      .join(', ');
  return (
    <p title={title} className={cn('meta-line truncate text-xs', className)}>
      {list.map((p, i) => (
        <span key={i} className="meta-part" data-kind={p.kind ?? 'text'} data-late={p.late || undefined}>
          {p.kind === 'person' && <User className="meta-icon" aria-hidden />}
          {p.kind === 'time' && <Clock className="meta-icon" aria-hidden />}
          {p.label && <span className="meta-label">{p.label}</span>}
          <span className="meta-value">{p.value}</span>
        </span>
      ))}
    </p>
  );
}
