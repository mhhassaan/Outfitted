/**
 * CSV reading and writing (FR-MDS-020, FR-MDS-025). RFC 4180: comma separated, double quote escaping,
 * CRLF or LF row ends. Writing makes a text cell formula-safe; reading never evaluates anything.
 */

export class CsvParseError extends Error {}

export const BOM = '\uFEFF';

/** Parses CSV text to rows of cells. A UTF-8 BOM is dropped. Blank lines are skipped. */
export function parseCsv(input: string): string[][] {
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;
  let quoted = false;
  let i = 0;
  const endCell = () => {
    row.push(cell);
    cell = '';
    quoted = false;
  };
  const endRow = () => {
    endCell();
    if (!(row.length === 1 && row[0] === '' && !quoted)) rows.push(row);
    row = [];
  };
  while (i < text.length) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i += 1;
        continue;
      }
      cell += c;
      i += 1;
      continue;
    }
    if (c === '"' && cell === '') {
      inQuotes = true;
      quoted = true;
      i += 1;
    } else if (c === ',') {
      endCell();
      i += 1;
    } else if (c === '\r' || c === '\n') {
      if (c === '\r' && text[i + 1] === '\n') i += 1;
      endRow();
      i += 1;
    } else {
      cell += c;
      i += 1;
    }
  }
  if (inQuotes) throw new CsvParseError('A quoted cell is not closed');
  if (cell !== '' || row.length > 0 || quoted) endRow();
  return rows;
}

export type CsvColumnType = 'text' | 'number' | 'date';

/**
 * One cell, formula-safe (FR-MDS-025): a text value that starts with `=`, `+`, `-`, `@`, a tab or a carriage
 * return gets a leading apostrophe, unless the column is typed number or date (so -5 stays -5).
 */
export function csvCell(value: unknown, type: CsvColumnType = 'text'): string {
  if (value === null || value === undefined) return '';
  let s: string;
  if (value instanceof Date) s = value.toISOString();
  else if (typeof value === 'bigint' || typeof value === 'number' || typeof value === 'boolean') s = String(value);
  else s = String(value);
  if (type === 'text' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export interface CsvColumn<T> {
  header: string;
  value: (row: T) => unknown;
  type?: CsvColumnType;
}

/** Builds a CSV document (CRLF row ends). With `bom` the text starts with the UTF-8 byte order mark. */
export function toCsv<T>(columns: readonly CsvColumn<T>[], rows: readonly T[], opts: { bom?: boolean } = {}): string {
  const lines = [columns.map((c) => csvCell(c.header)).join(',')];
  for (const r of rows) lines.push(columns.map((c) => csvCell(c.value(r), c.type ?? 'text')).join(','));
  return `${opts.bom ? BOM : ''}${lines.join('\r\n')}\r\n`;
}

/** Text of a cell as typed by the user: a formula-safe export writes `'=1+1`, so an apostrophe-led cell is read back as it was. */
export function unescapeCell(s: string): string {
  return /^'[=+\-@\t\r]/.test(s) ? s.slice(1) : s;
}
