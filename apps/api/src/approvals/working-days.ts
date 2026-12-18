const WEEKDAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'] as const;

/** Calendar date `YYYY-MM-DD` of an instant in a time zone (the company calendar is Asia/Karachi). */
export function localYmd(at: Date, timeZone = 'Asia/Karachi'): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
}

export interface WorkCalendar {
  /** Non-working weekdays, `SAT`, `SUN` (Setting `calendar.weekend`). */
  weekend: readonly string[];
  /** Holiday dates `YYYY-MM-DD` (Setting `calendar.holidays`). */
  holidays: readonly string[];
}

function ymdToUtc(ymd: string): Date {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function isWorkingDay(ymd: string, cal: WorkCalendar): boolean {
  const weekday = WEEKDAYS[ymdToUtc(ymd).getUTCDay()];
  return !cal.weekend.includes(weekday) && !cal.holidays.includes(ymd);
}

/**
 * Working days elapsed after `from` up to and including `to` (calendar dates in the company zone). A step activated
 * on Monday has waited 2 working days on Wednesday, whatever the time of day. Never negative.
 */
export function workingDaysBetween(from: Date, to: Date, cal: WorkCalendar, timeZone = 'Asia/Karachi'): number {
  const start = localYmd(from, timeZone);
  const end = localYmd(to, timeZone);
  if (end <= start) return 0;
  let n = 0;
  for (let t = ymdToUtc(start).getTime() + 86_400_000; t <= ymdToUtc(end).getTime(); t += 86_400_000) {
    if (isWorkingDay(new Date(t).toISOString().slice(0, 10), cal)) n += 1;
  }
  return n;
}

/** The instant (end of that company day, 23:59:59.999 local) of the next working day after `from`. */
export function endOfNextWorkingDay(from: Date, cal: WorkCalendar, timeZone = 'Asia/Karachi'): Date {
  let t = ymdToUtc(localYmd(from, timeZone)).getTime();
  for (let i = 0; i < 400; i++) {
    t += 86_400_000;
    const ymd = new Date(t).toISOString().slice(0, 10);
    if (isWorkingDay(ymd, cal)) return endOfLocalDay(ymd, timeZone);
  }
  throw new Error('no working day found within 400 days; check the calendar settings');
}

/** 23:59:59.999 of a company-zone calendar date as an instant. */
export function endOfLocalDay(ymd: string, timeZone = 'Asia/Karachi'): Date {
  // Find the UTC instant whose local date rolls over: probe the offset at noon of that date.
  const noon = new Date(`${ymd}T12:00:00Z`);
  const local = new Intl.DateTimeFormat('en-GB', { timeZone, hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(
    noon,
  );
  const get = (t: string) => Number(local.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour') % 24, get('minute'), get('second'));
  const offsetMs = asUtc - noon.getTime();
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 23, 59, 59, 999) - offsetMs);
}
