import { AssetCondition, AssetStatus } from '@prisma/client';
import type { ReportColumn, ReportDefinition, ReportFilter } from './report.types';

const category = { key: 'categoryId', label: 'Category ID' };
const location = { key: 'locationId', label: 'Location ID' };
const floor = { key: 'floor', label: 'Floor number', type: 'number' } as const;
const floorId = { key: 'floorId', label: 'Floor ID' };
const department = { key: 'departmentId', label: 'Department ID' };
const holder = { key: 'holderId', label: 'Holder ID' };
const vendor = { key: 'vendorId', label: 'Vendor ID' };
const status = { key: 'status', label: 'Status', type: 'select', options: Object.values(AssetStatus) } as const;
const year = { key: 'financialYear', label: 'Financial year (e.g. 2025-26)' };
const asOf = { key: 'asOf', label: 'As of', type: 'date' } as const;
const range = (key: string, name: string): ReportFilter[] => [
  { key: key + 'From', label: name + ' from', type: 'date' },
  { key: key + 'To', label: name + ' through', type: 'date' },
];
const registerText = ['id', 'tag', 'serial', 'itemModelId', 'notes', 'purchaseOrderLineId', 'goodsReceiptLineId', 'pendingDisposalId', 'currency'];
const registerBooleans = ['isLoanPool', 'lossReviewPending', 'disposalPending', 'needsLabel'];
const registerNumbers = ['usefulLifeMonthsOverride', 'labelPrintCount', 'version'];
const registerMoney = ['purchaseCost', 'taxAmount', 'salvageValue'];
const fieldLabel = (key: string) => key.charAt(0).toUpperCase() + key.slice(1).replace(/[A-Z]/g, (char) => ' ' + char.toLowerCase());
const registerFilters: ReportFilter[] = [
  category,
  location,
  floor,
  floorId,
  department,
  holder,
  vendor,
  status,
  { key: 'condition', label: 'Condition', type: 'select', options: Object.values(AssetCondition) },
  { key: 'q', label: 'Search tag, serial or model' },
  ...registerText.map((key) => ({ key, label: fieldLabel(key) })),
  ...registerBooleans.map((key) => ({ key, label: fieldLabel(key), type: 'boolean' as const })),
  ...registerNumbers.map((key) => ({ key, label: fieldLabel(key), type: 'number' as const })),
  ...registerMoney.map((key) => ({ key, label: fieldLabel(key), type: 'number' as const, cost: true })),
  { key: 'invoiceRef', label: 'Invoice reference', cost: true },
  ...range('purchaseDate', 'Purchase date'),
  ...range('warrantyEnd', 'Warranty end'),
  ...range('inServiceDate', 'In-service date'),
  ...range('statusChanged', 'Status changed'),
  ...range('labelPrinted', 'Label printed'),
  ...range('created', 'Created'),
  ...range('updated', 'Updated'),
  { key: 'customFields', label: 'Custom fields (JSON object)' },
];

const col = (key: string, label: string, type: ReportColumn['type'] = 'text'): ReportColumn => ({ key, label, type });
const cost = (key: string, label: string): ReportColumn => ({ key, label, type: 'money', cost: true });
const tag = col('tag', 'Tag');
const model = col('model', 'Model');
const condition = col('condition', 'Condition');
const locationColumn = col('location', 'Location');
const holderColumn = col('holder', 'Holder');
const categoryColumn = col('category', 'Category');
const statusColumn = col('status', 'Status');
const floorColumn = col('floor', 'Floor');
const openTickets = col('openTickets', 'Open tickets', 'number');
const warrantyEnd = col('warrantyEnd', 'Warranty end', 'date');
const purchaseCost = cost('purchaseCost', 'Purchase cost');
const accumulated = cost('accumulatedDepreciation', 'Accumulated depreciation');
const bookValue = cost('bookValue', 'Book value');
const age = col('ageMonths', 'Age (months)', 'number');
const usefulLifeEnd = col('usefulLifeEnd', 'Useful life end', 'date');
const days = (label: string, defaultValue: string): ReportFilter => ({ key: 'days', label, type: 'number', defaultValue });

