import { api } from './client';
import type { Page } from './types';

export const EMPLOYMENT_TYPES = ['EMPLOYEE', 'INTERN', 'CONTRACTOR', 'CONSULTANT'] as const;
export type EmploymentTypeCode = (typeof EMPLOYMENT_TYPES)[number];

export interface KitItem {
  id: string;
  itemModelId: string | null;
  softwareLicenseId: string | null;
  name: string;
  quantity: number;
  deskBound: boolean;
}
export interface Kit {
  id: string;
  name: string;
  description: string | null;
  baseKitId: string | null;
  baseKitName: string | null;
  departmentId: string | null;
  departmentName: string | null;
  roleId: string | null;
  roleName: string | null;
  preApproved: boolean;
  employmentTypes: EmploymentTypeCode[];
  items: KitItem[];
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}
export interface KitBody {
  name: string;
  description: string | null;
  baseKitId: string | null;
  departmentId: string | null;
  roleId: string | null;
  preApproved: boolean;
  employmentTypes: EmploymentTypeCode[];
  items: { itemModelId?: string | null; softwareLicenseId?: string | null; quantity: number; deskBound: boolean }[];
}
export const kitsApi = {
  all: () => api.get<Page<Kit>>('/kits', { pageSize: 100, 'filter[archived]': 'false' }),
  create: (b: KitBody) => api.post<Kit>('/kits', b),
  update: (id: string, b: KitBody) => api.put<Kit>(`/kits/${id}`, b),
  archive: (id: string) => api.post<Kit>(`/kits/${id}/archive`),
};

export const FORM_FIELD_TYPES = ['text', 'textarea', 'number', 'date', 'select', 'boolean'] as const;
export type FormFieldType = (typeof FORM_FIELD_TYPES)[number];
export interface FormField {
  key: string;
  label: string;
  type: FormFieldType;
  options?: string[];
  required: boolean;
}
export const REQUEST_KIND_OPTIONS = ['NEW_ITEM', 'REPLACEMENT', 'RETURN', 'FAULT', 'CONSUMABLE', 'LICENSE', 'LOAN', 'TRANSFER'] as const;
export interface RequestTypeRow {
  id: string;
  code: string;
  name: string;
  kind: string;
  approvalSubject: string;
  formSchema: FormField[];
  requiresApproval: boolean;
  allowUrgent: boolean;
  description: string | null;
  active: boolean;
}
export interface RequestTypeBody {
  code: string;
  name: string;
  kind: string;
  requiresApproval: boolean;
  allowUrgent: boolean;
  description: string | null;
  formSchema: FormField[];
}
export const requestTypesApi = {
  create: (b: RequestTypeBody) => api.post<RequestTypeRow>('/request-types', b),
  update: (id: string, b: Partial<RequestTypeBody> & { active?: boolean }) => api.patch<RequestTypeRow>(`/request-types/${id}`, b),
};
