import clsx, { type ClassValue } from 'clsx';

export function cn(...inputs: ClassValue[]): string {
  return clsx(inputs);
}

/** `Intl.PluralRules` based pluralisation: plural(1, 'asset') -> "1 asset", plural(2, 'asset') -> "2 assets". */
export function plural(n: number, one: string, other = `${one}s`): string {
  const rule = new Intl.PluralRules('en').select(n);
  return `${n.toLocaleString('en-US')} ${rule === 'one' ? one : other}`;
}

/** Only same-site relative paths are allowed as returnTo values (UI-024). */
export function safeReturnTo(raw: string | null | undefined, fallback = '/dashboard'): string {
  if (!raw || !raw.startsWith('/') || raw.startsWith('//') || raw.startsWith('/\\') || /[\r\n]/.test(raw)) return fallback;
  if (raw.startsWith('/login') || raw.startsWith('/first-login')) return fallback;
  return raw;
}

/** Sentence case for enum values: IN_REPAIR -> "In repair". */
export function sentenceCase(value: string): string {
  // Words in capitals (PKR, SLA, NTN) stay as they are; the rest is lower case with a capital first letter.
  const words = value.replace(/[_-]+/g, ' ').trim().split(/\s+/);
  const out = words.map((w) => (/^[A-Z]{2,}$/.test(w) ? w : w.toLowerCase()));
  const first = out[0] ?? '';
  out[0] = /^[A-Z]{2,}$/.test(first) ? first : first.charAt(0).toUpperCase() + first.slice(1);
  return out.join(' ');
}
