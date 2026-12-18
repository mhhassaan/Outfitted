import type { CsvColumn } from '../master/csv/csv';

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Columns of the asset CSV export (SCR-15). Cost columns exist only for callers with assets.cost.read or reports.finance (UI-021, T-60). */
export function assetCsvColumns(cost: boolean): CsvColumn<Row>[] {
  const cols: CsvColumn<Row>[] = [
    { header: 'Tag', value: (r) => r.tag },
    { header: 'Serial', value: (r) => r.serial },
    { header: 'Category', value: (r) => r.itemModel?.categoryName },
    { header: 'Manufacturer', value: (r) => r.itemModel?.manufacturer },
    { header: 'Model', value: (r) => r.itemModel?.name },
    { header: 'Status', value: (r) => r.status },
    { header: 'Condition', value: (r) => r.condition },
    { header: 'Location', value: (r) => r.location?.path },
    { header: 'Holder', value: (r) => r.currentHolder?.name },
    { header: 'Holder code', value: (r) => r.currentHolder?.employeeCode },
    { header: 'Purchase date', value: (r) => r.purchaseDate, type: 'date' },
    { header: 'Warranty end', value: (r) => r.warrantyEnd, type: 'date' },
    { header: 'Vendor', value: (r) => r.vendor?.name },
    { header: 'Invoice ref', value: (r) => r.invoiceRef },
    { header: 'Label prints', value: (r) => r.labelPrintCount, type: 'number' },
  ];
  if (cost) {
    cols.push(
      { header: 'Currency', value: (r) => r.currency },
      { header: 'Purchase cost', value: (r) => r.purchaseCost, type: 'number' },
      { header: 'Tax', value: (r) => r.taxAmount, type: 'number' },
      { header: 'Salvage value', value: (r) => r.salvageValue, type: 'number' },
      { header: 'Book value', value: (r) => r.bookValue, type: 'number' },
    );
  }
  return cols;
}
