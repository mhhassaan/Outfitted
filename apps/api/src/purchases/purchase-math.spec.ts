import { Prisma } from '@prisma/client';
import { invoicedTotals } from './purchase-math';

const D = (v: string) => new Prisma.Decimal(v);
const receipt = (status: string, net: string, tax: string, withholding: string) => ({
  status,
  invoiceSubtotal: D(net),
  invoiceTaxAmount: D(tax),
  withholdingTaxAmount: D(withholding),
  netPayable: D(net).add(tax).sub(withholding),
});

describe('invoicedTotals', () => {
  it('is empty before a posted receipt', () => {
    expect(invoicedTotals([])).toBeNull();
    expect(invoicedTotals([receipt('REVERSED', '100', '0', '0')])).toBeNull();
  });
  it('adds up the posted receipts and shows withholding and the net payable', () => {
    const result = invoicedTotals([receipt('POSTED', '150000.00', '9000.00', '6360.00'), receipt('REVERSED', '5000.00', '0', '0'), receipt('POSTED', '10000.00', '600.00', '400.00')])!;
    expect(result.receiptCount).toBe(2);
    expect(result.net.toFixed(2)).toBe('160000.00');
    expect(result.salesTax.toFixed(2)).toBe('9600.00');
    expect(result.gross.toFixed(2)).toBe('169600.00');
    expect(result.withholdingTaxAmount.toFixed(2)).toBe('6760.00');
    expect(result.netPayable.toFixed(2)).toBe('162840.00');
  });
  it('treats a missing invoice amount as zero', () => {
    const result = invoicedTotals([{ ...receipt('POSTED', '0', '0', '0'), invoiceSubtotal: null, invoiceTaxAmount: null }])!;
    expect(result.gross.toFixed(2)).toBe('0.00');
  });
});
