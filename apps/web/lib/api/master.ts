import { api, download, request, type QueryParams } from './client';
import type { Page } from './types';

/** Typed modules for the master-data and settings endpoints (apps/api/src/master, settings). */

export const CATEGORY_KINDS = ['ASSET', 'CONSUMABLE', 'LICENSE'] as const;
export type CategoryKind = (typeof CATEGORY_KINDS)[number];

export interface Category {
  id: string;
  parentId: string | null;
  name: string;
  kind: CategoryKind;
  tagPrefix: string | null;
  usefulLifeMonths?: number | null;
  depreciationMethod?: string;
  salvagePercent?: string;
  costMasked: boolean;
  requiresDataWipe: boolean;
  isLoanPoolEligible: boolean;
  isDeskBound: boolean;
  managedByRoleId: string | null;
  sortOrder: number;
  archivedAt: string | null;
}
export interface CategoryNode extends Category {
  children: CategoryNode[];
}
export interface CategoryBody {
  name?: string;
  kind?: CategoryKind;
  parentId?: string | null;
  usefulLifeMonths?: number | null;
  tagPrefix?: string | null;
  salvagePercent?: number;
  requiresDataWipe?: boolean;
  isLoanPoolEligible?: boolean;
  isDeskBound?: boolean;
  managedByRoleId?: string | null;
  sortOrder?: number;
}

export const categoriesApi = {
  /** `all` returns archived nodes too (marked by archivedAt). */
  tree: (archived: 'false' | 'all' = 'false') => api.get<CategoryNode[]>('/categories', { tree: 'true', 'filter[archived]': archived }),
  all: (pageSize = 100) => api.get<Page<Category>>('/categories', { pageSize, 'filter[archived]': 'false' }),
  create: (b: CategoryBody) => api.post<Category>('/categories', b),
  update: (id: string, b: CategoryBody) => api.patch<Category>(`/categories/${id}`, b),
  archive: (id: string, reason: string) => api.post<Category>(`/categories/${id}/archive`, { reason }),
  restore: (id: string) => api.post<Category>(`/categories/${id}/restore`),
  tagSequences: () => api.get<{ prefix: string; nextValue: string; categoryId: string | null }[]>('/tag-sequences'),
};

export const FIELD_TYPES = ['TEXT', 'NUMBER', 'DATE', 'DROPDOWN', 'BOOLEAN'] as const;
export const FIELD_TARGETS = ['ASSET', 'ITEM_MODEL', 'LICENSE'] as const;
export type FieldType = (typeof FIELD_TYPES)[number];
export type FieldTarget = (typeof FIELD_TARGETS)[number];

export interface CustomFieldDef {
  id: string;
  categoryId: string;
  target: FieldTarget;
  key: string;
  label: string;
  type: FieldType;
  options: string[] | null;
  required: boolean;
  helpText: string | null;
  sortOrder: number;
  archivedAt: string | null;
}
export interface EffectiveField extends CustomFieldDef {
  inherited: boolean;
}
export interface CustomFieldBody {
  categoryId?: string;
  target?: FieldTarget;
  key?: string;
  label?: string;
  type?: FieldType;
  options?: string[];
  required?: boolean;
  helpText?: string | null;
  sortOrder?: number;
}
export const customFieldsApi = {
  effective: (categoryId: string, target: FieldTarget = 'ASSET') => api.get<EffectiveField[]>('/custom-fields/effective', { categoryId, target }),
  create: (b: CustomFieldBody) => api.post<CustomFieldDef>('/custom-fields', b),
  update: (id: string, b: CustomFieldBody) => api.patch<CustomFieldDef>(`/custom-fields/${id}`, b),
  archive: (id: string, reason: string) => api.post<CustomFieldDef>(`/custom-fields/${id}/archive`, { reason }),
};

