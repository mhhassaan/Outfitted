import { api, download, request, type QueryParams } from './client';
import type { AuditRow } from './audit';
import type { Page } from './types';

/** Mirrors apps/api/src/licenses (license-view.ts, license-seat-view.ts, licenses.dto.ts). Money fields are absent when `costMasked` (UI-021). */
export const LICENSE_TYPES = ['PER_SEAT', 'PER_ACCOUNT', 'USAGE_BASED', 'SERVER'] as const;
export const BILLING_CYCLES = ['MONTHLY', 'YEARLY', 'ONE_TIME'] as const;
export type LicenseType = (typeof LICENSE_TYPES)[number];
export type BillingCycle = (typeof BILLING_CYCLES)[number];
export type NoticeStatus = 'NONE' | 'NOTICE_OPEN' | 'TASK_OPEN' | 'REPLIED';

export interface Ref {
  id: string;
  name: string;
}

export interface PendingRenewal {
  id: string;
  newRenewalDate: string;
  status: string;
  annualCostPkr: string;
}

export interface License {
  id: string;
  name: string;
  vendor: Ref | null;
  category: Ref;
  licenseType: LicenseType;
  seatsBought: number;
  seatsAssigned: number;
  seatsFree: number;
  billingCycle: BillingCycle;
  currency: 'PKR' | 'USD';
  startDate: string;
  renewalDate: string | null;
  daysToRenewal: number | null;
  autoRenew: boolean;
  status: 'ACTIVE' | 'EXPIRED';
  owner: { id: string; name: string; employeeCode: string | null } | null;
  costDepartment: { id: string; name: string; code: string } | null;
  adminAccount: string | null;
  notes: string | null;
  customFields: Record<string, unknown>;
  version: number;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
  costMasked: boolean;
  pendingRenewal?: PendingRenewal | null;
  reclaimCandidates?: number;
  costPerSeat?: string;
  exchangeRateToPkr?: string;
  exchangeRateDate?: string | null;
  rateDiffersFromDefault?: boolean;
  monthlySeatCost?: string;
  monthlyCost?: string;
  annualCost?: string;
  monthlyCostPkr?: string;
  annualCostPkr?: string;
  oneOffCostPkr?: string;
  unusedSeatCostPkr?: string;
}

export interface Seat {
  id: string;
  licenseId: string;
  license: { id: string; name: string; licenseType: string };
  user: { id: string; name: string; employeeCode: string | null; status: string } | null;
  department: { id: string; name: string; code: string } | null;
  active: boolean;
  assignedAt: string;
  assignedBy: Ref;
  request: { id: string; number: number } | null;
  accessGrantedAt: string | null;
  accessRemovedAt: string | null;
  revokedAt: string | null;
  revokedBy: Ref | null;
  lastUsedAt: string | null;
  lastUsedSource: string | null;
  usageDate: string;
  daysUnused: number;
  reclaim: { status: NoticeStatus; noticeAt: string | null; repliedAt: string | null; reply: string | null; taskAt: string | null };
  note: string | null;
}

export interface ReclaimCandidate {
  seatId: string;
  licenseId: string;
  product: string;
  userId: string | null;
  name: string;
  employeeCode: string | null;
  holderStatus: string | null;
  reason: 'UNUSED' | 'INACTIVE_HOLDER';
  lastUsedAt: string | null;
  usageDate: string;
  daysUnused: number;
  currency: string;
  costPerSeat?: string;
  costPerSeatPkr?: string;
  noticeStatus: NoticeStatus;
  noticeAt: string | null;
  repliedAt: string | null;
  reply: string | null;
  taskAt: string | null;
}

export interface Renewal {
  id: string;
  licenseId: string;
  license: { id: string; name: string };
  status: 'PENDING_APPROVAL' | 'APPLIED' | 'REJECTED' | 'CANCELLED';
  previousRenewalDate: string | null;
  newRenewalDate: string;
  seatsBought: number;
  currency: string;
  exchangeRateDate: string | null;
  requiresApproval: boolean;
  requestedBy: Ref | null;
  decidedBy: Ref | null;
  decidedAt: string | null;
  rejectionReason: string | null;
  appliedAt: string | null;
  autoRenewed: boolean;
  needsReview: boolean;
  reviewedAt: string | null;
  note: string | null;
  createdAt: string;
  costMasked: boolean;
  costPerSeat?: string;
  exchangeRateToPkr?: string;
  annualCostPkr?: string;
}

