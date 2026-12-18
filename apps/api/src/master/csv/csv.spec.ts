import { BOM, CsvParseError, csvCell, parseCsv, toCsv, unescapeCell } from './csv';

describe('csv (FR-MDS-020, FR-MDS-025)', () => {
  it('parses quotes, escaped quotes, CRLF and drops the BOM and blank lines', () => {
    const rows = parseCsv(`${BOM}a,b,c\r\n"x, y","he said ""hi""",z\n\n1,,3`);
    expect(rows).toEqual([
      ['a', 'b', 'c'],
      ['x, y', 'he said "hi"', 'z'],
      ['1', '', '3'],
    ]);
  });

  it('keeps a line break inside a quoted cell and rejects an unclosed quote', () => {
    expect(parseCsv('a\n"two\nlines"')).toEqual([['a'], ['two\nlines']]);
    expect(() => parseCsv('a\n"open')).toThrow(CsvParseError);
  });

  it('makes text cells formula safe but leaves typed numbers and dates alone', () => {
    for (const lead of ['=', '+', '-', '@', '\t', '\r']) expect(csvCell(`${lead}1`)).toContain(`'${lead}`);
    expect(csvCell('=SUM(A1)')).toBe("'=SUM(A1)");
    expect(csvCell(-5, 'number')).toBe('-5');
    expect(csvCell('-5.50', 'number')).toBe('-5.50');
    expect(csvCell(new Date('2026-01-05T00:00:00Z'), 'date')).toBe('2026-01-05T00:00:00.000Z');
    expect(csvCell(null)).toBe('');
  });

  it('writes a BOM, CRLF rows and quotes cells that need it', () => {
    const out = toCsv([{ header: 'name', value: (r: { n: string }) => r.n }], [{ n: 'a,b' }, { n: '@cmd' }], { bom: true });
    expect(out.startsWith(BOM)).toBe(true);
    expect(out).toBe(`${BOM}name\r\n"a,b"\r\n'@cmd\r\n`);
  });

  it('reads back what a formula safe export wrote', () => {
    expect(unescapeCell("'=1+1")).toBe('=1+1');
    expect(unescapeCell("'plain")).toBe("'plain");
  });
});
