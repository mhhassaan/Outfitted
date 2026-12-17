import { ApiError } from '../../common/api-error';
import { cleanFileName, sniffAttachment } from './attachment-sniff';

const PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n');
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c6300010000050001', 'hex');
const JPEG = Buffer.from('ffd8ffe000104a46494600010100000100010000ffdb004300', 'hex');
const ZIP = Buffer.from('504b0304140000000800', 'hex');

async function code(p: Promise<unknown>): Promise<string | undefined> {
  try {
    await p;
    return undefined;
  } catch (e) {
    return (e as ApiError).code;
  }
}

describe('sniffAttachment (FR-MDS-018)', () => {
  it('accepts PDF, PNG and JPEG by their bytes', async () => {
    expect(await sniffAttachment(PDF, 'invoice.pdf', 'application/pdf')).toEqual({ mime: 'application/pdf', ext: 'pdf' });
    expect((await sniffAttachment(PNG, 'a.png', 'image/png')).mime).toBe('image/png');
    expect((await sniffAttachment(JPEG, 'a.JPEG', 'image/jpeg')).ext).toBe('jpg');
  });

  it('rejects a name or header that disagrees with the bytes (400) and unknown content (415)', async () => {
    expect(await code(sniffAttachment(PNG, 'a.pdf', 'application/pdf'))).toBe('VALIDATION_FAILED');
    expect(await code(sniffAttachment(PDF, 'a.pdf', 'image/png'))).toBe('VALIDATION_FAILED');
    expect(await code(sniffAttachment(Buffer.from('MZ\x90\x00 not allowed'), 'a.pdf', 'application/pdf'))).toBe('FILE_TYPE_NOT_ALLOWED');
    expect(await code(sniffAttachment(Buffer.from('plain text'), 'notes.txt', 'text/plain'))).toBe('FILE_TYPE_NOT_ALLOWED');
  });

  it('rejects spreadsheets and CSV with 400 whatever the content', async () => {
    expect(await code(sniffAttachment(Buffer.from('a,b\n1,2'), 'data.csv', 'text/csv'))).toBe('VALIDATION_FAILED');
    expect(await code(sniffAttachment(ZIP, 'book.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'))).toBe('VALIDATION_FAILED');
    expect(await code(sniffAttachment(Buffer.alloc(0), 'a.pdf', undefined))).toBe('VALIDATION_FAILED');
  });

  it('cleans file names to plain data', () => {
    expect(cleanFileName('../../etc/passwd')).toBe('passwd');
    expect(cleanFileName('a\u0000b\nc.pdf')).toBe('abc.pdf');
    expect(cleanFileName('')).toBe('file');
    expect(cleanFileName('x'.repeat(400))).toHaveLength(255);
  });
});
