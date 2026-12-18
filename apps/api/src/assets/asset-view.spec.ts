import { Prisma } from '@prisma/client';
import { AssetRow, toAssetView } from './asset-view';

const D = (v: string) => new Prisma.Decimal(v);
const row = {
  id: 'a1',
  tag: 'OFT-LAP-00001',
  serial: 'SN1',
  itemModelId: 'm1',
  status: 'ASSIGNED',
  condition: 'GOOD',
  locationId: 'l1',
  currentHolderId: 'u1',
  isLoanPool: false,
  lossReviewPending: false,
  disposalPending: false,
  pendingDisposalId: null,
  purchaseDate: new Date('2026-01-01T00:00:00Z'),
  purchaseCost: D('120000.00'),
  taxAmount: D('1000.00'),
  currency: 'PKR',
  vendorId: null,
  invoiceRef: null,
  warrantyEnd: null,
  inServiceDate: new Date('2026-01-10T00:00:00Z'),
  salvageValue: D('12000.00'),
  usefulLifeMonthsOverride: null,
  statusChangedAt: new Date('2026-01-10T00:00:00Z'),
  labelPrintedAt: null,
  labelPrintCount: 0,
  notes: null,
  customFields: {},
  version: 3,
  createdAt: new Date('2026-01-01T00:00:00Z'),
  updatedAt: new Date('2026-01-01T00:00:00Z'),
  itemModel: {
    id: 'm1',
    name: 'ThinkPad',
    manufacturer: 'Lenovo',
    modelNumber: 'T14',
    isSerialised: true,
    categoryId: 'c1',
    category: { id: 'c1', name: 'Laptop', usefulLifeMonths: 36, parent: null },
  },
  location: { id: 'l1', name: 'Room', type: 'ROOM', path: '/r' },
  currentHolder: { id: 'u1', name: 'Ali', employeeCode: 'E1', departmentId: null },
  vendor: null,
} as unknown as AssetRow;
const now = new Date('2026-03-20T00:00:00Z');

describe('asset view and cost masking (FR-AST-011)', () => {
  it('shows cost, tax, salvage, live book value and accumulated depreciation with cost rights', () => {
    const v = toAssetView(row, { cost: true, now });
    expect(v).toMatchObject({
      costMasked: false,
      purchaseCost: '120000.00',
      taxAmount: '1000.00',
      salvageValue: '12000.00',
      bookValue: '111000.00',
      accumulatedDepreciation: '9000.00',
      usefulLifeMonths: 36,
    });
  });
  it('nulls every money field and sets costMasked without cost rights', () => {
    const v = toAssetView(row, { cost: false, now });
    expect(v).toMatchObject({ costMasked: true, purchaseCost: null, taxAmount: null, salvageValue: null, bookValue: null, accumulatedDepreciation: null });
    expect(JSON.stringify(v)).not.toContain('120000');
    expect(JSON.stringify(v)).not.toContain('111000');
  });
  it('shows only the verdict of repair-or-replace without cost rights, never the amounts', () => {
    const v = toAssetView(row, { cost: false, now, repair: { totalRepairCost: D('90000'), ratio: 0.5 } });
    expect(v.repairOrReplace).toEqual({ recommend: true, reasons: ['REPAIR_COST_OVER_RATIO'] });
    const withCost = toAssetView(row, { cost: true, now, repair: { totalRepairCost: D('90000'), ratio: 0.5 } });
    expect(withCost.repairOrReplace).toMatchObject({ recommend: true, totalRepairCost: '90000.00' });
  });
  it('stops depreciating at the date of a LOST asset (BR-124)', () => {
    const lost = { ...row, status: 'LOST', statusChangedAt: new Date('2026-02-05T00:00:00Z') } as AssetRow;
    expect(toAssetView(lost, { cost: true, now }).accumulatedDepreciation).toBe('6000.00');
  });
  it('the override beats the category useful life (FR-AST-010)', () => {
    const v = toAssetView({ ...row, usefulLifeMonthsOverride: 12 } as AssetRow, { cost: true, now });
    expect(v).toMatchObject({ usefulLifeMonths: 12, accumulatedDepreciation: '27000.00' });
  });
});