export const assetReportDefinitions: ReportDefinition[] = [
  {
    id: 'assets-by-status',
    code: 'R1',
    title: 'Assets by status',
    area: 'Assets',
    filters: [category, location, floor, floorId, department, status],
    columns: [statusColumn, col('count', 'Count', 'number'), col('share', 'Share (%)', 'number'), cost('totalPurchaseCost', 'Total purchase cost')],
  },
  {
    id: 'assets-by-holder',
    code: 'R2',
    title: 'Assets by holder',
    area: 'Assets',
    filters: [department, floor, floorId, holder, category],
    columns: [holderColumn, col('department', 'Department'), floorColumn, tag, model, col('since', 'Since', 'datetime')],
  },
  {
    id: 'assets-by-location',
    code: 'R3',
    title: 'Assets by floor and location',
    area: 'Assets',
    filters: [floor, floorId, { key: 'roomId', label: 'Room ID' }, category],
    columns: [floorColumn, locationColumn, categoryColumn, statusColumn, col('count', 'Count', 'number')],
  },
  {
    id: 'asset-register',
    code: 'R4',
    title: 'Asset register export',
    area: 'Assets',
    filters: registerFilters,
    columns: [tag, col('serial', 'Serial'), model, categoryColumn, statusColumn, condition, locationColumn, holderColumn, col('purchaseDate', 'Purchase date', 'date'), purchaseCost, warrantyEnd],
  },
  {
    id: 'warranty-expiring',
    code: 'R5',
    title: 'Warranty ending',
    area: 'Assets',
    filters: [days('Days ahead', '30'), category, vendor],
    columns: [tag, model, warrantyEnd, holderColumn, col('daysLeft', 'Days left', 'number'), openTickets],
  },
  {
    id: 'book-value',
    code: 'R6',
    title: 'Depreciation and book value',
    area: 'Finance',
    filters: [year, category, asOf],
    columns: [
      tag,
      purchaseCost,
      cost('salvageValue', 'Salvage value'),
      col('usefulLifeMonths', 'Useful life (months)', 'number'),
      col('monthsElapsed', 'Months elapsed', 'number'),
      accumulated,
      bookValue,
    ],
  },
  {
    id: 'depreciation-schedule',
    code: 'R6a',
    title: 'Depreciation schedule',
    area: 'Finance',
    filters: [year, category, asOf],
    columns: [col('month', 'Month'), categoryColumn, cost('purchaseSpend', 'Purchase spend'), cost('depreciation', 'Depreciation')],
  },
  {
    id: 'end-of-life',
    code: 'R7',
    title: 'End-of-life and replacement plan',
    area: 'Assets',
    filters: [{ key: 'months', label: 'Months ahead', type: 'number', defaultValue: '12' }, category],
    columns: [
      tag,
      age,
      usefulLifeEnd,
      { ...cost('repairCostToDate', 'Repair cost to date'), finance: true },
      { ...col('repairToBookRatio', 'Repair to book ratio', 'number'), cost: true, finance: true },
    ],
  },
  {
    id: 'register-accuracy',
    code: 'R25',
    title: 'Audit accuracy',
    area: 'Assets',
    filters: [{ key: 'auditId', label: 'Audit session ID' }, floor, floorId],
    columns: [
      col('session', 'Session'),
      locationColumn,
      col('counted', 'Counted', 'number'),
      col('foundRight', 'Found right', 'number'),
      col('missing', 'Missing', 'number'),
      col('wrongPlace', 'Wrong place', 'number'),
      col('unregistered', 'Unregistered', 'number'),
      col('accuracyPercent', 'Accuracy (%)', 'number'),
    ],
  },
  {
    id: 'team-equipment',
    code: 'R26',
    title: 'Team equipment',
    area: 'People',
    filters: [],
    columns: [col('directReport', 'Direct report'), col('itemsHeld', 'Items held', 'number'), col('seatsHeld', 'Seats held', 'number')],
  },
  {
    id: 'asset-ageing',
    code: 'R28',
    title: 'Asset ageing',
    area: 'Assets',
    filters: [category, { key: 'ageBand', label: 'Age band', type: 'select', options: ['WITHIN_USEFUL_LIFE', 'NEAR_END_OF_LIFE', 'PAST_USEFUL_LIFE', 'NO_USEFUL_LIFE'] }],
    columns: [tag, model, col('inServiceDate', 'In-service date', 'date'), age, usefulLifeEnd, col('pastUsefulLife', 'Past useful life', 'boolean'), purchaseCost, bookValue],
  },
  {
    id: 'idle-assets',
    code: 'R29',
    title: 'Idle assets',
    area: 'Assets',
    filters: [days('Days idle', '90')],
    columns: [tag, model, statusColumn, locationColumn, col('lastMovement', 'Last movement', 'datetime'), col('daysIdle', 'Days idle', 'number')],
  },
  {
    id: 'warranty-expired-in-use',
    code: 'R30',
    title: 'Warranty expired and still in use',
    area: 'Assets',
    filters: [category, vendor],
    columns: [tag, model, warrantyEnd, holderColumn, openTickets],
  },
  {
    id: 'holdings-sheet',
    code: 'R32',
    title: 'Holdings sheet',
    area: 'People',
    filters: [{ key: 'userId', label: 'Person ID', required: true }],
    columns: [col('person', 'Person'), col('kind', 'Type'), tag, model, condition, col('date', 'Held since', 'datetime'), cost('cost', 'Cost')],
    format: 'pdf',
  },
  {
    id: 'year-end-snapshot',
    code: 'R33',
    title: 'Year-end snapshot',
    area: 'Finance',
    filters: [{ ...year, required: true }],
    columns: [
      col('financialYear', 'Financial year'),
      col('registerCount', 'Register count', 'number'),
      cost('totalCost', 'Total cost'),
      accumulated,
      bookValue,
      cost('stockValue', 'Stock value'),
      col('sha256', 'Snapshot SHA-256'),
    ],
  },
];