export interface LicenseInput {
  name: string;
  categoryId: string;
  vendorId?: string | null;
  licenseType: LicenseType;
  seatsBought: number;
  costPerSeat: string;
  currency: 'PKR' | 'USD';
  exchangeRateToPkr?: string;
  exchangeRateDate?: string;
  billingCycle: BillingCycle;
  startDate: string;
  renewalDate?: string | null;
  autoRenew?: boolean;
  ownerId?: string | null;
  costDepartmentId?: string | null;
  adminAccount?: string | null;
  notes?: string | null;
  customFields?: Record<string, unknown>;
  reason?: string;
}

export interface RenewInput {
  newRenewalDate: string;
  seatsBought?: number;
  costPerSeat?: string;
  exchangeRateToPkr?: string;
  note?: string;
}

export interface UsageImportResult {
  dryRun: boolean;
  rows: number;
  matched: number;
  updated: number;
  unchanged: number;
  unmatched: { row: number; email: string; reason: string }[];
  invalid: { row: number; message: string }[];
  applied: boolean;
}

export const licensesApi = {
  list: (query: QueryParams) => api.get<Page<License>>('/licenses', query),
  get: (id: string) => api.get<License>(`/licenses/${id}`),
  create: (body: LicenseInput) => api.post<License>('/licenses', body),
  update: (id: string, body: Partial<LicenseInput>) => api.patch<License>(`/licenses/${id}`, body),
  archive: (id: string, reason: string) => api.post<License>(`/licenses/${id}/archive`, { reason }),
  exportCsv: (body: { q?: string; sort?: string; filter?: Record<string, string> }) => download('/licenses/export', { method: 'POST', body }),
  seats: (id: string, query: QueryParams = {}) => api.get<Page<Seat>>(`/licenses/${id}/seats`, { pageSize: 100, ...query }),
  assign: (id: string, body: { userId?: string; departmentId?: string; accessGranted?: boolean; note?: string }) => api.post<Seat>(`/licenses/${id}/seats`, body),
  revoke: (seatId: string, body: { reason: string; accessRemoved?: boolean }) => api.post<Seat>(`/license-seats/${seatId}/revoke`, body),
  confirmAccess: (seatId: string, confirmedAction: 'GRANTED' | 'REVOKED') => api.post<Seat>(`/license-seats/${seatId}/confirm-access`, { confirmedAction }),
  setLastUsed: (seatId: string, lastUsedAt: string) => api.patch<Seat>(`/license-seats/${seatId}`, { lastUsedAt }),
  importUsage: (id: string, file: File, dryRun: boolean) => {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('dryRun', String(dryRun));
    return request<UsageImportResult>(`/licenses/${id}/usage-import`, { method: 'POST', body: fd });
  },
  renew: (id: string, body: RenewInput) =>
    api.post<{ license: License; renewal: Renewal; approvals: { id: string; stepOrder: number; status: string; approver: Ref | null }[] }>(`/licenses/${id}/renew`, body),
  renewals: (id: string, query: QueryParams = {}) => api.get<Page<Renewal>>(`/licenses/${id}/renewals`, { pageSize: 50, ...query }),
  cancelRenewal: (id: string, reason: string) => api.post<Renewal>(`/license-renewals/${id}/cancel`, { reason }),
  reviewRenewal: (id: string) => api.post<Renewal>(`/license-renewals/${id}/review`, {}),
  candidates: (query: QueryParams) => api.get<Page<ReclaimCandidate>>('/licenses/reclaim-candidates', query),
  sendNotices: (seatIds: string[], note?: string) =>
    api.post<{ sent: number; failed: number; results: { seatId: string; ok: boolean; code?: string; message?: string }[] }>('/licenses/reclaim-notices', { seatIds, note }),
  sendNotice: (seatId: string, note?: string) => api.post<Seat>(`/license-seats/${seatId}/reclaim-notice`, { note }),
  reply: (seatId: string, note?: string) => api.post<Seat>(`/license-seats/${seatId}/reclaim-reply`, { stillNeeded: true, note }),
};

export const lookups = {
  categories: () => api.get<Page<Ref>>('/categories', { pageSize: 100, 'filter[kind]': 'LICENSE' }),
};

export const licenseHistoryApi = (id: string, query: QueryParams = {}) => api.get<Page<AuditRow>>(`/licenses/${id}/history`, { pageSize: 50, ...query });
