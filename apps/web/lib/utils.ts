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
  const s = value.replace(/[_-]+/g, ' ').trim().toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
}
