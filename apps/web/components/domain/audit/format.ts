import { TIME_ZONE } from '@/lib/format';
import { sentenceCase } from '@/lib/utils';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const f = new Intl.DateTimeFormat('en-US', { timeZone: TIME_ZONE, year: 'numeric', month: 'numeric', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });

/** `17 Dec 2026, 14:30:05` in Asia/Karachi. Audit times show seconds because order within a minute matters. */
export function formatAuditTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const m: Record<string, string> = {};
  for (const p of f.formatToParts(d)) m[p.type] = p.value;
  return `${m.day} ${MONTHS[Number(m.month) - 1]} ${m.year}, ${m.hour}:${m.minute}:${m.second}`;
}

/** `asset.create` becomes "Asset create"; `stock.issue.denied` becomes "Stock issue denied". */
export function actionLabel(action: string): string {
  return sentenceCase(action.replace(/\./g, ' '));
}

export const shortId = (id: string | null | undefined): string => (id ? `${id.slice(0, 8)}…` : '—');

/** Where the record itself lives in the app, if it has a screen. */
export function recordHref(type: string, id: string | null): string | null {
  if (!id) return null;
  if (type === 'asset') return `/assets/${id}`;
  if (type === 'user') return `/employees/${id}`;
  if (type === 'employee_event') return null;
  return null;
}

/** The date `YYYY-MM-DD` typed in a filter as an instant at 00:00 Asia/Karachi (UTC+5, no daylight saving). */
export function karachiStart(date: string, addDays = 0): string {
  const d = new Date(`${date}T00:00:00+05:00`);
  d.setUTCDate(d.getUTCDate() + addDays);
  return d.toISOString();
}

/** Inverse of `karachiStart` for showing a stored filter in a date input. */
export function karachiDate(iso: string | undefined, minusDays = 0): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  d.setUTCDate(d.getUTCDate() - minusDays);
  const k = new Date(d.getTime() + 5 * 3600_000);
  return k.toISOString().slice(0, 10);
}
