import { toCsv } from '../master/csv/csv';
import { assetCsvColumns } from './asset-export';

const row = {
  tag: 'OFT-LAP-00001',
  serial: '=SUM(A1)',
  status: 'IN_STOCK',
  condition: 'GOOD',
  itemModel: { name: 'ThinkPad', manufacturer: 'Lenovo', categoryName: 'Laptop' },
  location: { path: '/HQ/Floor 1/Store' },
  currentHolder: null,
  purchaseDate: '2026-03-01',
  warrantyEnd: null,
  vendor: { name: 'Vendor' },
  invoiceRef: 'INV-1',
  labelPrintCount: 0,
  currency: 'PKR',
  purchaseCost: '250000.00',
  taxAmount: '1.00',
  salvageValue: '0.00',
  bookValue: '200000.00',
};

describe('asset CSV export (SCR-15, UI-021)', () => {
  it('has no cost columns without cost rights', () => {
    const headers = assetCsvColumns(false).map((c) => c.header);
    expect(headers).toContain('Tag');
    for (const h of ['Purchase cost', 'Tax', 'Salvage value', 'Book value', 'Currency']) expect(headers).not.toContain(h);
    expect(toCsv(assetCsvColumns(false), [row])).not.toContain('250000');
  });

  it('adds cost columns for cost readers and keeps cells formula safe', () => {
    const csv = toCsv(assetCsvColumns(true), [row], { bom: true });
    expect(csv).toContain('Purchase cost');
    expect(csv).toContain('250000.00');
    expect(csv).not.toContain(',=SUM');
    expect(csv.startsWith('\uFEFF')).toBe(true);
  });
});