export interface ItemModel {
  id: string;
  categoryId: string;
  categoryName: string | null;
  categoryKind: string | null;
  manufacturer: string | null;
  name: string;
  modelNumber: string | null;
  sku: string | null;
  unit: string;
  isSerialised: boolean;
  specs: Record<string, unknown>;
  isRequestable: boolean;
  reorderPoint: number | null;
  reorderQuantity: number | null;
  defaultUnitCost?: string | null;
  lastUnitPrice?: string | null;
  lastUnitPriceAt?: string | null;
  /** FR-AST-005: set on a single item model when the category kind does not fit it. */
  kindSuggestion?: { suggestedKind: 'ASSET' | 'CONSUMABLE'; message: string } | null;
  costMasked: boolean;
  packSize: number;
  purchaseUnit: string | null;
  currency: string;
  preferredVendorId: string | null;
  isLoanPoolModel: boolean;
  customFields: Record<string, unknown>;
  archivedAt: string | null;
}
export type ItemModelBody = Partial<{
  categoryId: string;
  manufacturer: string | null;
  name: string;
  modelNumber: string | null;
  sku: string | null;
  unit: string;
  isSerialised: boolean;
  isRequestable: boolean;
  reorderPoint: number | null;
  reorderQuantity: number | null;
  defaultUnitCost: string | null;
  packSize: number;
  purchaseUnit: string | null;
  currency: string;
  preferredVendorId: string | null;
  isLoanPoolModel: boolean;
  customFields: Record<string, unknown>;
}>;
export const itemModelsApi = {
  get: (id: string) => api.get<ItemModel>(`/item-models/${id}`),
  create: (b: ItemModelBody) => api.post<ItemModel>('/item-models', b),
  update: (id: string, b: ItemModelBody) => api.patch<ItemModel>(`/item-models/${id}`, b),
  archive: (id: string, reason: string) => api.post<ItemModel>(`/item-models/${id}/archive`, { reason }),
  restore: (id: string) => api.post<ItemModel>(`/item-models/${id}/restore`),
};

export interface Vendor {
  id: string;
  name: string;
  isRepairShop: boolean;
  contactMasked: boolean;
  contactName?: string | null;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  taxNumber?: string | null;
  strn?: string | null;
  withholdingRate?: string;
  paymentTerms?: string | null;
  notes?: string | null;
  archivedAt: string | null;
}
export type VendorBody = Partial<{
  name: string;
  contactName: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  taxNumber: string | null;
  strn: string | null;
  withholdingRate: string;
  paymentTerms: string | null;
  isRepairShop: boolean;
  notes: string | null;
}>;
export const vendorsApi = {
  get: (id: string) => api.get<Vendor>(`/vendors/${id}`),
  create: (b: VendorBody) => api.post<Vendor>('/vendors', b),
  update: (id: string, b: VendorBody) => api.patch<Vendor>(`/vendors/${id}`, b),
  archive: (id: string, reason: string) => api.post<Vendor>(`/vendors/${id}/archive`, { reason }),
  restore: (id: string) => api.post<Vendor>(`/vendors/${id}/restore`),
};

export const LOCATION_TYPES = ['SITE', 'BUILDING', 'FLOOR', 'ROOM', 'DESK', 'AREA'] as const;
export type LocationType = (typeof LOCATION_TYPES)[number];
export interface Location {
  id: string;
  parentId: string | null;
  type: LocationType;
  name: string;
  code: string | null;
  site: string;
  floorNumber: number | null;
  path: string;
  archivedAt: string | null;
}
export interface LocationNode extends Location {
  children: LocationNode[];
}
export interface LocationDetail extends Location {
  childCount: number;
  stockLocations: { id: string; name: string; kind: string }[];
}
export interface LocationBody {
  name?: string;
  type?: LocationType;
  parentId?: string | null;
  code?: string | null;
  site?: string;
  floorNumber?: number | null;
}
export const locationsApi = {
  tree: () => api.get<LocationNode[]>('/locations', { tree: 'true' }),
  get: (id: string) => api.get<LocationDetail>(`/locations/${id}`),
  create: (b: LocationBody) => api.post<Location>('/locations', b),
  update: (id: string, b: LocationBody) => api.patch<Location>(`/locations/${id}`, b),
  archive: (id: string, reason: string) => api.post<Location>(`/locations/${id}/archive`, { reason }),
  restore: (id: string) => api.post<Location>(`/locations/${id}/restore`),
};

