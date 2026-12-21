import { join } from 'node:path';
import PDFDocument from 'pdfkit';
import type { ReportColumn, ReportRow } from './report.types';

function fontFile(pkg: string, file: string): string {
  return join(require.resolve(`${pkg}/package.json`), '..', 'files', file);
}

const KARACHI_DATE = new Intl.DateTimeFormat('en-PK', { dateStyle: 'medium', timeZone: 'Asia/Karachi' });
const PKR = new Intl.NumberFormat('en-PK', { style: 'currency', currency: 'PKR', currencyDisplay: 'code' });

function displayValue(raw: ReportRow[string], column: ReportColumn): string {
  if (raw === null || raw === undefined) return '';
  if (column.type === 'money') return PKR.format(Number(raw));
  if (column.type === 'date' || column.type === 'datetime') {
    const date = new Date(String(raw));
    if (Number.isFinite(date.valueOf())) return KARACHI_DATE.format(date);
  }
  return String(raw);
}

/** A printable record of the person, each holding and the sign-off. */
export async function holdingsPdf(title: string, columns: readonly ReportColumn[], rows: readonly ReportRow[]): Promise<Buffer> {
  const doc = new PDFDocument({ size: 'A4', margin: 48, info: { Title: title } });
  doc.registerFont('latin', fontFile('@fontsource/noto-sans', 'noto-sans-latin-400-normal.woff'));
  doc.registerFont('arabic', fontFile('@fontsource/noto-naskh-arabic', 'noto-naskh-arabic-arabic-400-normal.woff'));
  const chunks: Buffer[] = [];
  doc.on('data', (chunk: Buffer) => chunks.push(chunk));
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });
  const text = (s: string) => doc.font(/[\u0600-\u06ff\u0750-\u077f\ufb50-\ufdff\ufe70-\ufeff]/.test(s) ? 'arabic' : 'latin').text(s);
  doc.fontSize(20);
  text(title).moveDown(0.5);
  doc.fontSize(13);
  text(String(rows[0]?.person ?? '')).moveDown();
  const holdingColumns = columns.filter((column) => column.key !== 'person');
  const holdings = rows.filter((row) => holdingColumns.some(({ key }) => row[key] != null));
  doc.fontSize(10);
  if (!holdings.length) text('No current holdings.').moveDown();
  for (const row of holdings) {
    if (doc.page.height - doc.page.margins.bottom - doc.y < 110) doc.addPage();
    for (const column of holdingColumns) {
      const value = displayValue(row[column.key], column);
      if (value) {
        doc.font('latin').text(`${column.label}  `, { continued: true });
        text(value);
      }
    }
    doc.moveDown();
  }
  if (doc.page.height - doc.page.margins.bottom - doc.y < 100) doc.addPage();
  doc.moveDown();
  text('Employee signature __________________________________  Date _______________').moveDown();
  text('Clearance sign-off  ___________________________________  Date _______________');
  doc.end();
  return done;
}
