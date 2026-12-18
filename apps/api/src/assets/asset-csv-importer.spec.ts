import { looksLikeFormula } from './asset-csv-importer';

describe('csv formula guard', () => {
  it('refuses cells that a spreadsheet would evaluate', () => {
    for (const v of ['=SUM(A1)', '+1+1', '-2+3', '@cmd', '\tx']) expect(looksLikeFormula(v)).toBe(true);
    for (const v of ['ThinkPad', 'SN-1/2', '']) expect(looksLikeFormula(v)).toBe(false);
  });
});