export interface Department {
  id: string;
  code: string;
  name: string;
  headId: string | null;
  headName: string | null;
  parentId: string | null;
  isProductTeam: boolean;
  defaultKitId: string | null;
  activeUserCount: number;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}
export type DepartmentBody = Partial<{ name: string; code: string; headId: string | null; parentId: string | null; defaultKitId: string | null; isProductTeam: boolean }>;
export const departmentsApi = {
  all: () => api.get<Page<Department>>('/departments', { pageSize: 100, 'filter[archived]': 'false' }),
  create: (b: DepartmentBody) => api.post<Department>('/departments', b),
  update: (id: string, b: DepartmentBody) => api.patch<Department>(`/departments/${id}`, b),
  archive: (id: string, reason: string) => api.post<Department>(`/departments/${id}/archive`, { reason }),
  restore: (id: string) => api.post<Department>(`/departments/${id}/restore`),
};

export const ATTACHMENT_KINDS = ['INVOICE', 'QUOTE', 'CERTIFICATE', 'CONTRACT', 'PHOTO', 'PROOF', 'OTHER'] as const;
export type AttachmentKind = (typeof ATTACHMENT_KINDS)[number];
export interface Attachment {
  id: string;
  name: string;
  size: number;
  contentType: string;
  ownerType: string;
  ownerId: string;
  kind: AttachmentKind;
  uploadedById: string;
  createdAt: string;
}
export const attachmentsApi = {
  list: (ownerType: string, ownerId: string) => api.get<Attachment[]>('/attachments', { 'filter[ownerType]': ownerType, 'filter[ownerId]': ownerId, pageSize: 100 }),
  upload: (ownerType: string, ownerId: string, file: File, kind: AttachmentKind) => {
    const fd = new FormData();
    fd.append('ownerType', ownerType);
    fd.append('ownerId', ownerId);
    fd.append('kind', kind);
    fd.append('file', file);
    return request<Attachment>('/attachments', { method: 'POST', body: fd });
  },
  download: (id: string) => download(`/attachments/${id}/download`),
  remove: (id: string, reason: string) => request<void>(`/attachments/${id}`, { method: 'DELETE', body: { reason } }),
};

export const IMPORT_ENTITIES = ['users', 'vendors', 'locations', 'licenses', 'opening-stock', 'assets'] as const;
export type ImportEntity = (typeof IMPORT_ENTITIES)[number];
export interface ImportError {
  row: number;
  column: string | null;
  value: string | null;
  message: string;
  code: string;
}
export interface ImportBatch {
  id: string;
  entity: string;
  dryRun: boolean;
  status: string;
  fileName: string;
  fileHash: string;
  totalRows: number;
  toCreate: number;
  toUpdate: number;
  rejected: number;
  created?: number;
  updated?: number;
  errors: ImportError[];
  errorCount: number;
  credentialsAvailable: boolean;
  sourceBatchId: string | null;
  uploadedById: string;
  appliedAt: string | null;
  createdAt: string;
}
export const importsApi = {
  list: (query?: QueryParams) => api.get<Page<ImportBatch>>('/imports', query),
  template: (entity: string) => download(`/imports/${entity}/template`),
  run: (entity: string, file: File, dryRun: boolean) => {
    const fd = new FormData();
    fd.append('dryRun', dryRun ? 'true' : 'false');
    fd.append('file', file);
    return request<ImportBatch>(`/imports/${entity}`, { method: 'POST', body: fd });
  },
  errorsCsv: (id: string) => download(`/imports/${id}/errors.csv`),
  credentialsCsv: (id: string) => download(`/imports/${id}/credentials.csv`),
};
