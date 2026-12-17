import { fromBuffer } from 'file-type';
import { ApiError } from '../../common/api-error';

/** Allowed attachment content (FR-MDS-018): detected from the bytes, never from the name or the header alone. */
export const ALLOWED_ATTACHMENT_TYPES: Record<string, { ext: string; names: string[] }> = {
  'application/pdf': { ext: 'pdf', names: ['pdf'] },
  'image/png': { ext: 'png', names: ['png'] },
  'image/jpeg': { ext: 'jpg', names: ['jpg', 'jpeg'] },
  'image/webp': { ext: 'webp', names: ['webp'] },
};

const SPREADSHEET_EXT = new Set(['csv', 'tsv', 'xls', 'xlsx', 'xlsm', 'ods']);
const SPREADSHEET_MIME = /(csv|spreadsheet|ms-excel|excel)/i;

export interface Sniffed {
  mime: string;
  ext: string;
}

/**
 * Content check by magic bytes. Spreadsheets and CSV are refused with 400 (alternative flows 3 and 5 of 3.2),
 * any other type outside the allowlist with 415, and a name or declared type that disagrees with the bytes with 400.
 */
export async function sniffAttachment(bytes: Buffer, originalName: string, declaredMime: string | undefined): Promise<Sniffed> {
  if (bytes.length === 0) throw ApiError.validation([{ field: 'file', message: 'the file is empty' }]);
  const nameExt = (originalName.split('.').pop() ?? '').toLowerCase();
  const found = await fromBuffer(bytes);
  const spreadsheet = SPREADSHEET_EXT.has(nameExt) || (declaredMime && SPREADSHEET_MIME.test(declaredMime)) || (found && ['xlsx', 'xls'].includes(found.ext));
  if (spreadsheet) throw ApiError.validation([{ field: 'file', message: 'spreadsheets and CSV files are not allowed as attachments' }]);
  const rule = found ? ALLOWED_ATTACHMENT_TYPES[found.mime] : undefined;
  if (!found || !rule)
    throw new ApiError('FILE_TYPE_NOT_ALLOWED', 'Only PDF, PNG, JPEG and WEBP files are allowed', { detected: found?.mime ?? 'unknown', allowed: Object.keys(ALLOWED_ATTACHMENT_TYPES) });
  if (!rule.names.includes(nameExt)) throw ApiError.validation([{ field: 'file', message: `the file name extension does not match the content (${found.mime})` }]);
  if (declaredMime && declaredMime !== 'application/octet-stream' && declaredMime !== found.mime) {
    throw ApiError.validation([{ field: 'file', message: `the declared content type ${declaredMime} does not match the content (${found.mime})` }]);
  }
  return { mime: found.mime, ext: rule.ext };
}

/** File name as stored data: no path, no control characters, at most 255 characters. */
export function cleanFileName(raw: string): string {
  const base = (raw.split(/[\\/]/).pop() ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim();
  return (base || 'file').slice(0, 255);
}
