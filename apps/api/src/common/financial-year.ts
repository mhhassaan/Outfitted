/**
 * The financial year runs 1 July to 30 June and is written `2025-26` everywhere (SRS 5.2, FR-RPT-014).
 * Input also accepts the older shapes `2025` (the starting year) and `2025-2026`; output is always `2025-26`.
 */
export interface FinancialYear {
  /** Calendar year in which the financial year starts. */
  startYear: number;
  /** `2025-26`. */
  label: string;
  /** 1 July, UTC. */
  start: Date;
  /** 30 June of the following year, UTC. */
  end: Date;
  /** 1 July of the following year, UTC (an exclusive upper bound). */
  next: Date;
}

export const formatFinancialYear = (startYear: number) => `${startYear}-${String((startYear + 1) % 100).padStart(2, '0')}`;

export function financialYearOf(startYear: number): FinancialYear {
  return {
    startYear,
    label: formatFinancialYear(startYear),
    start: new Date(Date.UTC(startYear, 6, 1)),
    end: new Date(Date.UTC(startYear + 1, 5, 30)),
    next: new Date(Date.UTC(startYear + 1, 6, 1)),
  };
}

/** The financial year that holds a calendar date (its UTC year and month). */
export const financialYearOfDate = (date: Date): FinancialYear => financialYearOf(date.getUTCFullYear() - (date.getUTCMonth() < 6 ? 1 : 0));

/** Parses `2025-26` (or the older `2025` and `2025-2026`). Returns null when the text is not a consecutive year range. */
export function parseFinancialYear(text: string | undefined | null): FinancialYear | null {
  const match = /^(\d{4})(?:-(\d{2}|\d{4}))?$/.exec((text ?? '').trim());
  if (!match) return null;
  const year = Number(match[1]);
  if (year < 1900 || year > 9998) return null;
  const end = match[2];
  if (end && Number(end) !== (end.length === 2 ? (year + 1) % 100 : year + 1)) return null;
  return financialYearOf(year);
}
