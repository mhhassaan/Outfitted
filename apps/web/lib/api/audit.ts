import { api, download, type QueryParams } from './client';
import type { Page } from './types';

/** One audit row as the API returns it (apps/api/src/audit/audit-query.service.ts). `sequence` is a string (bigint). */
export interface AuditRow {
  id: string;
  sequence: string;
  createdAt: string;
  actorType: 'USER' | 'SYSTEM_JOB' | 'IMPORT' | string;
  actorId: string | null;
  actorName: string;
  jobName: string | null;
  onBehalfOfId: string | null;
  sessionId: string | null;
  correlationId: string;
  action: string;
  outcome: 'SUCCESS' | 'DENIED';
  entityType: string;
  entityId: string | null;
  reason: string | null;
  before: unknown;
  after: unknown;
  /** Null for callers without `audit.read`. */
  ip: string | null;
  userAgent: string | null;
  requestId: string | null;
  prevHash: string;
  rowHash: string;
}

export interface AuditSession {
  sessionId: string;
  firstSeenAt: string;
  lastActivityAt: string;
  ip: string | null;
  userAgent: string | null;
  revoked: boolean;
}

export interface CustodyAssetResult {
  assetId: string;
  tag: string;
  date: string;
  holders: { userId: string | null; name: string | null; locationId: string | null; from: string | null; to: string | null; source: 'ASSIGNMENT' | 'LOAN'; sourceId: string; auditId: string | null }[];
}
export interface CustodyUserResult {
  userId: string;
  name: string;
  date: string;
  items: { kind: 'ASSET' | 'LICENSE_SEAT'; id: string; tag?: string; product?: string; from: string | null; to: string | null; source: string; sourceId: string; auditId: string | null }[];
}

export interface VerifyStatus {
  lastRunAt: string | null;
  lastSequence: string | null;
  checked: number | null;
  status: 'NEVER_RUN' | 'OK' | 'BROKEN';
  breaks: { sequence: string; kind: string; total: number }[];
  headSequence: string;
  headHash: string;
}

export interface VerifyReport {
  ok: boolean;
  code: string | null;
  checked: number;
  lastSequence: string;
  firstBreakSequence: string | null;
  breaks: { sequence: string; kind: string }[];
}

export const AUDIT_KEY = ['audit'] as const;

export const auditApi = {
  logs: (query: QueryParams, signal?: AbortSignal) => api.get<Page<AuditRow>>('/audit/logs', query, { signal }),
  exportCsv: (body: Record<string, unknown>) => api.post<Blob>('/audit/logs/export', body),
  userActivity: (id: string, query: QueryParams, signal?: AbortSignal) => api.get<Page<AuditRow> & { sessions: AuditSession[] }>(`/audit/users/${id}/activity`, query, { signal }),
  entityHistory: (type: string, id: string, query: QueryParams, signal?: AbortSignal) => api.get<Page<AuditRow>>(`/audit/entities/${type}/${id}`, query, { signal }),
  custody: (query: QueryParams) => api.get<CustodyAssetResult | CustodyUserResult>('/audit/custody', query),
  verifyStatus: () => api.get<VerifyStatus>('/audit/verify'),
  runVerify: () => api.post<VerifyReport>('/audit/verify', {}),
};

/** Downloads the CSV of the current audit filters. A POST with a written reason (FR-AUD-011, UI-026). */
export async function downloadAuditCsv(body: Record<string, unknown>): Promise<void> {
  const blob = await download('/audit/logs/export', { method: 'POST', body });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `audit-log-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

// ---- two-person admin changes (SCR-82) -----------------------------------------------------------------------------------

export interface AdminChange {
  id: string;
  changeType: 'ROLE' | 'PASSWORD_RESET' | 'SETTING' | 'APPROVAL_RULE';
  status: 'PENDING' | 'CONFIRMED' | 'REJECTED' | 'EXPIRED' | 'CANCELLED';
  targetUserId: string;
  targetName: string | null;
  roleCode: string | null;
  change: 'GRANT' | 'REVOKE' | null;
  reason: string;
  requestedById: string;
  requestedByName: string | null;
  decidedById: string | null;
  decidedAt: string | null;
  decisionReason: string | null;
  expiresAt: string;
  createdAt: string;
  twoPerson: { skipped: boolean; skipReason?: string; eligibleCount?: number };
  detail: Record<string, unknown> | null;
}

export const adminChangesApi = {
  list: (query: QueryParams) => api.get<Page<AdminChange>>('/admin-changes', query),
  propose: (body: { targetUserId: string; changeType?: string; roleCode?: string; change?: string; reason: string }) => api.post<AdminChange>('/admin-changes', body),
  confirm: (id: string) => api.post<AdminChange>(`/admin-changes/${id}/confirm`),
  reject: (id: string, reason: string) => api.post<AdminChange>(`/admin-changes/${id}/reject`, { reason }),
  cancel: (id: string, reason: string) => api.post<AdminChange>(`/admin-changes/${id}/cancel`, { reason }),
};
