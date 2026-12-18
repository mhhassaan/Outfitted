import type { CsvColumn } from '../master/csv/csv';

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Columns of the license CSV export (SCR-32). Money columns only for callers who may see cost (UI-021). */
export function licenseCsvColumns(cost: boolean): CsvColumn<Row>[] {
  const cols: CsvColumn<Row>[] = [
    { header: 'Product', value: (r) => r.name },
    { header: 'Vendor', value: (r) => r.vendor?.name },
    { header: 'Category', value: (r) => r.category?.name },
    { header: 'Type', value: (r) => r.licenseType },
    { header: 'Status', value: (r) => r.status },
    { header: 'Seats bought', value: (r) => r.seatsBought, type: 'number' },
    { header: 'Seats assigned', value: (r) => r.seatsAssigned, type: 'number' },
    { header: 'Seats free', value: (r) => r.seatsFree, type: 'number' },
    { header: 'Billing', value: (r) => r.billingCycle },
    { header: 'Start date', value: (r) => r.startDate, type: 'date' },
    { header: 'Renewal date', value: (r) => r.renewalDate, type: 'date' },
    { header: 'Auto-renew', value: (r) => (r.autoRenew ? 'Yes' : 'No') },
    { header: 'Owner', value: (r) => r.owner?.name },
    { header: 'Cost department', value: (r) => r.costDepartment?.name },
    { header: 'Admin account', value: (r) => r.adminAccount },
  ];
  if (cost) {
    cols.push(
      { header: 'Currency', value: (r) => r.currency },
      { header: 'Cost per seat', value: (r) => r.costPerSeat, type: 'number' },
      { header: 'Rate to PKR', value: (r) => r.exchangeRateToPkr, type: 'number' },
      { header: 'Rate date', value: (r) => r.exchangeRateDate, type: 'date' },
      { header: 'Monthly cost (PKR)', value: (r) => r.monthlyCostPkr, type: 'number' },
      { header: 'Annual cost (PKR)', value: (r) => r.annualCostPkr, type: 'number' },
      { header: 'Unused seat cost per month (PKR)', value: (r) => r.unusedSeatCostPkr, type: 'number' },
    );
  }
  return cols;
}
