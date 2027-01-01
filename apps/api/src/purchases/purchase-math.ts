import { Prisma } from '@prisma/client';
import { ApiError } from '../common/api-error';
import type { PricedLineBody } from './purchases.dto';

const MAX_MONEY = new Prisma.Decimal('999999999999.99');
const ZERO = new Prisma.Decimal(0);
type MoneyInput = string | number | Prisma.Decimal;

export function money(value: MoneyInput, field: string, zeroAllowed = false): Prisma.Decimal {
  const amount = new Prisma.Decimal(value);
  if (!amount.isFinite() || amount.decimalPlaces() > 2 || amount.lt(0) || (!zeroAllowed && amount.isZero()) || amount.gt(MAX_MONEY)) {
    throw ApiError.validation([{ field, message: zeroAllowed ? 'must be a nonnegative amount with up to two decimal places' : 'must be a positive amount with up to two decimal places' }]);
  }
  return amount;
}

export function taxRate(value: MoneyInput): Prisma.Decimal {
  const rate = money(value, 'taxRate', true);
  if (rate.gt(100)) throw ApiError.validation([{ field: 'taxRate', message: 'must be 0 to 100 percent' }]);
  return rate;
}

export function totals(lines: { quantity: MoneyInput; unitPrice: MoneyInput; taxRate: MoneyInput }[]) {
  let net = ZERO;
  let salesTax = ZERO;
  for (const line of lines) {
    const value = new Prisma.Decimal(line.quantity).mul(line.unitPrice).toDecimalPlaces(2);
    net = net.add(value);
    salesTax = salesTax.add(value.mul(line.taxRate).div(100).toDecimalPlaces(2));
  }
  const gross = money(net.add(salesTax), 'lines', true);
  return { net, salesTax, gross };
}

export function parseDate(value: string, field: string): Date {
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) throw ApiError.validation([{ field, message: 'must be a calendar date in YYYY-MM-DD format' }]);
  return date;
}

export function companyDate(instant: Date): Date {
  // Pakistan Standard Time (SRS 7.6).
  return parseDate(new Date(instant.getTime() + 5 * 60 * 60 * 1000).toISOString().slice(0, 10), 'date');
}

export function reason(value: string | undefined): string {
  const result = value?.trim() ?? '';
  if (result.length < 10 || result.length > 1000) throw ApiError.validation([{ field: 'reason', message: 'must be 10 to 1,000 characters' }]);
  return result;
}

export function pricesFor<T extends { id: string; taxRate: Prisma.Decimal }>(lines: T[], priced: PricedLineBody[]) {
  const changes = new Map(priced.map((line) => [line.id, line]));
  if (changes.size !== priced.length || priced.some((change) => !lines.some((line) => line.id === change.id))) {
    throw ApiError.validation([{ field: 'lines', message: 'each line must belong to this record and appear once' }]);
  }
  return lines.map((line) => {
    const change = changes.get(line.id);
    return { line, price: change ? money(change.unitPrice, 'unitPrice') : undefined, rate: change?.taxRate == null ? line.taxRate : taxRate(change.taxRate) };
  });
}

export function poNumber(number: number): string {
  return `PO-${String(number).padStart(6, '0')}`;
}

export function draftOnly(status: string): void {
  if (status !== 'DRAFT') throw new ApiError('INVALID_TRANSITION', 'Only a draft can be changed', { status });
}

export function purchaseSearch(query: string, prefix: 'PR' | 'PO'): number | undefined {
  const value = query.trim().toUpperCase().replace(`${prefix}-`, '');
  const numeric = Number(value);
  return /^\d+$/.test(value) && numeric <= 2_147_483_647 ? numeric : undefined;
}

interface InvoicedReceipt {
  status: string;
  invoiceSubtotal: Prisma.Decimal | null;
  invoiceTaxAmount: Prisma.Decimal | null;
  withholdingTaxAmount: Prisma.Decimal;
  netPayable: Prisma.Decimal;
}

/**
 * What the posted goods receipts invoiced against an order: net, sales tax, withholding tax and the net payable to the vendor.
 * The order header keeps the amounts expected when it was raised; these are the actual invoice figures. Null before any posted receipt.
 */
export function invoicedTotals(receipts: InvoicedReceipt[]) {
  const posted = receipts.filter((receipt) => receipt.status === 'POSTED');
  if (!posted.length) return null;
  const sum = (pick: (receipt: InvoicedReceipt) => Prisma.Decimal | null) => posted.reduce((total, receipt) => total.add(pick(receipt) ?? ZERO), ZERO);
  const net = sum((r) => r.invoiceSubtotal);
  const salesTax = sum((r) => r.invoiceTaxAmount);
  return { receiptCount: posted.length, net, salesTax, gross: net.add(salesTax), withholdingTaxAmount: sum((r) => r.withholdingTaxAmount), netPayable: sum((r) => r.netPayable) };
}
