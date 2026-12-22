import { api, download, type QueryParams } from './client';
import type { Page } from './types';

/** Mirrors apps/api/src/assets/assets.dto.ts. Cost fields are null when `costMasked` (UI-021). */
export const ASSET_STATUSES = ['ORDERED', 'IN_STOCK', 'ASSIGNED', 'ON_LOAN', 'IN_REPAIR', 'LOST', 'RETIRED', 'DISPOSED'] as const;
export const ASSET_CONDITIONS = ['NEW', 'GOOD', 'FAIR', 'DAMAGED', 'MISSING_PARTS'] as const;
export const WIPE_METHODS = ['CLEAR', 'PURGE', 'DESTROY', 'NOT_APPLICABLE'] as const;
export const RETURN_LINE_STATUSES = ['RETURNED', 'RETURNED_DAMAGED', 'MISSING', 'WAIVED', 'ESCALATED_HR'] as const;
export const LABEL_LAYOUTS = ['A4-3x8', 'ROLL-50x25'] as const;
export const MAX_BULK = 200;

export type AssetStatus = (typeof ASSET_STATUSES)[number];
export type AssetCondition = (typeof ASSET_CONDITIONS)[number];
export type WipeMethod = (typeof WIPE_METHODS)[number];
export type LabelLayout = (typeof LABEL_LAYOUTS)[number];

/** Manual status changes (apps/api asset-transitions.ts MANUAL_TRANSITIONS); the API decides, this only shapes the picker. */
export const MANUAL_TRANSITIONS: Record<AssetStatus, AssetStatus[]> = {
  ORDERED: ['IN_STOCK'],
  IN_STOCK: ['LOST'],
  ASSIGNED: ['LOST'],
  ON_LOAN: ['LOST'],
  IN_REPAIR: [],
  LOST: ['IN_STOCK'],
  RETIRED: [],
  DISPOSED: [],
};

export interface Ref {
  id: string;
  name: string;
}

export interface Asset {
  id: string;
  tag: string;
  serial: string | null;
  status: AssetStatus;
  condition: AssetCondition;
  itemModel: { id: string; name: string; manufacturer: string | null; modelNumber: string | null; isSerialised: boolean; categoryId: string; categoryName: string };
  location: { id: string; name: string; type: string; path: string } | null;
  currentHolder: { id: string; name: string; employeeCode: string; departmentId: string | null } | null;
  isLoanPool: boolean;
  lossReviewPending: boolean;
  disposalPending: boolean;
  pendingDisposalId: string | null;
  purchaseDate: string | null;
  currency: string;
  vendor: Ref | null;
  invoiceRef: string | null;
  warrantyEnd: string | null;
  inServiceDate: string | null;
  usefulLifeMonthsOverride: number | null;
  usefulLifeMonths: number | null;
  statusChangedAt: string;
  labelPrintedAt: string | null;
  labelPrintCount: number;
  needsLabel: boolean;
  notes: string | null;
  customFields: Record<string, unknown>;
  version: number;
  createdAt: string;
  updatedAt: string;
  costMasked: boolean;
  purchaseCost: string | null;
  taxAmount: string | null;
  salvageValue: string | null;
  bookValue: string | null;
  accumulatedDepreciation: string | null;
  repairOrReplace?: { recommend: boolean; reasons: string[]; totalRepairCost?: string; ratio?: number };
}

export interface Assignment {
  id: string;
  assetId: string;
  user: { id: string; name: string; employeeCode?: string } | null;
  location: { id: string; name: string } | null;
  assignedById: string;
  assignedAt: string;
  expectedReturnAt: string | null;
  returnedAt: string | null;
  closeReason: 'RETURNED' | 'TRANSFERRED' | 'VOIDED' | 'LOST' | null;
  state: 'OPEN' | 'RETURNED' | 'TRANSFERRED' | 'VOIDED' | 'LOST';
  conditionOut: AssetCondition;
  conditionIn: AssetCondition | null;
  dataWipeMethod: WipeMethod | null;
  acknowledgedAt: string | null;
  voidedAt: string | null;
  note: string | null;
  warnings?: string[];
}

export interface TimelineItem {
  type: 'history' | 'assignment' | 'transfer' | 'loan' | 'ticket' | 'audit';
  at: string;
  title: string;
  actor: string | null;
  reason: string | null;
  data: Record<string, unknown>;
}

export interface Depreciation {
  method: string;
  usefulLifeMonths: number | null;
  monthsInService: number;
  purchaseCost: string;
  salvageValue: string;
  monthlyCharge: string;
  accumulated: string;
  bookValue: string;
  pastUsefulLife?: boolean;
  asOf: string;
  schedule?: { month: number; period: string; charge: string; accumulated: string; bookValue: string }[];
}

export interface BulkResult {
  count: number;
  ids: string[];
  correlationId: string;
}

