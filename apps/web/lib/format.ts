/** Formatters for UI-016 (dates in Asia/Karachi, money with currency code) and UI-021 (masked values). */
export const TIME_ZONE = 'Asia/Karachi';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const dateParts = new Intl.DateTimeFormat('en-US', {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: 'numeric',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

function parts(input: string | Date) {
  const d = typeof input === 'string' ? new Date(input) : input;
  if (Number.isNaN(d.getTime())) return null;
  const map: Record<string, string> = {};
  for (const p of dateParts.formatToParts(d)) map[p.type] = p.value;
  return { day: map.day, month: MONTHS[Number(map.month) - 1], year: map.year, hour: map.hour, minute: map.minute };
}

/** `05 Mar 2026`. A date-only string (`2026-03-05`) is taken as that calendar day, not shifted by time zone. */
export function formatDate(input: string | Date | null | undefined): string {
  if (!input) return '—';
  if (typeof input === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input)) {
    const [y, m, d] = input.split('-');
    return `${d} ${MONTHS[Number(m) - 1]} ${y}`;
  }
  const p = parts(input);
  return p ? `${p.day} ${p.month} ${p.year}` : '—';
}

/** `05 Mar 2026, 14:30` in Asia/Karachi. */
export function formatDateTime(input: string | Date | null | undefined): string {
  if (!input) return '—';
  const p = parts(input);
  return p ? `${p.day} ${p.month} ${p.year}, ${p.hour}:${p.minute}` : '—';
}

const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });

/** Relative for the last week ("3 hours ago"), absolute after that (UI-016 and ui-direction). */
export function formatRelativeOrDate(input: string | Date | null | undefined, now: Date = new Date()): string {
  if (!input) return '—';
  const d = typeof input === 'string' ? new Date(input) : input;
  const diff = (d.getTime() - now.getTime()) / 1000;
  const abs = Math.abs(diff);
  if (abs > 7 * 86400) return formatDate(d);
  if (abs < 60) return rtf.format(Math.round(diff), 'second');
  if (abs < 3600) return rtf.format(Math.round(diff / 60), 'minute');
  if (abs < 86400) return rtf.format(Math.round(diff / 3600), 'hour');
  return rtf.format(Math.round(diff / 86400), 'day');
}

const moneyFmt = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** `PKR 1,250,000.00`. Amounts arrive as decimal strings or numbers. */
export function formatMoney(amount: string | number | null | undefined, currency = 'PKR'): string {
  if (amount === null || amount === undefined || amount === '') return '—';
  const n = typeof amount === 'number' ? amount : Number(amount);
  if (Number.isNaN(n)) return '—';
  return `${currency} ${moneyFmt.format(n)}`;
}

/** Short money for tiles: PKR 6.0M, PKR 1.3B. Below one million the whole number shows without paisa. */
export function formatMoneyCompact(amount: string | number | null | undefined, currency = 'PKR'): string {
  if (amount === null || amount === undefined || amount === '') return '—';
  const n = typeof amount === 'number' ? amount : Number(amount);
  if (Number.isNaN(n)) return '—';
  const abs = Math.abs(n);
  if (abs >= 1e9) return `${currency} ${(n / 1e9).toFixed(1)}B`;
  if (abs >= 1e6) return `${currency} ${(n / 1e6).toFixed(1)}M`;
  return `${currency} ${Math.round(n).toLocaleString('en-US')}`;
}

export const RESTRICTED_LABEL = 'Restricted';

export function formatNumber(n: number | null | undefined): string {
  return n === null || n === undefined ? '—' : n.toLocaleString('en-US');
}
