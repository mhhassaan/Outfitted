import { api, request } from './client';
import type { Page, Scope } from './types';

/** Roles, permissions, users and settings (apps/api/src/rbac, users, settings). */

export interface PermissionDef {
  id: string;
  code: string;
  description: string;
  module: string;
  scopesAllowed: Scope[];
  supportsScope: boolean;
  protected: boolean;
  lastHolderGuarded: boolean;
}
export interface Grant {
  code: string;
  scope: Scope;
}
export interface Role {
  id: string;
  code: string;
  name: string;
  description: string | null;
  isSystem: boolean;
  archived: boolean;
  archivedAt: string | null;
  userCount: number;
  permissions: Grant[];
  createdAt: string;
  updatedAt: string;
}
export const rolesApi = {
  permissions: () => api.get<PermissionDef[]>('/permissions'),
  list: () => api.get<Page<Role>>('/roles', { pageSize: 100, includeArchived: 'true' }),
  create: (b: { name: string; code?: string; description?: string; permissions: Grant[]; reason: string }) => api.post<Role>('/roles', b),
  update: (id: string, b: { name?: string; description?: string; permissions: Grant[]; reason: string }) => api.put<Role>(`/roles/${id}`, b),
  clone: (id: string, b: { name: string; description?: string; reason: string }) => api.post<Role>(`/roles/${id}/clone`, b),
  deactivate: (id: string, reason: string) => api.post<Role>(`/roles/${id}/deactivate`, { reason }),
  remove: (id: string, reason: string) => request<void>(`/roles/${id}`, { method: 'DELETE', query: { reason } }),
};

export const EMPLOYMENT_TYPES = ['EMPLOYEE', 'INTERN', 'CONTRACTOR', 'CONSULTANT'] as const;
export interface UserRow {
  id: string;
  employeeCode: string;
  name: string;
  email: string;
  status: string;
  departmentId: string | null;
  managerId: string | null;
  floorLocationId: string;
  deskLocationId: string | null;
  jobTitle: string | null;
  phone: string | null;
  joinedAt: string;
  leftAt: string | null;
  employmentType: string;
  contractEndsAt: string | null;
  lastLoginAt: string | null;
  mustChangePassword: boolean;
  locked: boolean;
  lockedUntil: string | null;
  roles: { id: string; code: string; name: string }[];
}
export interface CreateUserBody {
  name: string;
  email: string;
  employeeCode: string;
  departmentId?: string;
  managerId?: string;
  floorLocationId: string;
  deskLocationId?: string;
  jobTitle?: string;
  phone?: string;
  joinedAt: string;
  employmentType?: string;
  contractEndsAt?: string;
  roleIds?: string[];
}
export const usersApi = {
  create: (b: CreateUserBody) => api.post<{ user: UserRow; temporaryPassword?: string }>('/users', b),
  unlock: (id: string, reason: string) => api.post(`/users/${id}/unlock`, { reason }),
  deactivate: (id: string, reason: string) => api.post(`/users/${id}/deactivate`, { reason }),
  resetPassword: (id: string, reason: string) => api.post<{ temporaryPassword?: string; status: 'DONE' | 'PENDING_CONFIRMATION'; pendingChangeId?: string }>(`/users/${id}/reset-password`, { reason }),
  revokeSessions: (id: string, reason: string) => api.post(`/users/${id}/revoke-sessions`, { reason }),
  /** The complete role set. Answers 200 when applied, 202 when a SYSTEM_ADMIN or SUPER_ADMIN change waits for a second person. */
  setRoles: (id: string, b: { roleIds: string[]; reason: string }) => api.put<{ user: UserRow; adminChanges?: { id: string }[] }>(`/users/${id}/roles`, b),
};

export interface SettingRow {
  key: string;
  value: unknown;
  valueType: 'number' | 'money' | 'boolean' | 'string' | 'userId' | 'json';
  group: string;
  description: string;
  source: 'COMPANY' | 'CATEGORY' | 'DEFAULT' | string;
  categoryId: string | null;
}
export const settingsApi = {
  list: () => api.get<{ items: SettingRow[] }>('/settings'),
  set: (key: string, value: unknown, reason: string) => request<unknown>(`/settings/${encodeURIComponent(key)}`, { method: 'PUT', body: { value, reason } }),
};