export interface MyItems {
  hardware: {
    assignmentId: string;
    assetId: string;
    tag: string;
    disposalPending?: boolean;
    lossReviewPending?: boolean;
    pendingDisposalId?: string | null;
    status: AssetStatus;
    condition: AssetCondition;
    model: string;
    manufacturer: string | null;
    category: string;
    assignedAt: string;
    expectedReturnAt: string | null;
    warrantyEnd: string | null;
    acknowledgedAt: string | null;
    needsAcknowledgement: boolean;
  }[];
  loans: {
    loanId: string;
    assetId: string;
    tag: string;
    disposalPending?: boolean;
    lossReviewPending?: boolean;
    pendingDisposalId?: string | null;
    model: string;
    manufacturer: string | null;
    status: string;
    loanedAt: string;
    dueAt: string | null;
    acknowledgedAt?: string | null;
    needsAcknowledgement?: boolean;
    extensionCount: number;
    overdue: boolean;
    holdExpiresAt: string | null;
  }[];
  licenseSeats: Record<string, unknown>[];
}

export interface LabelData {
  tag: string;
  url: string;
  qrDataUrl: string;
  modelName: string;
  locationName: string | null;
  labelPrintedAt: string | null;
  labelPrintCount: number;
}

export interface AssetAudit {
  id: string;
  locationId: string;
  status: 'OPEN' | 'CLOSED';
  startedById: string;
  startedAt: string;
  closedAt: string | null;
  expectedCount: number;
  countedCount: number;
  foundCount: number;
  accuracyPercent: string | null;
  note: string | null;
  scans?: Record<string, unknown>[];
  missing?: Record<string, unknown>[];
  wrongPlace?: Record<string, unknown>[];
  unregistered?: Record<string, unknown>[];
}

export interface CreateAssetInput {
  itemModelId: string;
  serial?: string;
  status?: 'ORDERED' | 'IN_STOCK';
  condition?: AssetCondition;
  locationId: string;
  purchaseDate?: string;
  purchaseCost?: string;
  currency?: string;
  vendorId?: string;
  invoiceRef?: string;
  warrantyEnd?: string;
  salvageValue?: string;
  usefulLifeMonthsOverride?: number;
  taxAmount?: string;
  inServiceDate?: string;
  isLoanPool?: boolean;
  notes?: string;
  customFields?: Record<string, unknown>;
}

export interface UpdateAssetInput {
  serial?: string | null;
  condition?: AssetCondition;
  purchaseDate?: string | null;
  purchaseCost?: string;
  taxAmount?: string;
  currency?: string;
  vendorId?: string | null;
  invoiceRef?: string | null;
  warrantyEnd?: string | null;
  inServiceDate?: string | null;
  salvageValue?: string;
  usefulLifeMonthsOverride?: number | null;
  isLoanPool?: boolean;
  notes?: string | null;
  customFields?: Record<string, unknown>;
  reason?: string;
}

export interface AssignInput {
  userId?: string;
  locationId?: string;
  expectedReturnAt?: string;
  conditionOut: AssetCondition;
  note?: string;
}
export interface TransferInput {
  toUserId?: string;
  toLocationId?: string;
  reason: string;
  conditionOut?: AssetCondition;
  expectedReturnAt?: string;
}
export interface ReturnInput {
  conditionIn: AssetCondition;
  lineStatus?: (typeof RETURN_LINE_STATUSES)[number];
  dataWipeMethod?: WipeMethod;
  wipedById?: string;
  wipedAt?: string;
  note?: string;
}

/** Lookups for the pickers. */
export interface UserLite {
  id: string;
  name: string;
  employeeCode: string;
  email: string;
  status: string;
  jobTitle?: string | null;
}
export interface LocationLite {
  id: string;
  parentId: string | null;
  type: string;
  name: string;
  path: string;
  floorNumber: number | null;
  archivedAt: string | null;
}
export interface ModelLite {
  id: string;
  name: string;
  manufacturer: string | null;
  modelNumber: string | null;
  categoryId: string;
  categoryName: string;
  categoryKind: string;
  isSerialised: boolean;
  isLoanPoolModel: boolean;
  defaultUnitCost?: string | null;
  currency?: string;
}
export interface CategoryLite {
  id: string;
  parentId: string | null;
  name: string;
  kind: string;
  tagPrefix: string | null;
  requiresDataWipe: boolean;
  isLoanPoolEligible: boolean;
}
export interface CustomFieldDef {
  id: string;
  key: string;
  label: string;
  type: 'TEXT' | 'NUMBER' | 'DATE' | 'DROPDOWN' | 'BOOLEAN';
  options: string[] | null;
  required: boolean;
  helpText: string | null;
  sortOrder: number;
  inherited: boolean;
}
export interface VendorLite {
  id: string;
  name: string;
}
export interface TagSequence {
  prefix: string;
  nextValue: string;
  categoryId: string | null;
}
export interface Attachment {
  id: string;
  name: string;
  size: number;
  contentType: string;
  ownerType: string;
  ownerId: string;
  kind: string;
  uploadedById: string;
  createdAt: string;
}

const ifMatch = (version?: number) => (version === undefined ? undefined : { 'If-Match': String(version) });

export const assetsApi = {
  list: (query: QueryParams) => api.get<Page<Asset>>('/assets', query),
  get: (id: string) => api.get<Asset>(`/assets/${id}`),
  byTag: (tag: string) => api.get<Asset>(`/assets/by-tag/${encodeURIComponent(tag)}`),
  create: (body: CreateAssetInput) => api.post<Asset>('/assets', body),
  update: (id: string, body: UpdateAssetInput, version?: number) => api.patch<Asset>(`/assets/${id}`, body, { headers: ifMatch(version) }),
  history: (id: string, query: QueryParams) => api.get<Page<TimelineItem>>(`/assets/${id}/history`, query),
  assignments: (id: string, query: QueryParams = {}) => api.get<Page<Assignment>>(`/assets/${id}/assignments`, query),
  depreciation: (id: string, schedule: boolean) => api.get<Depreciation>(`/assets/${id}/depreciation`, { schedule: schedule ? 'true' : 'false' }),
  label: (id: string) => api.get<LabelData>(`/assets/${id}/label`, { format: 'json' }),
  move: (id: string, body: { locationId: string; reason: string }) => api.post<Asset>(`/assets/${id}/move`, body),
  status: (id: string, body: { toStatus: AssetStatus; reason: string; theft?: boolean; ref?: string }, version?: number) =>
    api.post<Asset>(`/assets/${id}/status`, body, { headers: ifMatch(version) }),
  assign: (id: string, body: AssignInput) => api.post<Assignment>(`/assets/${id}/assign`, body),
  transfer: (id: string, body: TransferInput) => api.post<Assignment>(`/assets/${id}/transfer`, body),
  returnAsset: (id: string, body: ReturnInput) => api.post<Assignment>(`/assets/${id}/return`, body),
  acknowledge: (id: string, body: { condition?: AssetCondition; note?: string }) => api.post<Assignment>(`/assets/${id}/acknowledge`, body),
  voidAssignment: (assignmentId: string, reason: string) => api.post<Assignment>(`/assignments/${assignmentId}/void`, { reason }),
  recordWipe: (assignmentId: string, body: { dataWipeMethod: WipeMethod; wipedById?: string; wipedAt?: string }) => api.post<Assignment>(`/assignments/${assignmentId}/wipe`, body),
  bulkMove: (body: { ids: string[]; locationId: string; reason: string; correlationId?: string }) => api.post<BulkResult>('/assets/bulk-move', body),
  bulkStatus: (body: { ids: string[]; toStatus: AssetStatus; reason: string }) => api.post<BulkResult>('/assets/bulk-status', body),
  labelsPdf: (body: { ids: string[]; layout: LabelLayout; reprintReason?: string }) => postForBlob('/assets/labels', body),
  exportCsv: (body: { q?: string; sort?: string; filter?: Record<string, string>; customFields?: Record<string, string> }) => postForBlob('/assets/export', body),
  myItems: () => api.get<MyItems>('/my/items'),
};

/** POST that returns a file (PDF, CSV). Uses the shared client so the 401 refresh and error parsing apply. */
async function postForBlob(path: string, body: unknown): Promise<Blob> {
  return download(path, { method: 'POST', body, headers: { Accept: '*/*' } });
}

export const auditsApi = {
  list: (query: QueryParams) => api.get<Page<AssetAudit>>('/asset-audits', query),
  get: (id: string) => api.get<AssetAudit>(`/asset-audits/${id}`),
  open: (body: { locationId: string; note?: string }) => api.post<AssetAudit>('/asset-audits', body),
  scan: (id: string, body: { tag: string; scannedLocationId?: string; clientScanId?: string }) => api.post<Record<string, unknown>>(`/asset-audits/${id}/scans`, body),
  close: (id: string) => api.post<AssetAudit>(`/asset-audits/${id}/close`),
};

export const lookupsApi = {
  users: (q: string) => api.get<Page<UserLite>>('/users', { q, page: 1, pageSize: 20, status: 'ACTIVE' }),
  locations: (q: string, extra: QueryParams = {}) => api.get<Page<LocationLite>>('/locations', { q, page: 1, pageSize: 25, 'filter[archived]': 'false', ...extra }),
  models: (q: string) => api.get<Page<ModelLite>>('/item-models', { q, page: 1, pageSize: 25, 'filter[kind]': 'ASSET', 'filter[archived]': 'false' }),
  model: (id: string) => api.get<ModelLite>(`/item-models/${id}`),
  categories: () => api.get<Page<CategoryLite>>('/categories', { pageSize: 100, 'filter[kind]': 'ASSET' }),
  vendors: (q: string) => api.get<Page<VendorLite>>('/vendors', { q, page: 1, pageSize: 20 }),
  tagSequences: () => api.get<TagSequence[]>('/tag-sequences'),
  customFields: (categoryId: string) => api.get<CustomFieldDef[]>('/custom-fields/effective', { categoryId, target: 'ASSET' }),
  attachments: (ownerId: string) => api.get<Attachment[] | Page<Attachment>>('/attachments', { 'filter[ownerType]': 'ASSET', 'filter[ownerId]': ownerId }),
};

/** Saves a Blob as a file download. */
export function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
